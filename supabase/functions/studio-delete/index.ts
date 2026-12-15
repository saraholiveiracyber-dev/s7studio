import { createClient } from
    "https://esm.sh/@supabase/supabase-js@2";

// ======================================================
// S7 STUDIO 6.3
// EXCLUSÃO ADMINISTRATIVA COM FILA PERSISTENTE
// Desenvolvido por S7 Systems
// ======================================================

// ======================================================
// 01. CONFIGURAÇÕES
// ======================================================

const VERSION = "6.3";

const BUCKET = "studio-private";

const QUEUE = "studio_media_cleanup_queue";

const BATCH_SIZE = 100;

const VERIFY_CONCURRENCY = 5;

const MAX_RUNTIME = 90000;

const UUID_REGEX =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const HEADERS = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers":
        "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff"
};

// ======================================================
// 02. TIPAGENS
// ======================================================

type CleanupMode = "manual" | "media";

type DeletionType =
    | "client"
    | "album"
    | "photo"
    | "video"
    | "media";

interface StudioAlbum {
    id: string;
    client_id: string;
    title: string;
    expires_at: string | null;
    cleanup_started_at: string | null;
    cleanup_token: string | null;
    cleanup_mode: string | null;
    cleanup_lease_until: string | null;
    intro_photo_path: string | null;
}

interface StudioMedia {
    id: string;
    album_id: string;
    path: string;
    filename: string;
}

interface QueueItem {
    id: string;
    album_id: string;
    media_id: string;
    path: string;
    status: string;
    attempts: number;
}

interface DeleteRequest {
    type?: unknown;
    id?: unknown;
    album_id?: unknown;
    media_ids?: unknown;
    dry_run?: unknown;
    confirmation?: unknown;
}

// ======================================================
// 03. TRATAMENTO DE ERROS
// ======================================================

class RequestError extends Error {

    status: number;

    constructor(
        message: string,
        status = 400
    ) {
        super(message);
        this.name = "RequestError";
        this.status = status;
    }
}

class RuntimeError extends RequestError {

    constructor() {
        super(
            "Limite de processamento atingido. A operação poderá precisar de continuação.",
            409
        );

        this.name = "RuntimeError";
    }
}

// ======================================================
// 04. RESPOSTA JSON
// ======================================================

function reply(
    data: unknown,
    status = 200
): Response {

    return new Response(
        JSON.stringify(data),
        {
            status,
            headers: HEADERS
        }
    );
}

// ======================================================
// 05. VALIDAR RESULTADOS
// ======================================================

function check<T>(
    result: {
        data: T;
        error: unknown;
    }
): T {

    if (result.error) {
        throw result.error;
    }

    return result.data;
}

// ======================================================
// 06. VALIDAR IDENTIFICADORES
// ======================================================

function validId(
    value: unknown
): value is string {

    return (
        typeof value === "string" &&
        UUID_REGEX.test(value)
    );
}

function requireId(
    value: unknown,
    message = "Identificação inválida."
): string {

    if (!validId(value)) {
        throw new RequestError(message);
    }

    return value.toLowerCase();
}

// ======================================================
// 07. IDENTIFICAR MÍDIAS
// ======================================================

function isPhoto(filename: string): boolean {

    return /\.(jpg|jpeg|png|webp)$/i.test(
        filename || ""
    );
}

function isVideo(filename: string): boolean {

    return /\.(mp4|mov|webm)$/i.test(
        filename || ""
    );
}

function isSupportedMedia(
    filename: string
): boolean {

    return (
        isPhoto(filename) ||
        isVideo(filename)
    );
}

// ======================================================
// 08. VALIDAR DATAS
// ======================================================

function isExpired(
    album: StudioAlbum
): boolean {

    if (!album.expires_at) {
        return false;
    }

    const timestamp = Date.parse(
        album.expires_at
    );

    return (
        !Number.isFinite(timestamp) ||
        timestamp <= Date.now()
    );
}

function hasActiveLease(
    album: StudioAlbum
): boolean {

    if (!album.cleanup_lease_until) {
        return false;
    }

    const timestamp = Date.parse(
        album.cleanup_lease_until
    );

    return (
        Number.isFinite(timestamp) &&
        timestamp > Date.now()
    );
}

// ======================================================
// 09. VALIDAR PASTA
// ======================================================

function getAlbumFolder(
    album: StudioAlbum
): string {

    if (
        !validId(album.id) ||
        !validId(album.client_id)
    ) {
        throw new RequestError(
            "Identificação da coleção inconsistente.",
            409
        );
    }

    return `${album.client_id}/${album.id}`;
}

// ======================================================
// 10. VALIDAR CAMINHOS
// ======================================================

function validatePath(
    path: string,
    album: StudioAlbum
): void {

    const prefix =
        `${getAlbumFolder(album)}/`;

    if (
        typeof path !== "string" ||
        !path.startsWith(prefix) ||
        path.includes("..") ||
        path.includes("\\") ||
        path.includes("\0")
    ) {
        throw new RequestError(
            "Caminho de armazenamento inválido.",
            409
        );
    }

    const filename = path.slice(
        prefix.length
    );

    if (
        !filename ||
        filename === "." ||
        filename.includes("/")
    ) {
        throw new RequestError(
            "Estrutura de armazenamento inválida.",
            409
        );
    }
}

// ======================================================
// 11. VALIDAR REGISTRO DE MÍDIA
// ======================================================

function validateMedia(
    media: StudioMedia,
    album: StudioAlbum,
    requestedType?: "photo" | "video"
): void {

    if (
        !validId(media.id) ||
        media.album_id !== album.id
    ) {
        throw new RequestError(
            "Registro de mídia inconsistente.",
            409
        );
    }

    validatePath(media.path, album);

    if (
        requestedType === "photo" &&
        (
            !isPhoto(media.filename) ||
            !isPhoto(media.path)
        )
    ) {
        throw new RequestError(
            "O arquivo não é uma fotografia."
        );
    }

    if (
        requestedType === "video" &&
        (
            !isVideo(media.filename) ||
            !isVideo(media.path)
        )
    ) {
        throw new RequestError(
            "O arquivo não é um vídeo."
        );
    }
}

// ======================================================
// 12. SERVIDOR PRINCIPAL
// ======================================================

Deno.serve(async (req) => {

    const startedAt = Date.now();

    // ==================================================
    // 13. CORS E MÉTODO HTTP
    // ==================================================

    if (req.method === "OPTIONS") {

        return new Response(null, {
            status: 204,
            headers: HEADERS
        });
    }

    if (req.method !== "POST") {

        return reply({
            success: false,
            version: VERSION,
            error: "Método não permitido."
        }, 405);
    }

    // ==================================================
    // 14. CONTADORES E ESTADO
    // ==================================================

    let deletedFiles = 0;

    let deletedAlbums = 0;

    let deletedOrphans = 0;

    let queuedFiles = 0;

    let completedQueueFiles = 0;

    const deletedClients = 0;

    let mutationStarted = false;

    let recoveryRequired = false;

    let lockPreserved = false;

    let queueRegistrationAttempted = false;

    let operationAlbumId: string | null = null;

    let operationMode: CleanupMode | null = null;

    let operationType: DeletionType | null = null;

    let administratorId: string | null = null;

    try {

        // ==============================================
        // 15. VARIÁVEIS DE AMBIENTE
        // ==============================================

        const url = Deno.env.get(
            "SUPABASE_URL"
        );

        const anonKey = Deno.env.get(
            "SUPABASE_ANON_KEY"
        );

        const serviceKey = Deno.env.get(
            "SUPABASE_SERVICE_ROLE_KEY"
        );

        if (!url || !anonKey || !serviceKey) {

            throw new RequestError(
                "Configuração do servidor indisponível.",
                500
            );
        }

        // ==============================================
        // 16. AUTENTICAÇÃO
        // ==============================================

        const authorization =
            req.headers.get("Authorization");

        if (
            !authorization ||
            !authorization.startsWith("Bearer ")
        ) {
            throw new RequestError(
                "Autenticação necessária.",
                401
            );
        }

        const token = authorization
            .slice(7)
            .trim();

        if (!token) {

            throw new RequestError(
                "Token inválido.",
                401
            );
        }

        const caller = createClient(
            url,
            anonKey,
            {
                global: {
                    headers: {
                        Authorization: authorization
                    }
                },
                auth: {
                    persistSession: false,
                    autoRefreshToken: false,
                    detectSessionInUrl: false
                }
            }
        );

        const {
            data: authData,
            error: authError
        } = await caller.auth.getUser(token);

        if (authError || !authData.user) {

            throw new RequestError(
                "Sessão inválida ou expirada.",
                401
            );
        }

        const authenticatedId =
            authData.user.id;

        if (!validId(authenticatedId)) {

            throw new RequestError(
                "Identificação administrativa inválida.",
                401
            );
        }

        administratorId = authenticatedId;

        // ==============================================
        // 17. AUTORIZAÇÃO ADMINISTRATIVA
        // ==============================================

        const administrator = check(
            await caller.rpc(
                "is_studio_admin"
            )
        );

        if (administrator !== true) {

            throw new RequestError(
                "Acesso administrativo negado.",
                403
            );
        }

        // ==============================================
        // 18. CLIENTE PRIVILEGIADO
        // ==============================================

        const service = createClient(
            url,
            serviceKey,
            {
                auth: {
                    persistSession: false,
                    autoRefreshToken: false,
                    detectSessionInUrl: false
                }
            }
        );

        const storage = service.storage.from(
            BUCKET
        );

        // ==============================================
        // 19. VALIDAR SOLICITAÇÃO
        // ==============================================

        let rawBody: unknown;

        try {

            rawBody = await req.json();

        } catch {

            throw new RequestError(
                "Solicitação JSON inválida."
            );
        }

        if (
            !rawBody ||
            typeof rawBody !== "object" ||
            Array.isArray(rawBody)
        ) {
            throw new RequestError(
                "Solicitação inválida."
            );
        }

        const body = rawBody as DeleteRequest;

        // ==============================================
        // 20. CONFIRMAÇÃO OBRIGATÓRIA
        // ==============================================

        if (
            body.dry_run !== false ||
            body.confirmation !== "EXCLUIR"
        ) {
            throw new RequestError(
                "Confirmação de exclusão obrigatória."
            );
        }

        const allowedTypes: DeletionType[] = [
            "client",
            "album",
            "photo",
            "video",
            "media"
        ];

        if (
            typeof body.type !== "string" ||
            !allowedTypes.includes(
                body.type as DeletionType
            )
        ) {
            throw new RequestError(
                "Tipo de exclusão inválido."
            );
        }

        const type =
            body.type as DeletionType;

        operationType = type;

        // ==============================================
        // 21. CONTROLE DE TEMPO
        // ==============================================

        function timeAvailable(): boolean {

            return (
                Date.now() - startedAt
            ) < MAX_RUNTIME;
        }

        function requireTime(): void {

            if (!timeAvailable()) {
                throw new RuntimeError();
            }
        }

        // ==============================================
        // 22. CONSULTAR COLEÇÃO
        // ==============================================

        async function getAlbum(
            albumId: string
        ): Promise<StudioAlbum> {

            requireId(
                albumId,
                "Coleção inválida."
            );

            const album = check(
                await service
                    .from("studio_albums")
                    .select("*")
                    .eq("id", albumId)
                    .maybeSingle()
            );

            if (!album) {

                throw new RequestError(
                    "Coleção não encontrada.",
                    404
                );
            }

            return album as StudioAlbum;
        }

        // ==============================================
        // 23. CONSULTAR MÍDIA
        // ==============================================

        async function getMedia(
            mediaId: string
        ): Promise<StudioMedia> {

            requireId(
                mediaId,
                "Arquivo inválido."
            );

            const media = check(
                await service
                    .from("studio_photos")
                    .select(
                        "id,album_id,path,filename"
                    )
                    .eq("id", mediaId)
                    .maybeSingle()
            );

            if (!media) {

                throw new RequestError(
                    "Arquivo não encontrado.",
                    404
                );
            }

            return media as StudioMedia;
        }

        // ==============================================
        // 24. ADQUIRIR BLOQUEIO
        // ==============================================

        async function claimCleanup(
            albumId: string,
            mode: CleanupMode
        ): Promise<string> {

            requireTime();

            const current =
                await getAlbum(albumId);

            if (hasActiveLease(current)) {

                throw new RequestError(
                    "Existe outra operação em andamento nesta coleção.",
                    409
                );
            }

            if (mode === "media") {

                if (
                    current.cleanup_started_at ||
                    isExpired(current)
                ) {
                    throw new RequestError(
                        "Coleção indisponível para exclusão individual.",
                        409
                    );
                }
            }

            if (mode === "manual") {

                if (
                    current.cleanup_started_at &&
                    current.cleanup_mode !== "manual"
                ) {
                    throw new RequestError(
                        "A coleção está em limpeza automática.",
                        409
                    );
                }

                if (
                    !current.cleanup_started_at &&
                    isExpired(current)
                ) {
                    throw new RequestError(
                        "Coleção vencida. Utilize a limpeza automática.",
                        409
                    );
                }
            }

            const cleanupToken =
                crypto.randomUUID();

            const result = mode === "media"

                ? await service.rpc(
                    "studio_claim_media_cleanup",
                    {
                        p_album_id: albumId,
                        p_token: cleanupToken
                    }
                )

                : await service.rpc(
                    "studio_claim_cleanup",
                    {
                        p_album_id: albumId,
                        p_token: cleanupToken,
                        p_mode: "manual"
                    }
                );

            if (check(result) !== true) {

                throw new RequestError(
                    "Não foi possível bloquear a coleção.",
                    409
                );
            }

            operationAlbumId = albumId;

            operationMode = mode;

            if (mode === "manual") {
                recoveryRequired = true;
            }

            return cleanupToken;
        }

        // ==============================================
        // 25. RENOVAR BLOQUEIO
        // ==============================================

        async function renewCleanup(
            albumId: string,
            cleanupToken: string
        ): Promise<void> {

            requireTime();

            const renewed = check(
                await service.rpc(
                    "studio_renew_cleanup",
                    {
                        p_album_id: albumId,
                        p_token: cleanupToken
                    }
                )
            );

            if (renewed !== true) {

                throw new RequestError(
                    "O bloqueio da operação foi perdido.",
                    409
                );
            }
        }

        // ==============================================
        // 26. VERIFICAR BLOQUEIO
        // ==============================================

        async function verifyClaim(
            albumId: string,
            cleanupToken: string,
            mode: CleanupMode
        ): Promise<StudioAlbum> {

            requireTime();

            const album =
                await getAlbum(albumId);

            if (
                album.cleanup_token !== cleanupToken ||
                album.cleanup_mode !== mode ||
                !hasActiveLease(album)
            ) {
                throw new RequestError(
                    "O controle da operação foi alterado.",
                    409
                );
            }

            if (mode === "manual") {

                if (
                    !album.cleanup_started_at ||
                    !Number.isFinite(
                        Date.parse(
                            album.cleanup_started_at
                        )
                    )
                ) {
                    throw new RequestError(
                        "Bloqueio de exclusão inconsistente.",
                        409
                    );
                }
            }

            if (mode === "media") {

                if (
                    album.cleanup_started_at ||
                    isExpired(album)
                ) {
                    throw new RequestError(
                        "Coleção indisponível.",
                        409
                    );
                }
            }

            return album;
        }

        // ==============================================
        // 27. RENOVAR E VERIFICAR
        // ==============================================

        async function guardCleanup(
            albumId: string,
            cleanupToken: string,
            mode: CleanupMode
        ): Promise<StudioAlbum> {

            await renewCleanup(
                albumId,
                cleanupToken
            );

            return await verifyClaim(
                albumId,
                cleanupToken,
                mode
            );
        }

        // ==============================================
        // 28. LIBERAR BLOQUEIO
        // ==============================================

        async function releaseCleanup(
            albumId: string,
            cleanupToken: string,
            mode: CleanupMode
        ): Promise<void> {

            const functionName = mode === "media"

                ? "studio_release_media_cleanup"

                : "studio_release_cleanup";

            const released = check(
                await service.rpc(
                    functionName,
                    {
                        p_album_id: albumId,
                        p_token: cleanupToken
                    }
                )
            );

            if (released !== true) {

                throw new RequestError(
                    "Não foi possível liberar o bloqueio.",
                    409
                );
            }
        }

        // ==============================================
        // 29. LIBERAÇÃO SEGURA
        // ==============================================

        async function safeReleaseCleanup(
            albumId: string,
            cleanupToken: string,
            mode: CleanupMode
        ): Promise<void> {

            try {

                await releaseCleanup(
                    albumId,
                    cleanupToken,
                    mode
                );

            } catch {

                lockPreserved = true;

                console.error(
                    "S7 Studio — falha ao liberar bloqueio:",
                    albumId
                );
            }
        }

        // ==============================================
        // 30. REGISTRAR FILA PERSISTENTE
        // ==============================================

        async function enqueueMediaCleanup(
            album: StudioAlbum,
            media: StudioMedia[],
            cleanupToken: string
        ): Promise<QueueItem[]> {

            requireTime();

            if (
                !media.length ||
                media.length > BATCH_SIZE
            ) {
                throw new RequestError(
                    "Quantidade de mídias inválida."
                );
            }

            for (const item of media) {

                validateMedia(item, album);
            }

            await guardCleanup(
                album.id,
                cleanupToken,
                "media"
            );

            const ids = [
                ...new Set(
                    media.map(item => item.id)
                )
            ];

            // Uma falha de comunicação pode ocorrer
            // mesmo depois de o banco confirmar a fila.

            queueRegistrationAttempted = true;

            recoveryRequired = true;

            const registered = check(
                await service.rpc(
                    "studio_enqueue_media_cleanup",
                    {
                        p_album_id: album.id,
                        p_token: cleanupToken,
                        p_media_ids: ids,
                        p_requested_by: authenticatedId
                    }
                )
            );

            if (registered !== ids.length) {

                throw new RequestError(
                    "Não foi possível confirmar o registro de todas as mídias.",
                    409
                );
            }

            queuedFiles += registered;

            const queueItems = (
                check(
                    await service
                        .from(QUEUE)
                        .select(
                            "id,album_id,media_id,path,status,attempts"
                        )
                        .eq("album_id", album.id)
                        .in("media_id", ids)
                        .neq("status", "completed")
                ) || []
            ) as QueueItem[];

            if (queueItems.length !== ids.length) {

                throw new RequestError(
                    "Fila de recuperação inconsistente.",
                    409
                );
            }

            const mediaMap = new Map(
                media.map(item => [
                    item.id,
                    item
                ])
            );

            for (const item of queueItems) {

                const original =
                    mediaMap.get(item.media_id);

                if (
                    !validId(item.id) ||
                    !original ||
                    item.album_id !== album.id ||
                    item.path !== original.path
                ) {
                    throw new RequestError(
                        "Registro da fila inválido.",
                        409
                    );
                }

                validatePath(
                    item.path,
                    album
                );
            }

            return queueItems;
        }

        // ==============================================
        // 31. MARCAR FILA COMO PROCESSANDO
        // ==============================================

        async function markQueueProcessing(
            album: StudioAlbum,
            queueItems: QueueItem[],
            cleanupToken: string
        ): Promise<void> {

            for (const item of queueItems) {

                await guardCleanup(
                    album.id,
                    cleanupToken,
                    "media"
                );

                const updated = check(
                    await service
                        .from(QUEUE)
                        .update({
                            status: "processing",
                            attempts: item.attempts + 1,
                            last_error: null
                        })
                        .eq("id", item.id)
                        .eq("album_id", album.id)
                        .eq("media_id", item.media_id)
                        .eq("path", item.path)
                        .eq("attempts", item.attempts)
                        .neq("status", "completed")
                        .select("id")
                        .maybeSingle()
                );

                if (!updated) {

                    throw new RequestError(
                        "Não foi possível iniciar o processamento da fila.",
                        409
                    );
                }
            }
        }

        // ==============================================
        // 32. FINALIZAR FILA
        // ==============================================

        async function completeQueueItems(
            album: StudioAlbum,
            queueItems: QueueItem[],
            cleanupToken: string
        ): Promise<void> {

            if (!queueItems.length) {
                return;
            }

            await guardCleanup(
                album.id,
                cleanupToken,
                "media"
            );

            const ids = queueItems.map(
                item => item.id
            );

            const mediaIds = queueItems.map(
                item => item.media_id
            );

            const paths = queueItems.map(
                item => item.path
            );

            // Confirmar que não existem registros
            // vinculados aos IDs ou caminhos removidos.

            const remainingIds = check(
                await service
                    .from("studio_photos")
                    .select("id")
                    .in("id", mediaIds)
                    .limit(1)
            ) || [];

            const remainingPaths = check(
                await service
                    .from("studio_photos")
                    .select("id")
                    .in("path", paths)
                    .limit(1)
            ) || [];

            if (
                remainingIds.length ||
                remainingPaths.length
            ) {
                throw new RequestError(
                    "Ainda existem registros vinculados à fila.",
                    409
                );
            }

            await guardCleanup(
                album.id,
                cleanupToken,
                "media"
            );

            const completed = check(
                await service
                    .from(QUEUE)
                    .update({
                        status: "completed",
                        completed_at:
                            new Date().toISOString(),
                        last_error: null
                    })
                    .eq("album_id", album.id)
                    .in("id", ids)
                    .eq("status", "processing")
                    .select("id")
            ) || [];

            completedQueueFiles += completed.length;

            if (
                completed.length !== queueItems.length
            ) {
                throw new RequestError(
                    "A finalização da fila foi parcialmente concluída.",
                    409
                );
            }
        }

        // ==============================================
        // 33. REGISTRAR FALHA NA FILA
        // ==============================================

        async function markQueueError(
            albumId: string,
            queueItems: QueueItem[],
            cleanupToken: string
        ): Promise<void> {

            if (!queueItems.length) {
                return;
            }

            try {

                // Não alterar a fila se o bloqueio
                // já pertencer a outro processamento.

                const album =
                    await getAlbum(albumId);

                if (
                    album.cleanup_token !== cleanupToken ||
                    album.cleanup_mode !== "media" ||
                    !hasActiveLease(album)
                ) {
                    return;
                }

                check(
                    await service
                        .from(QUEUE)
                        .update({
                            status: "error",
                            last_error:
                                "Exclusão interrompida. Aguardando recuperação."
                        })
                        .eq("album_id", albumId)
                        .in(
                            "id",
                            queueItems.map(
                                item => item.id
                            )
                        )
                        .neq("status", "completed")
                );

            } catch {

                console.error(
                    "S7 Studio — não foi possível atualizar a fila:",
                    albumId
                );
            }
        }

        // ==============================================
        // 34. VERIFICAR REMOÇÃO DO STORAGE
        // ==============================================

        async function verifyStorageRemoval(
            album: StudioAlbum,
            paths: string[],
            cleanupToken: string,
            mode: CleanupMode
        ): Promise<void> {

            if (!paths.length) {
                return;
            }

            const folder =
                getAlbumFolder(album);

            const uniquePaths = [
                ...new Set(paths)
            ];

            for (const path of uniquePaths) {

                validatePath(path, album);
            }

            for (
                let offset = 0;
                offset < uniquePaths.length;
                offset += VERIFY_CONCURRENCY
            ) {

                requireTime();

                await guardCleanup(
                    album.id,
                    cleanupToken,
                    mode
                );

                const batch = uniquePaths.slice(
                    offset,
                    offset + VERIFY_CONCURRENCY
                );

                const verification =
                    await Promise.allSettled(
                        batch.map(async path => {

                            const filename = path.slice(
                                folder.length + 1
                            );

                            const items = check(
                                await storage.list(
                                    folder,
                                    {
                                        search: filename,
                                        limit: 100,
                                        offset: 0
                                    }
                                )
                            ) || [];

                            if (
                                items.some(
                                    item =>
                                        item.name === filename
                                )
                            ) {
                                throw new RequestError(
                                    "Um arquivo ainda permanece no armazenamento.",
                                    409
                                );
                            }

                            if (items.length >= 100) {

                                throw new RequestError(
                                    "Verificação do armazenamento inconclusiva.",
                                    409
                                );
                            }
                        })
                    );

                for (const result of verification) {

                    if (
                        result.status === "rejected"
                    ) {
                        throw result.reason;
                    }
                }
            }
        }

        // ==============================================
        // 35. LIMPAR REFERÊNCIA DA ABERTURA
        // ==============================================

        async function clearIntroReference(
            albumId: string,
            paths: string[],
            cleanupToken: string,
            mode: CleanupMode
        ): Promise<void> {

            if (!paths.length) {
                return;
            }

            await guardCleanup(
                albumId,
                cleanupToken,
                mode
            );

            check(
                await service
                    .from("studio_albums")
                    .update({
                        intro_photo_path: null
                    })
                    .eq("id", albumId)
                    .eq(
                        "cleanup_token",
                        cleanupToken
                    )
                    .eq("cleanup_mode", mode)
                    .in("intro_photo_path", paths)
            );
        }

        // ==============================================
        // 36. EXCLUIR REGISTROS E ARQUIVOS
        // ==============================================

        async function removeMediaRecords(
            album: StudioAlbum,
            media: StudioMedia[],
            cleanupToken: string,
            mode: CleanupMode
        ): Promise<number> {

            if (!media.length) {
                return 0;
            }

            if (media.length > BATCH_SIZE) {

                throw new RequestError(
                    "Limite de arquivos por lote excedido."
                );
            }

            requireTime();

            for (const item of media) {

                validateMedia(item, album);
            }

            const paths = [
                ...new Set(
                    media.map(item => item.path)
                )
            ];

            const ids = media.map(
                item => item.id
            );

            let queueItems: QueueItem[] = [];

            try {

                // ======================================
                // REGISTRAR FILA ANTES DA EXCLUSÃO
                // ======================================

                if (mode === "media") {

                    queueItems =
                        await enqueueMediaCleanup(
                            album,
                            media,
                            cleanupToken
                        );

                    await markQueueProcessing(
                        album,
                        queueItems,
                        cleanupToken
                    );
                }

                // ======================================
                // VALIDAR BLOQUEIO
                // ======================================

                await guardCleanup(
                    album.id,
                    cleanupToken,
                    mode
                );

                requireTime();

                // ======================================
                // REMOVER ARQUIVOS FÍSICOS
                // ======================================

                mutationStarted = true;

                recoveryRequired = true;

                check(
                    await storage.remove(paths)
                );

                // ======================================
                // CONFIRMAR REMOÇÃO
                // ======================================

                await verifyStorageRemoval(
                    album,
                    paths,
                    cleanupToken,
                    mode
                );

                // ======================================
                // LIMPAR ABERTURA
                // ======================================

                await clearIntroReference(
                    album.id,
                    paths,
                    cleanupToken,
                    mode
                );

                await guardCleanup(
                    album.id,
                    cleanupToken,
                    mode
                );

                // ======================================
                // REMOVER REGISTROS
                // ======================================

                const removed = check(
                    await service
                        .from("studio_photos")
                        .delete()
                        .eq("album_id", album.id)
                        .in("id", ids)
                        .in("path", paths)
                        .select("id")
                ) || [];

                deletedFiles += removed.length;

                if (
                    removed.length !== media.length
                ) {
                    throw new RequestError(
                        "Exclusão parcialmente concluída.",
                        409
                    );
                }

                // ======================================
                // FINALIZAR FILA PERSISTENTE
                // ======================================

                if (mode === "media") {

                    await verifyStorageRemoval(
                        album,
                        paths,
                        cleanupToken,
                        mode
                    );

                    await completeQueueItems(
                        album,
                        queueItems,
                        cleanupToken
                    );
                }

                return removed.length;

            } catch (error) {

                if (
                    mode === "media" &&
                    queueItems.length
                ) {

                    await markQueueError(
                        album.id,
                        queueItems,
                        cleanupToken
                    );
                }

                throw error;
            }
        }

        // ==============================================
        // 37. EXCLUSÃO INDIVIDUAL
        // ==============================================

        async function deleteSingleMedia(
            mediaId: string,
            requestedType: "photo" | "video"
        ): Promise<void> {

            const initial =
                await getMedia(mediaId);

            const albumId =
                initial.album_id;

            const initialAlbum =
                await getAlbum(albumId);

            validateMedia(
                initial,
                initialAlbum,
                requestedType
            );

            const cleanupToken =
                await claimCleanup(
                    albumId,
                    "media"
                );

            let completed = false;

            try {

                const album =
                    await guardCleanup(
                        albumId,
                        cleanupToken,
                        "media"
                    );

                const media =
                    await getMedia(mediaId);

                validateMedia(
                    media,
                    album,
                    requestedType
                );

                await removeMediaRecords(
                    album,
                    [media],
                    cleanupToken,
                    "media"
                );

                completed = true;

                recoveryRequired = false;

            } finally {

                if (
                    completed ||
                    (
                        !mutationStarted &&
                        !queueRegistrationAttempted
                    )
                ) {

                    await safeReleaseCleanup(
                        albumId,
                        cleanupToken,
                        "media"
                    );

                } else {

                    lockPreserved = true;

                    recoveryRequired = true;
                }
            }
        }

        // ==============================================
        // 38. EXCLUSÃO MÚLTIPLA
        // ==============================================

        async function deleteSelectedMedia(
            albumId: string,
            mediaIds: unknown
        ): Promise<void> {

            requireId(
                albumId,
                "Coleção inválida."
            );

            if (
                !Array.isArray(mediaIds) ||
                !mediaIds.length ||
                mediaIds.length > BATCH_SIZE ||
                mediaIds.some(id => !validId(id))
            ) {
                throw new RequestError(
                    "Selecione até 100 arquivos válidos."
                );
            }

            const ids = [
                ...new Set(
                    (mediaIds as string[]).map(
                        id => id.toLowerCase()
                    )
                )
            ];

            const cleanupToken =
                await claimCleanup(
                    albumId,
                    "media"
                );

            let completed = false;

            try {

                const album =
                    await guardCleanup(
                        albumId,
                        cleanupToken,
                        "media"
                    );

                const media = (
                    check(
                        await service
                            .from("studio_photos")
                            .select(
                                "id,album_id,path,filename"
                            )
                            .eq("album_id", albumId)
                            .in("id", ids)
                    ) || []
                ) as StudioMedia[];

                if (media.length !== ids.length) {

                    throw new RequestError(
                        "Existem arquivos inexistentes ou fora da coleção.",
                        409
                    );
                }

                for (const item of media) {

                    validateMedia(item, album);

                    if (
                        !isSupportedMedia(
                            item.filename
                        ) ||
                        !isSupportedMedia(
                            item.path
                        ) ||
                        isPhoto(item.filename) !==
                            isPhoto(item.path)
                    ) {
                        throw new RequestError(
                            "Formato de mídia inconsistente.",
                            409
                        );
                    }
                }

                await removeMediaRecords(
                    album,
                    media,
                    cleanupToken,
                    "media"
                );

                completed = true;

                recoveryRequired = false;

            } finally {

                if (
                    completed ||
                    (
                        !mutationStarted &&
                        !queueRegistrationAttempted
                    )
                ) {

                    await safeReleaseCleanup(
                        albumId,
                        cleanupToken,
                        "media"
                    );

                } else {

                    lockPreserved = true;

                    recoveryRequired = true;
                }
            }
        }

        // ==============================================
        // 39. CONTAR MÍDIAS RESTANTES
        // ==============================================

        async function countRemainingMedia(
            albumId: string
        ): Promise<number> {

            requireTime();

            const {
                count,
                error
            } = await service
                .from("studio_photos")
                .select("id", {
                    count: "exact",
                    head: true
                })
                .eq("album_id", albumId);

            if (error) {
                throw error;
            }

            if (count === null) {

                throw new RequestError(
                    "Não foi possível verificar as mídias restantes.",
                    500
                );
            }

            return count;
        }

        // ==============================================
        // 40. REMOVER ARQUIVOS ÓRFÃOS
        // ==============================================

        async function removeAlbumOrphans(
            album: StudioAlbum,
            cleanupToken: string
        ): Promise<void> {

            const folder =
                getAlbumFolder(album);

            while (true) {

                requireTime();

                await guardCleanup(
                    album.id,
                    cleanupToken,
                    "manual"
                );

                const remaining = check(
                    await storage.list(
                        folder,
                        {
                            limit: BATCH_SIZE,
                            offset: 0,
                            sortBy: {
                                column: "name",
                                order: "asc"
                            }
                        }
                    )
                ) || [];

                if (!remaining.length) {
                    return;
                }

                const paths: string[] = [];

                for (const item of remaining) {

                    if (!item.id) {

                        throw new RequestError(
                            "Subpasta inesperada no armazenamento.",
                            409
                        );
                    }

                    const path =
                        `${folder}/${item.name}`;

                    validatePath(path, album);

                    paths.push(path);
                }

                const registered = check(
                    await service
                        .from("studio_photos")
                        .select("id,path")
                        .in("path", paths)
                ) || [];

                if (registered.length) {

                    throw new RequestError(
                        "Existem arquivos com registros vinculados.",
                        409
                    );
                }

                await guardCleanup(
                    album.id,
                    cleanupToken,
                    "manual"
                );

                requireTime();

                mutationStarted = true;

                recoveryRequired = true;

                check(
                    await storage.remove(paths)
                );

                await verifyStorageRemoval(
                    album,
                    paths,
                    cleanupToken,
                    "manual"
                );

                deletedOrphans += paths.length;
            }
        }

        // ==============================================
        // 41. VERIFICAR STORAGE VAZIO
        // ==============================================

        async function storageIsEmpty(
            album: StudioAlbum
        ): Promise<boolean> {

            requireTime();

            const remaining = check(
                await storage.list(
                    getAlbumFolder(album),
                    {
                        limit: 1,
                        offset: 0
                    }
                )
            ) || [];

            return remaining.length === 0;
        }

        // ==============================================
        // 42. FINALIZAR FILAS DE COLEÇÃO REMOVIDA
        // ==============================================

        async function completeAlbumQueue(
            album: StudioAlbum,
            cleanupToken: string
        ): Promise<void> {

            while (true) {

                await guardCleanup(
                    album.id,
                    cleanupToken,
                    "manual"
                );

                const pending = (
                    check(
                        await service
                            .from(QUEUE)
                            .select(
                                "id,album_id,media_id,path,status,attempts"
                            )
                            .eq("album_id", album.id)
                            .neq("status", "completed")
                            .order("id")
                            .limit(BATCH_SIZE)
                    ) || []
                ) as QueueItem[];

                if (!pending.length) {
                    return;
                }

                for (const item of pending) {

                    if (
                        !validId(item.id) ||
                        !validId(item.media_id) ||
                        item.album_id !== album.id
                    ) {
                        throw new RequestError(
                            "Fila da coleção inconsistente.",
                            409
                        );
                    }

                    validatePath(
                        item.path,
                        album
                    );
                }

                const paths = pending.map(
                    item => item.path
                );

                const mediaIds = pending.map(
                    item => item.media_id
                );

                const remainingIds = check(
                    await service
                        .from("studio_photos")
                        .select("id")
                        .in("id", mediaIds)
                        .limit(1)
                ) || [];

                const remainingPaths = check(
                    await service
                        .from("studio_photos")
                        .select("id")
                        .in("path", paths)
                        .limit(1)
                ) || [];

                if (
                    remainingIds.length ||
                    remainingPaths.length
                ) {
                    throw new RequestError(
                        "Ainda existem mídias vinculadas à fila.",
                        409
                    );
                }

                await verifyStorageRemoval(
                    album,
                    paths,
                    cleanupToken,
                    "manual"
                );

                await guardCleanup(
                    album.id,
                    cleanupToken,
                    "manual"
                );

                const completed = check(
                    await service
                        .from(QUEUE)
                        .update({
                            status: "completed",
                            completed_at:
                                new Date().toISOString(),
                            last_error: null
                        })
                        .eq("album_id", album.id)
                        .in(
                            "id",
                            pending.map(
                                item => item.id
                            )
                        )
                        .neq("status", "completed")
                        .select("id")
                ) || [];

                completedQueueFiles +=
                    completed.length;

                if (
                    completed.length !== pending.length
                ) {
                    throw new RequestError(
                        "Não foi possível finalizar a fila da coleção.",
                        409
                    );
                }
            }
        }

        // ==============================================
        // 43. FINALIZAR EXCLUSÃO DA COLEÇÃO
        // ==============================================

        async function finalizeAlbum(
            album: StudioAlbum,
            cleanupToken: string
        ): Promise<void> {

            requireTime();

            await guardCleanup(
                album.id,
                cleanupToken,
                "manual"
            );

            if (
                await countRemainingMedia(
                    album.id
                ) !== 0
            ) {
                throw new RequestError(
                    "Ainda existem mídias vinculadas.",
                    409
                );
            }

            if (!await storageIsEmpty(album)) {

                throw new RequestError(
                    "Ainda existem arquivos no armazenamento.",
                    409
                );
            }

            // Finalizar solicitações individuais
            // que foram abrangidas pela exclusão
            // completa da coleção.

            await completeAlbumQueue(
                album,
                cleanupToken
            );

            await guardCleanup(
                album.id,
                cleanupToken,
                "manual"
            );

            if (
                await countRemainingMedia(
                    album.id
                ) !== 0 ||
                !await storageIsEmpty(album)
            ) {
                throw new RequestError(
                    "A coleção ainda possui arquivos pendentes.",
                    409
                );
            }

            await verifyClaim(
                album.id,
                cleanupToken,
                "manual"
            );

            requireTime();

            mutationStarted = true;

            const removed = check(
                await service
                    .from("studio_albums")
                    .delete()
                    .eq("id", album.id)
                    .eq(
                        "client_id",
                        album.client_id
                    )
                    .eq(
                        "cleanup_token",
                        cleanupToken
                    )
                    .eq(
                        "cleanup_mode",
                        "manual"
                    )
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

                throw new RequestError(
                    "Não foi possível concluir a exclusão da coleção.",
                    409
                );
            }

            deletedAlbums++;

            recoveryRequired = false;
        }

        // ==============================================
        // 44. EXCLUIR COLEÇÃO COMPLETA
        // ==============================================

        async function deleteAlbum(
            albumId: string
        ): Promise<void> {

            const initial =
                await getAlbum(albumId);

            if (
                isExpired(initial) &&
                !(
                    initial.cleanup_started_at &&
                    initial.cleanup_mode === "manual"
                )
            ) {
                throw new RequestError(
                    "Coleção vencida. Utilize a limpeza automática.",
                    409
                );
            }

            const cleanupToken =
                await claimCleanup(
                    albumId,
                    "manual"
                );

            let completed = false;

            try {

                const album =
                    await guardCleanup(
                        albumId,
                        cleanupToken,
                        "manual"
                    );

                // ======================================
                // PROCESSAR MÍDIAS EM LOTES
                // ======================================

                while (true) {

                    requireTime();

                    await guardCleanup(
                        albumId,
                        cleanupToken,
                        "manual"
                    );

                    const media = (
                        check(
                            await service
                                .from("studio_photos")
                                .select(
                                    "id,album_id,path,filename"
                                )
                                .eq(
                                    "album_id",
                                    albumId
                                )
                                .order("id")
                                .limit(BATCH_SIZE)
                        ) || []
                    ) as StudioMedia[];

                    if (!media.length) {
                        break;
                    }

                    await removeMediaRecords(
                        album,
                        media,
                        cleanupToken,
                        "manual"
                    );
                }

                // ======================================
                // REMOVER ARQUIVOS ÓRFÃOS
                // ======================================

                await removeAlbumOrphans(
                    album,
                    cleanupToken
                );

                // ======================================
                // FINALIZAR COLEÇÃO
                // ======================================

                await finalizeAlbum(
                    album,
                    cleanupToken
                );

                completed = true;

            } catch (error) {

                recoveryRequired = true;

                throw error;

            } finally {

                if (!completed) {

                    if (mutationStarted) {

                        lockPreserved = true;

                    } else {

                        await safeReleaseCleanup(
                            albumId,
                            cleanupToken,
                            "manual"
                        );
                    }
                }
            }
        }

        // ==============================================
        // 45. PROTEGER CONTAS DE CLIENTES
        // ==============================================

        async function deleteClient(
            clientId: string
        ): Promise<void> {

            requireId(
                clientId,
                "Cliente inválido."
            );

            if (clientId === authenticatedId) {

                throw new RequestError(
                    "Não é possível excluir sua própria conta.",
                    403
                );
            }

            const protectedAdministrator = check(
                await service
                    .from("studio_admins")
                    .select("id")
                    .eq("id", clientId)
                    .maybeSingle()
            );

            if (protectedAdministrator) {

                throw new RequestError(
                    "Contas administrativas não podem ser excluídas.",
                    403
                );
            }

            // Nenhuma conta de auth.users será
            // removida enquanto a autenticação
            // estiver compartilhada com outros sistemas.

            throw new RequestError(
                "A exclusão de contas está temporariamente bloqueada. Exclua somente coleções ou mídias.",
                403
            );
        }

        // ==============================================
        // 46. EXECUTAR OPERAÇÃO
        // ==============================================

        switch (type) {

            case "photo":

                await deleteSingleMedia(
                    requireId(
                        body.id,
                        "Fotografia inválida."
                    ),
                    "photo"
                );

                break;

            case "video":

                await deleteSingleMedia(
                    requireId(
                        body.id,
                        "Vídeo inválido."
                    ),
                    "video"
                );

                break;

            case "media":

                await deleteSelectedMedia(
                    requireId(
                        body.album_id,
                        "Coleção inválida."
                    ),
                    body.media_ids
                );

                break;

            case "album":

                await deleteAlbum(
                    requireId(
                        body.id,
                        "Coleção inválida."
                    )
                );

                break;

            case "client":

                await deleteClient(
                    requireId(
                        body.id,
                        "Cliente inválido."
                    )
                );

                break;
        }

        // ==============================================
        // 47. MENSAGENS DE SUCESSO
        // ==============================================

        const messages: Record<
            DeletionType,
            string
        > = {

            photo:
                "Fotografia excluída com sucesso.",

            video:
                "Vídeo excluído com sucesso.",

            media:
                "Arquivos selecionados excluídos com sucesso.",

            album:
                "Coleção excluída com sucesso.",

            client:
                "Operação concluída."
        };

        // ==============================================
        // 48. REGISTRAR RESULTADO
        // ==============================================

        const duration =
            Date.now() - startedAt;

        console.info(
            "S7 Studio 6.3 — exclusão administrativa:",
            JSON.stringify({

                administrator_id:
                    authenticatedId,

                type,

                album_id:
                    operationAlbumId,

                deleted_files:
                    deletedFiles,

                deleted_albums:
                    deletedAlbums,

                deleted_clients:
                    deletedClients,

                deleted_orphans:
                    deletedOrphans,

                queued_files:
                    queuedFiles,

                completed_queue_files:
                    completedQueueFiles,

                lock_preserved:
                    lockPreserved,

                duration_ms:
                    duration
            })
        );

        // ==============================================
        // 49. RESPOSTA FINAL
        // ==============================================

        return reply({

            success: true,

            version: VERSION,

            dry_run: false,

            partial: false,

            type,

            album_id:
                operationAlbumId,

            message:
                messages[type],

            warning:

                lockPreserved

                    ? "Arquivos removidos, mas a liberação do bloqueio não foi confirmada."

                    : null,

            deleted_files:
                deletedFiles,

            deleted_albums:
                deletedAlbums,

            deleted_clients:
                deletedClients,

            deleted_orphans:
                deletedOrphans,

            queued_files:
                queuedFiles,

            completed_queue_files:
                completedQueueFiles,

            lock_preserved:
                lockPreserved,

            requires_continuation:
                false,

            duration_ms:
                duration,

            result: {

                deleted_files:
                    deletedFiles,

                deleted_albums:
                    deletedAlbums,

                deleted_clients:
                    deletedClients,

                deleted_orphans:
                    deletedOrphans,

                queued_files:
                    queuedFiles,

                completed_queue_files:
                    completedQueueFiles
            }
        });

    } catch (error) {

        // ==============================================
        // 50. TRATAMENTO GLOBAL DE FALHAS
        // ==============================================

        const known =
            error instanceof RequestError;

        const message = known

            ? error.message

            : "Não foi possível concluir a exclusão. Verifique os registros e a fila de recuperação.";

        console.error(
            "S7 Studio 6.3 — falha administrativa:",
            JSON.stringify({

                administrator_id:
                    administratorId,

                type:
                    operationType,

                album_id:
                    operationAlbumId,

                partial:
                    mutationStarted,

                queued_files:
                    queuedFiles,

                completed_queue_files:
                    completedQueueFiles,

                recovery_required:
                    recoveryRequired,

                error:
                    message
            })
        );

        return reply({

            success: false,

            version: VERSION,

            dry_run: false,

            partial:
                mutationStarted,

            type:
                operationType,

            album_id:
                operationAlbumId,

            cleanup_mode:
                operationMode,

            deleted_files:
                deletedFiles,

            deleted_albums:
                deletedAlbums,

            deleted_clients:
                deletedClients,

            deleted_orphans:
                deletedOrphans,

            queued_files:
                queuedFiles,

            completed_queue_files:
                completedQueueFiles,

            queue_registration_attempted:
                queueRegistrationAttempted,

            lock_preserved:
                lockPreserved,

            requires_continuation:
                recoveryRequired,

            automatic_recovery:
                recoveryRequired &&
                operationMode === "manual",

            queue_recovery_required:
                recoveryRequired &&
                operationMode === "media",

            requires_manual_review:
                recoveryRequired &&
                operationMode === "media",

            duration_ms:
                Date.now() - startedAt,

            error:
                message

        }, known ? error.status : 500);
    }
});

// ======================================================
// FIM — S7 STUDIO 6.3
// Desenvolvido por S7 Systems
// ======================================================