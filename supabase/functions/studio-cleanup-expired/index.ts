import { createClient } from
    "https://esm.sh/@supabase/supabase-js@2";

// ======================================================
// S7 STUDIO 6.3
// LIMPEZA AUTOMÁTICA E RECUPERAÇÃO PERSISTENTE
// Desenvolvido por S7 Systems
// ======================================================

const VERSION = "6.3";
const BUCKET = "studio-private";
const QUEUE = "studio_media_cleanup_queue";

const MAX_ALBUMS = 5;
const MAX_FILES = 100;
const MAX_RUNTIME = 90000;

const UUID_REGEX =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const HEADERS = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff"
};

type Mode = "manual" | "automatic" | "media";

interface Album {
    id: string;
    client_id: string;
    title: string;
    expires_at: string | null;
    cleanup_started_at: string | null;
    cleanup_token: string | null;
    cleanup_mode: string | null;
    cleanup_lease_until: string | null;
}

interface Media {
    id: string;
    album_id: string;
    path: string;
}

interface QueueItem {
    id: string;
    album_id: string;
    media_id: string;
    path: string;
    status: string;
    attempts: number;
}

class CleanupError extends Error {
    constructor(
        message: string,
        public status = 409
    ) {
        super(message);
    }
}

function reply(data: unknown, status = 200) {
    return new Response(JSON.stringify(data), {
        status,
        headers: HEADERS
    });
}

function check<T>(result: {
    data: T;
    error: unknown;
}): T {

    if (result.error) {
        throw result.error;
    }

    return result.data;
}

function validId(value: unknown): value is string {
    return typeof value === "string" &&
        UUID_REGEX.test(value);
}

function expired(album: Album): boolean {

    if (!album.expires_at) {
        return false;
    }

    const date = Date.parse(album.expires_at);

    return Number.isFinite(date) &&
        date <= Date.now();
}

function activeLease(album: Album): boolean {

    return Boolean(
        album.cleanup_lease_until &&
        Date.parse(album.cleanup_lease_until) >
            Date.now()
    );
}

function folder(album: Album): string {

    if (!validId(album.id) ||
        !validId(album.client_id)) {
        throw new CleanupError(
            "Identificação da coleção inválida."
        );
    }

    return `${album.client_id}/${album.id}`;
}

function validatePath(
    album: Album,
    path: string
): void {

    const prefix = `${folder(album)}/`;

    if (
        typeof path !== "string" ||
        !path.startsWith(prefix) ||
        path.includes("..") ||
        path.includes("\\") ||
        path.includes("\0")
    ) {
        throw new CleanupError(
            "Caminho de armazenamento inválido."
        );
    }

    const name = path.slice(prefix.length);

    if (!name || name === "." || name.includes("/")) {
        throw new CleanupError(
            "Estrutura de armazenamento inválida."
        );
    }
}

async function compareSecrets(
    received: string,
    expected: string
): Promise<boolean> {

    const encoder = new TextEncoder();

    const a = new Uint8Array(
        await crypto.subtle.digest(
            "SHA-256",
            encoder.encode(received)
        )
    );

    const b = new Uint8Array(
        await crypto.subtle.digest(
            "SHA-256",
            encoder.encode(expected)
        )
    );

    let difference = 0;

    for (let i = 0; i < a.length; i++) {
        difference |= a[i] ^ b[i];
    }

    return difference === 0;
}

// ======================================================
// SERVIDOR
// ======================================================

Deno.serve(async req => {

    const startedAt = Date.now();

    let deletedAlbums = 0;
    let deletedFiles = 0;
    let deletedOrphans = 0;
    let recoveredMedia = 0;
    let processedAlbums = 0;
    let mutationStarted = false;

    const results: Record<string, unknown>[] = [];
    const errors: Record<string, unknown>[] = [];

    if (req.method !== "POST") {
        return reply({
            success: false,
            error: "Método não permitido."
        }, 405);
    }

    try {

        // ==============================================
        // AUTENTICAÇÃO DO WORKER
        // ==============================================

        const url = Deno.env.get("SUPABASE_URL");

        const key = Deno.env.get(
            "SUPABASE_SERVICE_ROLE_KEY"
        );

        const secret = Deno.env.get(
            "STUDIO_CLEANUP_SECRET"
        );

        if (!url || !key || !secret) {
            throw new CleanupError(
                "Configuração indisponível.",
                500
            );
        }

        const received =
            req.headers.get("x-cleanup-secret");

        if (
            !received ||
            received.length > 4096 ||
            !await compareSecrets(received, secret)
        ) {
            throw new CleanupError(
                "Acesso negado.",
                401
            );
        }

        let raw: unknown;

        try {
            raw = await req.json();
        } catch {
            throw new CleanupError(
                "JSON inválido.",
                400
            );
        }

        if (
            !raw ||
            typeof raw !== "object" ||
            Array.isArray(raw)
        ) {
            throw new CleanupError(
                "Solicitação inválida.",
                400
            );
        }

        const body = raw as {
            dry_run?: unknown;
        };

        if (
            body.dry_run !== undefined &&
            typeof body.dry_run !== "boolean"
        ) {
            throw new CleanupError(
                "dry_run deve ser booleano.",
                400
            );
        }

        // Diagnóstico é o comportamento padrão.

        const dryRun = body.dry_run !== false;

        const db = createClient(url, key, {
            auth: {
                persistSession: false,
                autoRefreshToken: false,
                detectSessionInUrl: false
            }
        });

        const storage = db.storage.from(BUCKET);

        function timeAvailable() {
            return Date.now() - startedAt < MAX_RUNTIME;
        }

        function requireTime() {
            if (!timeAvailable()) {
                throw new CleanupError(
                    "Limite de processamento atingido."
                );
            }
        }

        // ==============================================
        // CONSULTAR COLEÇÃO
        // ==============================================

        async function getAlbum(
            id: string
        ): Promise<Album | null> {

            requireTime();

            return check(
                await db
                    .from("studio_albums")
                    .select("*")
                    .eq("id", id)
                    .maybeSingle()
            ) as Album | null;
        }

        // ==============================================
        // ADQUIRIR BLOQUEIO
        // ==============================================

        async function claim(
            album: Album,
            mode: Mode
        ): Promise<string | null> {

            requireTime();

            const token = crypto.randomUUID();

            const result = mode === "media"

                ? await db.rpc(
                    "studio_claim_media_recovery",
                    {
                        p_album_id: album.id,
                        p_token: token
                    }
                )

                : await db.rpc(
                    "studio_claim_cleanup",
                    {
                        p_album_id: album.id,
                        p_token: token,
                        p_mode: mode
                    }
                );

            return check(result) === true
                ? token
                : null;
        }

        // ==============================================
        // RENOVAR E VALIDAR BLOQUEIO
        // ==============================================

        async function guard(
            album: Album,
            token: string,
            mode: Mode
        ): Promise<Album> {

            requireTime();

            const renewed = check(
                await db.rpc(
                    "studio_renew_cleanup",
                    {
                        p_album_id: album.id,
                        p_token: token
                    }
                )
            );

            if (renewed !== true) {
                throw new CleanupError(
                    "Bloqueio perdido."
                );
            }

            const current = await getAlbum(album.id);

            if (
                !current ||
                current.client_id !== album.client_id ||
                current.cleanup_token !== token ||
                current.cleanup_mode !== mode ||
                !activeLease(current)
            ) {
                throw new CleanupError(
                    "Bloqueio inconsistente."
                );
            }

            if (
                mode === "media" &&
                (
                    current.cleanup_started_at ||
                    expired(current)
                )
            ) {
                throw new CleanupError(
                    "Coleção indisponível."
                );
            }

            if (
                mode !== "media" &&
                !current.cleanup_started_at
            ) {
                throw new CleanupError(
                    "Marcador de exclusão ausente."
                );
            }

            if (
                mode === "automatic" &&
                !expired(current)
            ) {
                throw new CleanupError(
                    "Coleção ainda não venceu."
                );
            }

            return current;
        }

        // ==============================================
        // LIBERAR BLOQUEIO
        // ==============================================

        async function release(
            album: Album,
            token: string,
            mode: Mode
        ): Promise<void> {

            const name = mode === "media"
                ? "studio_release_media_cleanup"
                : "studio_release_cleanup";

            const released = check(
                await db.rpc(name, {
                    p_album_id: album.id,
                    p_token: token
                })
            );

            if (released !== true) {
                throw new CleanupError(
                    "Liberação do bloqueio não confirmada."
                );
            }
        }

        // ==============================================
        // VERIFICAR ARQUIVOS REMOVIDOS
        // ==============================================

        async function verifyRemoved(
            album: Album,
            paths: string[],
            token: string,
            mode: Mode
        ): Promise<void> {

            for (
                let offset = 0;
                offset < paths.length;
                offset += 5
            ) {

                await guard(album, token, mode);

                const batch = paths.slice(
                    offset,
                    offset + 5
                );

                const checks = await Promise.allSettled(
                    batch.map(async path => {

                        validatePath(album, path);

                        const name = path.slice(
                            folder(album).length + 1
                        );

                        const items = check(
                            await storage.list(
                                folder(album),
                                {
                                    search: name,
                                    limit: 100,
                                    offset: 0
                                }
                            )
                        ) || [];

                        if (
                            items.length >= 100 ||
                            items.some(
                                item => item.name === name
                            )
                        ) {
                            throw new CleanupError(
                                "Remoção não confirmada."
                            );
                        }
                    })
                );

                for (const result of checks) {

                    if (result.status === "rejected") {
                        throw result.reason;
                    }
                }
            }
        }

        // ==============================================
        // RECUPERAR FILA PERSISTENTE
        // ==============================================

        async function recoverQueue(
            album: Album,
            token: string,
            mode: Mode
        ): Promise<number> {

            await guard(album, token, mode);

            const items = (
                check(
                    await db
                        .from(QUEUE)
                        .select(
                            "id,album_id,media_id,path,status,attempts"
                        )
                        .eq("album_id", album.id)
                        .neq("status", "completed")
                        .order("updated_at")
                        .limit(MAX_FILES)
                ) || []
            ) as QueueItem[];

            let completed = 0;

            for (const item of items) {

                if (!timeAvailable()) {
                    break;
                }

                await guard(album, token, mode);

                if (
                    !validId(item.id) ||
                    !validId(item.media_id) ||
                    item.album_id !== album.id
                ) {
                    throw new CleanupError(
                        "Fila inconsistente."
                    );
                }

                validatePath(album, item.path);

                // Confirmar que o caminho não foi
                // associado a uma mídia diferente.

                const byId = check(
                    await db
                        .from("studio_photos")
                        .select("id,album_id,path")
                        .eq("id", item.media_id)
                        .maybeSingle()
                ) as Media | null;

                const byPath = check(
                    await db
                        .from("studio_photos")
                        .select("id,album_id,path")
                        .eq("path", item.path)
                        .maybeSingle()
                ) as Media | null;

                for (const media of [byId, byPath]) {

                    if (
                        media &&
                        (
                            media.id !== item.media_id ||
                            media.album_id !== album.id ||
                            media.path !== item.path
                        )
                    ) {
                        throw new CleanupError(
                            "Conflito de identificação da mídia."
                        );
                    }
                }

                await guard(album, token, mode);

                const updated = check(
                    await db
                        .from(QUEUE)
                        .update({
                            status: "processing",
                            attempts: item.attempts + 1,
                            last_error: null
                        })
                        .eq("id", item.id)
                        .eq("album_id", album.id)
                        .eq("attempts", item.attempts)
                        .neq("status", "completed")
                        .select("id")
                        .maybeSingle()
                );

                if (!updated) {
                    throw new CleanupError(
                        "Fila alterada durante processamento."
                    );
                }

                try {

                    await guard(album, token, mode);

                    mutationStarted = true;

                    check(
                        await storage.remove([item.path])
                    );

                    await verifyRemoved(
                        album,
                        [item.path],
                        token,
                        mode
                    );

                    await guard(album, token, mode);

                    const finished = check(
                        await db.rpc(
                            "studio_finish_media_recovery",
                            {
                                p_album_id: album.id,
                                p_token: token,
                                p_queue_id: item.id
                            }
                        )
                    );

                    if (finished !== true) {
                        throw new CleanupError(
                            "Finalização não confirmada."
                        );
                    }

                    recoveredMedia++;
                    completed++;

                    if (byId) {
                        deletedFiles++;
                    }

                } catch (error) {

                    try {

                        await guard(album, token, mode);

                        check(
                            await db
                                .from(QUEUE)
                                .update({
                                    status: "error",
                                    last_error:
                                        "Recuperação interrompida."
                                })
                                .eq("id", item.id)
                                .eq(
                                    "album_id",
                                    album.id
                                )
                                .neq(
                                    "status",
                                    "completed"
                                )
                        );

                    } catch {
                        // A fila permanece disponível
                        // para uma tentativa posterior.
                    }

                    throw error;
                }
            }

            return completed;
        }

        // ==============================================
        // CONTAR REGISTROS
        // ==============================================

        async function countRows(
            table: string,
            albumId: string,
            pendingOnly = false
        ): Promise<number> {

            requireTime();

            let query = db
                .from(table)
                .select("id", {
                    count: "exact",
                    head: true
                })
                .eq("album_id", albumId);

            if (pendingOnly) {
                query = query.neq(
                    "status",
                    "completed"
                );
            }

            const { count, error } = await query;

            if (error) {
                throw error;
            }

            if (count === null) {
                throw new CleanupError(
                    "Contagem indisponível."
                );
            }

            return count;
        }

        // ==============================================
        // PROCESSAR COLEÇÃO COMPLETA
        // ==============================================

        async function removeAlbum(
            album: Album,
            token: string,
            mode: Mode
        ): Promise<boolean> {

            await guard(album, token, mode);

            const recovered = await recoverQueue(
                album,
                token,
                mode
            );

            if (
                await countRows(
                    QUEUE,
                    album.id,
                    true
                ) > 0
            ) {
                return false;
            }

            const budget = MAX_FILES - recovered;

            if (budget <= 0) {
                return false;
            }

            const media = (
                check(
                    await db
                        .from("studio_photos")
                        .select("id,album_id,path")
                        .eq("album_id", album.id)
                        .order("id")
                        .limit(budget)
                ) || []
            ) as Media[];

            for (const item of media) {

                if (
                    !validId(item.id) ||
                    item.album_id !== album.id
                ) {
                    throw new CleanupError(
                        "Registro de mídia inválido."
                    );
                }

                validatePath(album, item.path);
            }

            if (media.length) {

                const paths = media.map(
                    item => item.path
                );

                await guard(album, token, mode);

                mutationStarted = true;

                check(
                    await storage.remove(paths)
                );

                await verifyRemoved(
                    album,
                    paths,
                    token,
                    mode
                );

                await guard(album, token, mode);

                const removed = check(
                    await db
                        .from("studio_photos")
                        .delete()
                        .eq("album_id", album.id)
                        .in(
                            "id",
                            media.map(item => item.id)
                        )
                        .in("path", paths)
                        .select("id")
                ) || [];

                deletedFiles += removed.length;

                if (removed.length !== media.length) {
                    throw new CleanupError(
                        "Exclusão parcial de registros."
                    );
                }
            }

            if (
                await countRows(
                    "studio_photos",
                    album.id
                ) > 0
            ) {
                return false;
            }

            // Remover arquivos órfãos.

            const remainingBudget =
                budget - media.length;

            if (remainingBudget <= 0) {
                return false;
            }

            await guard(album, token, mode);

            const objects = check(
                await storage.list(
                    folder(album),
                    {
                        limit: remainingBudget,
                        offset: 0
                    }
                )
            ) || [];

            const orphanPaths: string[] = [];

            for (const object of objects) {

                if (!object.id) {
                    throw new CleanupError(
                        "Subpasta inesperada."
                    );
                }

                const path =
                    `${folder(album)}/${object.name}`;

                validatePath(album, path);

                orphanPaths.push(path);
            }

            if (orphanPaths.length) {

                const linked = check(
                    await db
                        .from("studio_photos")
                        .select("id")
                        .in("path", orphanPaths)
                        .limit(1)
                ) || [];

                if (linked.length) {
                    throw new CleanupError(
                        "Arquivo órfão possui vínculo."
                    );
                }

                await guard(album, token, mode);

                mutationStarted = true;

                check(
                    await storage.remove(orphanPaths)
                );

                await verifyRemoved(
                    album,
                    orphanPaths,
                    token,
                    mode
                );

                deletedOrphans += orphanPaths.length;
            }

            // Verificação final.

            await guard(album, token, mode);

            const remaining = check(
                await storage.list(
                    folder(album),
                    {
                        limit: 1,
                        offset: 0
                    }
                )
            ) || [];

            if (
                remaining.length ||
                await countRows(
                    "studio_photos",
                    album.id
                ) > 0 ||
                await countRows(
                    QUEUE,
                    album.id,
                    true
                ) > 0
            ) {
                return false;
            }

            await guard(album, token, mode);

            mutationStarted = true;

            const removed = check(
                await db
                    .from("studio_albums")
                    .delete()
                    .eq("id", album.id)
                    .eq("client_id", album.client_id)
                    .eq("cleanup_token", token)
                    .eq("cleanup_mode", mode)
                    .not(
                        "cleanup_started_at",
                        "is",
                        null
                    )
                    .gt(
                        "cleanup_lease_until",
                        new Date().toISOString()
                    )
                    .select("id")
                    .maybeSingle()
            );

            if (!removed) {
                throw new CleanupError(
                    "Exclusão da coleção não confirmada."
                );
            }

            deletedAlbums++;

            return true;
        }

        // ==============================================
        // SELECIONAR COLEÇÕES PENDENTES
        // ==============================================

        const now = new Date().toISOString();

        const leaseFilter =
            `cleanup_lease_until.is.null,cleanup_lease_until.lte.${now}`;

        const manualAlbums = (
            check(
                await db
                    .from("studio_albums")
                    .select("*")
                    .not(
                        "cleanup_started_at",
                        "is",
                        null
                    )
                    .eq("cleanup_mode", "manual")
                    .or(leaseFilter)
                    .order("cleanup_started_at")
                    .limit(MAX_ALBUMS)
            ) || []
        ) as Album[];

        const expiredAlbums = (
            check(
                await db
                    .from("studio_albums")
                    .select("*")
                    .not("expires_at", "is", null)
                    .lte("expires_at", now)
                    .or(
                        "cleanup_started_at.is.null,cleanup_mode.eq.automatic"
                    )
                    .or(leaseFilter)
                    .order("expires_at")
                    .limit(MAX_ALBUMS)
            ) || []
        ) as Album[];

        const pendingQueue = (
            check(
                await db
                    .from(QUEUE)
                    .select("album_id")
                    .neq("status", "completed")
                    .order("updated_at")
                    .limit(MAX_FILES)
            ) || []
        ) as { album_id: string }[];

        const candidates = new Map<
            string,
            { album: Album; mode: Mode }
        >();

        for (const album of manualAlbums) {
            candidates.set(album.id, {
                album,
                mode: "manual"
            });
        }

        for (const album of expiredAlbums) {

            if (!candidates.has(album.id)) {
                candidates.set(album.id, {
                    album,
                    mode: "automatic"
                });
            }
        }

        const queueAlbumIds = [
            ...new Set(
                pendingQueue.map(
                    item => item.album_id
                )
            )
        ];

        if (queueAlbumIds.length) {

            const albums = (
                check(
                    await db
                        .from("studio_albums")
                        .select("*")
                        .in("id", queueAlbumIds)
                        .or(leaseFilter)
                        .limit(MAX_FILES)
                ) || []
            ) as Album[];

            for (const album of albums) {

                if (candidates.has(album.id)) {
                    continue;
                }

                if (album.cleanup_started_at) {

                    if (album.cleanup_mode === "manual") {
                        candidates.set(album.id, {
                            album,
                            mode: "manual"
                        });
                    } else if (
                        album.cleanup_mode === "automatic" &&
                        expired(album)
                    ) {
                        candidates.set(album.id, {
                            album,
                            mode: "automatic"
                        });
                    }

                } else {

                    candidates.set(album.id, {
                        album,
                        mode: expired(album)
                            ? "automatic"
                            : "media"
                    });
                }
            }
        }

        const selected = [
            ...candidates.values()
        ].slice(0, MAX_ALBUMS);

        // ==============================================
        // MODO DIAGNÓSTICO
        // ==============================================

        if (dryRun) {

            return reply({
                success: true,
                version: VERSION,
                dry_run: true,
                expired_albums: expiredAlbums.length,
                manual_albums: manualAlbums.length,
                pending_queue_sample: pendingQueue.length,
                selected_albums: selected.length,
                albums: selected.map(
                    ({ album, mode }) => ({
                        id: album.id,
                        title: album.title,
                        expires_at: album.expires_at,
                        mode
                    })
                ),
                deleted_files: 0,
                deleted_albums: 0,
                duration_ms: Date.now() - startedAt
            });
        }

        // ==============================================
        // EXECUÇÃO REAL
        // ==============================================

        for (const { album, mode } of selected) {

            if (!timeAvailable()) {
                break;
            }

            let token: string | null = null;

            let completed = false;

            try {

                token = await claim(album, mode);

                if (!token) {

                    results.push({
                        album_id: album.id,
                        mode,
                        status: "skipped"
                    });

                    continue;
                }

                processedAlbums++;

                if (mode === "media") {

                    await recoverQueue(
                        album,
                        token,
                        mode
                    );

                    const pending = await countRows(
                        QUEUE,
                        album.id,
                        true
                    );

                    await release(
                        album,
                        token,
                        mode
                    );

                    completed = true;

                    results.push({
                        album_id: album.id,
                        mode,
                        status: pending
                            ? "pending"
                            : "recovered"
                    });

                } else {

                    const deleted = await removeAlbum(
                        album,
                        token,
                        mode
                    );

                    if (!deleted) {

                        await release(
                            album,
                            token,
                            mode
                        );
                    }

                    completed = true;

                    results.push({
                        album_id: album.id,
                        mode,
                        status: deleted
                            ? "deleted"
                            : "pending"
                    });
                }

            } catch (error) {

                const message =
                    error instanceof CleanupError
                        ? error.message
                        : "Falha no processamento.";

                errors.push({
                    album_id: album.id,
                    mode,
                    error: message
                });

                // Em caso de falha, preservar o bloqueio
                // até expirar para permitir recuperação.

                console.error(
                    "S7 Studio cleanup:",
                    album.id,
                    message
                );

            } finally {

                if (token && !completed) {

                    results.push({
                        album_id: album.id,
                        mode,
                        status: "retry_after_lease"
                    });
                }
            }
        }

        // ==============================================
        // CONTAGEM FINAL
        // ==============================================

        const pending = await db
            .from(QUEUE)
            .select("id", {
                count: "exact",
                head: true
            })
            .neq("status", "completed");

        const remaining = await db
            .from("studio_albums")
            .select("id", {
                count: "exact",
                head: true
            })
            .or(
                `expires_at.lte.${new Date().toISOString()},cleanup_started_at.not.is.null`
            );

        if (pending.error || remaining.error) {

            errors.push({
                error: "Contagem final indisponível."
            });
        }

        const success = errors.length === 0;

        return reply({

            success,
            version: VERSION,
            dry_run: false,

            partial:
                !success && mutationStarted,

            processed_albums: processedAlbums,

            deleted_albums: deletedAlbums,

            deleted_files: deletedFiles,

            deleted_orphans: deletedOrphans,

            recovered_media: recoveredMedia,

            deleted_clients: 0,

            pending_queue: pending.count,

            remaining_albums: remaining.count,

            requires_continuation:
                !success ||
                pending.count === null ||
                remaining.count === null ||
                pending.count > 0 ||
                remaining.count > 0,

            results,
            errors,

            duration_ms:
                Date.now() - startedAt

        }, success ? 200 : 500);

    } catch (error) {

        const known =
            error instanceof CleanupError;

        return reply({

            success: false,

            version: VERSION,

            partial: mutationStarted,

            deleted_albums: deletedAlbums,

            deleted_files: deletedFiles,

            recovered_media: recoveredMedia,

            requires_continuation:
                mutationStarted,

            error: known
                ? error.message
                : "Falha na limpeza automática."

        }, known ? error.status : 500);
    }
});

// ======================================================
// FIM — S7 STUDIO 6.3
// Desenvolvido por S7 Systems
// ======================================================