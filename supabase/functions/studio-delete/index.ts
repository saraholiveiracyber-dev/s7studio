
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

// ======================================================
// S7 STUDIO — PRIVATE MEDIA GALLERY 4.2
// Exclusão administrativa
// Audiovisual por Sarah Oliveira
// Desenvolvido por S7 Systems
// ======================================================

const BUCKET = "studio-private";

const BATCH_SIZE = 100;

const UUID_PATTERN =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const corsHeaders = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers":
        "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
};

// ======================================================
// 01. RESPOSTAS
// ======================================================

function json(
    data: Record<string, unknown>,
    status = 200
) {
    return new Response(
        JSON.stringify(data),
        {
            status,
            headers: {
                ...corsHeaders,
                "Content-Type":
                    "application/json; charset=utf-8",
                "Cache-Control": "no-store",
            },
        }
    );
}

class RequestError extends Error {

    status: number;

    constructor(message: string, status = 400) {
        super(message);
        this.status = status;
    }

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

// ======================================================
// 02. SERVIDOR
// ======================================================

Deno.serve(async (req) => {

    if (req.method === "OPTIONS") {

        return new Response(null, {
            status: 204,
            headers: corsHeaders,
        });

    }

    if (req.method !== "POST") {

        return json({
            success: false,
            error: "Método não permitido.",
        }, 405);

    }

    try {

        // ==============================================
        // 03. CONFIGURAÇÕES DO SUPABASE
        // ==============================================

        const supabaseUrl =
            Deno.env.get("SUPABASE_URL");

        const anonKey =
            Deno.env.get("SUPABASE_ANON_KEY");

        const serviceRoleKey =
            Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

        if (
            !supabaseUrl ||
            !anonKey ||
            !serviceRoleKey
        ) {

            throw new RequestError(
                "Configuração do servidor indisponível.",
                500
            );

        }

        // ==============================================
        // 04. VALIDAR AUTENTICAÇÃO
        // ==============================================

        const authorization =
            req.headers.get("Authorization") || "";

        if (!authorization.startsWith("Bearer ")) {

            throw new RequestError(
                "Autenticação obrigatória.",
                401
            );

        }

        const token =
            authorization.slice(7).trim();

        const caller = createClient(
            supabaseUrl,
            anonKey,
            {
                global: {
                    headers: {
                        Authorization: `Bearer ${token}`,
                    },
                },
                auth: {
                    persistSession: false,
                    autoRefreshToken: false,
                },
            }
        );

        const {
            data: authData,
            error: authError,
        } = await caller.auth.getUser(token);

        if (authError || !authData.user) {

            throw new RequestError(
                "Sessão inválida ou expirada.",
                401
            );

        }

        // ==============================================
        // 05. VALIDAR ADMINISTRADOR
        // ==============================================

        const {
            data: isAdmin,
            error: adminError,
        } = await caller.rpc("is_studio_admin");

        if (adminError || isAdmin !== true) {

            throw new RequestError(
                "Acesso administrativo não autorizado.",
                403
            );

        }

        // ==============================================
        // 06. CLIENTE ADMINISTRATIVO
        // ==============================================

        const service = createClient(
            supabaseUrl,
            serviceRoleKey,
            {
                auth: {
                    persistSession: false,
                    autoRefreshToken: false,
                },
            }
        );

        const storage =
            service.storage.from(BUCKET);

        // ==============================================
        // 07. VALIDAR REQUISIÇÃO
        // ==============================================

        let body;

        try {

            body = await req.json();

        } catch {

            throw new RequestError(
                "Requisição inválida."
            );

        }

        const type = String(
            body?.type || ""
        ).trim().toLowerCase();

        const id = String(
            body?.id || ""
        ).trim();

        const confirmation = String(
            body?.confirmation || ""
        ).trim();

        // Simulação por padrão.
        const dryRun = body?.dry_run !== false;

        const allowedTypes = [
            "client",
            "album",
            "photo",
            "video",
        ];

        if (!allowedTypes.includes(type)) {

            throw new RequestError(
                "Tipo de exclusão inválido."
            );

        }

        if (!UUID_PATTERN.test(id)) {

            throw new RequestError(
                "Identificador inválido."
            );

        }

        if (
            !dryRun &&
            confirmation !== "EXCLUIR"
        ) {

            throw new RequestError(
                "Confirmação de exclusão obrigatória."
            );

        }

        // ==============================================
        // 08. CONTADORES
        // ==============================================

        let deletedFiles = 0;
        let deletedAlbums = 0;
        let deletedClients = 0;

        // ==============================================
        // 09. LOCALIZAR COLEÇÃO
        // ==============================================

        async function getAlbum(albumId: string) {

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

            return album;

        }

        // ==============================================
        // 10. LOCALIZAR CLIENTE
        // ==============================================

        async function getClient(clientId: string) {

            const client = check(
                await service
                    .from("studio_clients")
                    .select("id, name, email")
                    .eq("id", clientId)
                    .maybeSingle()
            );

            if (!client) {

                throw new RequestError(
                    "Cliente não encontrado.",
                    404
                );

            }

            return client;

        }

        // ==============================================
        // 11. VALIDAR CAMINHO DO STORAGE
        // ==============================================

        function validatePath(
            path: string,
            clientId: string,
            albumId: string
        ) {

            const prefix =
                `${clientId}/${albumId}/`;

            if (
                typeof path !== "string" ||
                !path.startsWith(prefix) ||
                path.includes("..") ||
                path.includes("\\") ||
                path.length <= prefix.length
            ) {

                throw new RequestError(
                    "Caminho de arquivo inconsistente.",
                    409
                );

            }

        }

        // ==============================================
        // 12. REMOVER ARQUIVOS DO STORAGE
        // ==============================================

        async function removeStorageFiles(
            paths: string[]
        ) {

            if (!paths.length) return;

            const uniquePaths = [
                ...new Set(paths),
            ];

            for (
                let i = 0;
                i < uniquePaths.length;
                i += BATCH_SIZE
            ) {

                const batch =
                    uniquePaths.slice(
                        i,
                        i + BATCH_SIZE
                    );

                const { error } =
                    await storage.remove(batch);

                if (error) {

                    throw error;

                }

            }

        }

        // ==============================================
        // 13. EXCLUIR MÍDIA INDIVIDUAL
        // ==============================================

        async function deleteMedia(
            mediaId: string,
            requestedType: string
        ) {

            const media = check(
                await service
                    .from("studio_photos")
                    .select("*")
                    .eq("id", mediaId)
                    .maybeSingle()
            );

            if (!media) {

                throw new RequestError(
                    "Arquivo não encontrado.",
                    404
                );

            }

            const album =
                await getAlbum(media.album_id);

            validatePath(
                media.path,
                album.client_id,
                album.id
            );

            const isVideo =
                /\.(mp4|mov|webm)$/i.test(
                    media.filename || ""
                );

            if (
                requestedType === "video" &&
                !isVideo
            ) {

                throw new RequestError(
                    "O registro não corresponde a um vídeo."
                );

            }

            if (
                requestedType === "photo" &&
                isVideo
            ) {

                throw new RequestError(
                    "O registro não corresponde a uma fotografia."
                );

            }

            if (dryRun) {

                return {
                    id: media.id,
                    filename: media.filename,
                    album: album.title,
                    files: 1,
                };

            }

            if (album.cleanup_started_at) {

                throw new RequestError(
                    "Esta coleção está em processamento de exclusão.",
                    409
                );

            }

            await removeStorageFiles([
                media.path,
            ]);

            check(
                await service
                    .from("studio_photos")
                    .delete()
                    .eq("id", media.id)
                    .eq("album_id", album.id)
                    .eq("path", media.path)
            );

            deletedFiles++;

            return {
                id: media.id,
                filename: media.filename,
            };

        }

        // ==============================================
        // 14. EXCLUIR COLEÇÃO COMPLETA
        // ==============================================

        async function deleteAlbum(
            albumId: string
        ) {

            const album =
                await getAlbum(albumId);

            const {
                count,
                error: countError,
            } = await service
                .from("studio_photos")
                .select("path", {
                    count: "exact",
                    head: true,
                })
                .eq("album_id", album.id);

            if (countError) {

                throw countError;

            }

            if (dryRun) {

                return {
                    id: album.id,
                    title: album.title,
                    client_id: album.client_id,
                    files: count || 0,
                };

            }

            // Bloqueia novas tentativas de exclusão
            // simultânea por esta função.

            const claimed = check(
                await service
                    .from("studio_albums")
                    .update({
                        cleanup_started_at:
                            new Date().toISOString(),
                    })
                    .eq("id", album.id)
                    .is("cleanup_started_at", null)
                    .select("id")
                    .maybeSingle()
            );

            if (!claimed) {

                throw new RequestError(
                    "Coleção já está em processamento. Verifique antes de tentar novamente.",
                    409
                );

            }

            // Remover registros em lotes.

            while (true) {

                const media = check(
                    await service
                        .from("studio_photos")
                        .select("path")
                        .eq("album_id", album.id)
                        .order("path")
                        .limit(BATCH_SIZE)
                ) || [];

                if (!media.length) {

                    break;

                }

                const paths = media.map(
                    item => item.path
                );

                for (const path of paths) {

                    validatePath(
                        path,
                        album.client_id,
                        album.id
                    );

                }

                await removeStorageFiles(paths);

                const removed = check(
                    await service
                        .from("studio_photos")
                        .delete()
                        .eq("album_id", album.id)
                        .in("path", paths)
                        .select("path")
                );

                if (!removed?.length) {

                    throw new RequestError(
                        "Não foi possível concluir a remoção dos registros.",
                        409
                    );

                }

                deletedFiles += removed.length;

            }

            // Verificar arquivos órfãos antes de
            // excluir definitivamente a coleção.

            const remaining = check(
                await storage.list(
                    `${album.client_id}/${album.id}`,
                    {
                        limit: 1,
                    }
                )
            );

            if (remaining?.length) {

                throw new RequestError(
                    "Existem arquivos restantes no Storage. Revisão administrativa necessária.",
                    409
                );

            }

            check(
                await service
                    .from("studio_albums")
                    .delete()
                    .eq("id", album.id)
                    .eq("client_id", album.client_id)
            );

            deletedAlbums++;

            return {
                id: album.id,
                title: album.title,
            };

        }

        // ==============================================
        // 15. EXCLUIR CLIENTE
        // ==============================================

        async function deleteClient(
            clientId: string
        ) {

            const client =
                await getClient(clientId);

            // Impedir exclusão da própria conta.

            if (client.id === authData.user.id) {

                throw new RequestError(
                    "Você não pode excluir sua própria conta.",
                    403
                );

            }

            // Proteger contas administrativas.

            const administrator = check(
                await service
                    .from("studio_admins")
                    .select("id")
                    .eq("id", client.id)
                    .maybeSingle()
            );

            if (administrator) {

                throw new RequestError(
                    "Contas administrativas não podem ser excluídas por esta função.",
                    403
                );

            }

            const {
                count,
                error: countError,
            } = await service
                .from("studio_albums")
                .select("id", {
                    count: "exact",
                    head: true,
                })
                .eq("client_id", client.id);

            if (countError) {

                throw countError;

            }

            if (dryRun) {

                return {
                    id: client.id,
                    name: client.name,
                    email: client.email,
                    albums: count || 0,
                };

            }

            // Excluir todas as coleções vinculadas.

            while (true) {

                const albums = check(
                    await service
                        .from("studio_albums")
                        .select("id")
                        .eq("client_id", client.id)
                        .order("id")
                        .limit(10)
                ) || [];

                if (!albums.length) {

                    break;

                }

                for (const album of albums) {

                    await deleteAlbum(album.id);

                }

            }

            // Verificar arquivos restantes do cliente.

            const remaining = check(
                await storage.list(client.id, {
                    limit: 1,
                })
            );

            if (remaining?.length) {

                throw new RequestError(
                    "O cliente possui arquivos restantes no Storage.",
                    409
                );

            }

            // Remover a conta de autenticação.
            // Se houver restrições FK, a operação
            // será interrompida para revisão.

            const { error: authDeleteError } =
                await service.auth.admin.deleteUser(
                    client.id
                );

            if (authDeleteError) {

                throw authDeleteError;

            }

            // Remover o cadastro, caso não tenha
            // sido removido por ON DELETE CASCADE.

            check(
                await service
                    .from("studio_clients")
                    .delete()
                    .eq("id", client.id)
            );

            deletedClients++;

            return {
                id: client.id,
                name: client.name,
            };

        }

        // ==============================================
        // 16. EXECUTAR OPERAÇÃO
        // ==============================================

        let result;

        switch (type) {

            case "client":

                result = await deleteClient(id);

                break;

            case "album":

                result = await deleteAlbum(id);

                break;

            case "photo":
            case "video":

                result = await deleteMedia(
                    id,
                    type
                );

                break;

            default:

                throw new RequestError(
                    "Operação não reconhecida."
                );

        }

        // ==============================================
        // 17. RETORNO
        // ==============================================

        return json({

            success: true,

            dry_run: dryRun,

            message: dryRun
                ? "Simulação concluída. Nenhum arquivo foi excluído."
                : "Exclusão concluída com sucesso.",

            type,

            result,

            deleted_files: deletedFiles,

            deleted_albums: deletedAlbums,

            deleted_clients: deletedClients,

        });

    } catch (error) {

        console.error(
            "S7 Studio — Erro administrativo:",
            error
        );

        if (error instanceof RequestError) {

            return json({

                success: false,

                error: error.message,

            }, error.status);

        }

        return json({

            success: false,

            error:
                "Não foi possível concluir a operação. Verifique os registros e arquivos antes de tentar novamente.",

        }, 500);

    }

});
