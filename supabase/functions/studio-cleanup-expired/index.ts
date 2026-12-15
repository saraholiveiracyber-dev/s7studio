
import { createClient } from
    'https://esm.sh/@supabase/supabase-js@2';

// ==========================================
// S7 STUDIO
// EXCLUSÃO DE COLEÇÕES EXPIRADAS
// ==========================================

const BUCKET = 'studio-private';

const MAX_ALBUMS = 5;

const MAX_FILES = 100;

const headers = {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store'
};

// ==========================================
// RESPOSTA JSON
// ==========================================

function reply(
    data: unknown,
    status = 200
) {

    return new Response(
        JSON.stringify(data),
        {
            status,
            headers
        }
    );

}

// ==========================================
// SERVIDOR
// ==========================================

Deno.serve(async (req) => {

    if (req.method !== 'POST') {

        return reply({
            error: 'Método não permitido.'
        }, 405);

    }

    try {

        // ==================================
        // CONFIGURAÇÕES
        // ==================================

        const url = Deno.env.get(
            'SUPABASE_URL'
        );

        const serviceKey = Deno.env.get(
            'SUPABASE_SERVICE_ROLE_KEY'
        );

        const cleanupSecret = Deno.env.get(
            'STUDIO_CLEANUP_SECRET'
        );

        if (
            !url ||
            !serviceKey ||
            !cleanupSecret
        ) {

            return reply({
                error: 'Configuração indisponível.'
            }, 500);

        }

        // ==================================
        // AUTORIZAÇÃO DA ROTINA
        // ==================================

        const providedSecret =
            req.headers.get('x-cleanup-secret');

        if (
            !providedSecret ||
            providedSecret !== cleanupSecret
        ) {

            return reply({
                error: 'Acesso negado.'
            }, 401);

        }

        // ==================================
        // MODO DE EXECUÇÃO
        // ==================================

        let body;

        try {

            body = await req.json();

        } catch {

            return reply({
                error: 'Solicitação inválida.'
            }, 400);

        }

        // Por segurança, o modo padrão
        // apenas simula a exclusão.

        const dryRun = body?.dry_run !== false;

        // ==================================
        // CLIENTE ADMINISTRATIVO
        // ==================================

        const db = createClient(
            url,
            serviceKey,
            {
                auth: {
                    persistSession: false,
                    autoRefreshToken: false
                }
            }
        );

        const bucket = db.storage.from(BUCKET);

        const now = new Date().toISOString();

        // ==================================
        // LOCALIZAR COLEÇÕES EXPIRADAS
        // ==================================

        const {
            data: albums,
            error: albumsError
        } = await db
            .from('studio_albums')
            .select(
                'id, title, client_id, expires_at, cleanup_started_at'
            )
            .not('expires_at', 'is', null)
            .lte('expires_at', now)
            .order('expires_at', {
                ascending: true
            })
            .limit(MAX_ALBUMS);

        if (albumsError) {

            console.error(albumsError);

            return reply({
                error: 'Falha ao consultar coleções.'
            }, 500);

        }

        // ==================================
        // SIMULAÇÃO SEGURA
        // ==================================

        if (dryRun) {

            return reply({

                success: true,

                dry_run: true,

                message:
                    'Simulação concluída. Nenhum arquivo foi excluído.',

                expired_albums:
                    albums?.length || 0,

                albums: albums || []

            });

        }

        // ==================================
        // CONTADORES
        // ==================================

        let deletedAlbums = 0;

        let deletedFiles = 0;

        const errors: Array<{
            album_id: string;
            error: string;
        }> = [];

        // ==================================
        // PROCESSAR COLEÇÕES
        // ==================================

        for (const album of albums || []) {

            try {

                // Confirmar que a coleção
                // continua expirada.

                const {
                    data: claimed,
                    error: claimError
                } = await db
                    .from('studio_albums')
                    .update({
                        cleanup_started_at:
                            album.cleanup_started_at || now
                    })
                    .eq('id', album.id)
                    .lte('expires_at', now)
                    .select('id')
                    .maybeSingle();

                if (claimError) {
                    throw claimError;
                }

                if (!claimed) {
                    continue;
                }

                // ==========================
                // BUSCAR ARQUIVOS EM LOTES
                // ==========================

                const {
                    data: files,
                    error: filesError
                } = await db
                    .from('studio_photos')
                    .select('path')
                    .eq('album_id', album.id)
                    .order('path')
                    .limit(MAX_FILES);

                if (filesError) {
                    throw filesError;
                }

                const paths = [
                    ...new Set(
                        (files || []).map(
                            file => file.path
                        )
                    )
                ];

                // Validar se os arquivos
                // pertencem à coleção correta.

                const expectedPrefix =
                    `${album.client_id}/${album.id}/`;

                if (
                    paths.some(path =>
                        typeof path !== 'string' ||
                        !path.startsWith(expectedPrefix)
                    )
                ) {

                    throw new Error(
                        'Caminho de armazenamento inválido.'
                    );

                }

                // ==========================
                // EXCLUIR DO STORAGE
                // ==========================

                if (paths.length > 0) {

                    const {
                        error: storageError
                    } = await bucket.remove(paths);

                    if (storageError) {
                        throw storageError;
                    }

                    // ======================
                    // REMOVER REGISTROS
                    // ======================

                    const {
                        error: recordsError
                    } = await db
                        .from('studio_photos')
                        .delete()
                        .eq('album_id', album.id)
                        .in('path', paths);

                    if (recordsError) {
                        throw recordsError;
                    }

                    deletedFiles += paths.length;

                }

                // ==========================
                // VERIFICAR ARQUIVOS RESTANTES
                // ==========================

                const {
                    count,
                    error: countError
                } = await db
                    .from('studio_photos')
                    .select('path', {
                        count: 'exact',
                        head: true
                    })
                    .eq('album_id', album.id);

                if (countError) {
                    throw countError;
                }

                // Se houver mais arquivos,
                // continuar na próxima execução.

                if (count !== 0) {
                    continue;
                }

                // ==========================
                // VERIFICAR STORAGE
                // ==========================

                const {
                    data: remaining,
                    error: listError
                } = await bucket.list(
                    `${album.client_id}/${album.id}`,
                    {
                        limit: 1
                    }
                );

                if (listError) {
                    throw listError;
                }

                if (remaining?.length) {

                    throw new Error(
                        'Existem arquivos sem registro no Storage. Revisão necessária.'
                    );

                }

                // ==========================
                // EXCLUIR COLEÇÃO
                // ==========================

                const {
                    data: removed,
                    error: deleteError
                } = await db
                    .from('studio_albums')
                    .delete()
                    .eq('id', album.id)
                    .lte('expires_at', now)
                    .not(
                        'cleanup_started_at',
                        'is',
                        null
                    )
                    .select('id')
                    .maybeSingle();

                if (deleteError) {
                    throw deleteError;
                }

                if (removed) {

                    deletedAlbums++;

                }

            } catch (error) {

                console.error(
                    'Erro na coleção:',
                    album.id,
                    error
                );

                errors.push({

                    album_id: album.id,

                    error:
                        'Não foi possível concluir a exclusão.'

                });

            }

        }

        // ==================================
        // RESULTADO FINAL
        // ==================================

        return reply({

            success: errors.length === 0,

            dry_run: false,

            deleted_albums: deletedAlbums,

            deleted_files: deletedFiles,

            errors

        }, errors.length ? 500 : 200);

    } catch (error) {

        console.error(error);

        return reply({

            error:
                'Falha interna na rotina de limpeza.'

        }, 500);

    }

});
