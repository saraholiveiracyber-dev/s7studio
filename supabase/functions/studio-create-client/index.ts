
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

// ==========================================
// S7 STUDIO — CADASTRO DE CLIENTES
// ==========================================

const CLIENT_SUFFIX = '@clientes.s7studio.example.com';

const headers = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers':
        'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store'
};

// ==========================================
// SERVIDOR
// ==========================================

Deno.serve(async (req) => {

    function reply(data: unknown, status = 200) {

        return new Response(
            JSON.stringify(data),
            {
                status,
                headers
            }
        );
    }

    // Permitir requisições do navegador.

    if (req.method === 'OPTIONS') {
        return new Response(null, {
            status: 204,
            headers
        });
    }

    if (req.method !== 'POST') {
        return reply({
            error: 'Método não permitido.'
        }, 405);
    }

    try {

        // ==================================
        // CONFIGURAÇÕES DO SUPABASE
        // ==================================

        const url = Deno.env.get('SUPABASE_URL');

        const anonKey = Deno.env.get(
            'SUPABASE_ANON_KEY'
        );

        const serviceKey = Deno.env.get(
            'SUPABASE_SERVICE_ROLE_KEY'
        );

        if (!url || !anonKey || !serviceKey) {

            return reply({
                error: 'Configuração do servidor indisponível.'
            }, 500);
        }

        // ==================================
        // VALIDAR AUTENTICAÇÃO
        // ==================================

        const authorization =
            req.headers.get('Authorization');

        if (
            !authorization ||
            !authorization.startsWith('Bearer ')
        ) {

            return reply({
                error: 'Usuário não autenticado.'
            }, 401);
        }

        const token = authorization.slice(7).trim();

        const caller = createClient(url, anonKey, {
            global: {
                headers: {
                    Authorization: authorization
                }
            },
            auth: {
                persistSession: false,
                autoRefreshToken: false
            }
        });

        const {
            data: userData,
            error: authError
        } = await caller.auth.getUser(token);

        if (authError || !userData.user) {

            return reply({
                error: 'Sessão inválida ou expirada.'
            }, 401);
        }

        // ==================================
        // VERIFICAR ADMINISTRADOR
        // ==================================

        const role = await caller.rpc(
            'is_studio_admin'
        );

        if (role.error || role.data !== true) {

            return reply({
                error: 'Acesso administrativo negado.'
            }, 403);
        }

        // ==================================
        // RECEBER DADOS DO CLIENTE
        // ==================================

        let body;

        try {

            body = await req.json();

        } catch {

            return reply({
                error: 'Dados da solicitação inválidos.'
            }, 400);
        }

        if (!body || typeof body !== 'object') {

            return reply({
                error: 'Dados inválidos.'
            }, 400);
        }

        const name =
            typeof body.name === 'string'
                ? body.name.trim()
                : '';

        const username =
            typeof body.username === 'string'
                ? body.username.trim().toLowerCase()
                : '';

        const password =
            typeof body.password === 'string'
                ? body.password
                : '';

        // ==================================
        // VALIDAR DADOS
        // ==================================

        if (!name || name.length > 120) {

            return reply({
                error: 'Informe um nome válido.'
            }, 400);
        }

        if (!/^[a-z0-9._-]{3,40}$/.test(username)) {

            return reply({
                error: 'Nome de usuário inválido.'
            }, 400);
        }

        if (
            password.length < 6 ||
            password.length > 72
        ) {

            return reply({
                error: 'A senha deve ter entre 6 e 72 caracteres.'
            }, 400);
        }

        // E-mail interno utilizado pelo Supabase.
        // O cliente não precisa conhecer esse endereço.

        const email = username + CLIENT_SUFFIX;

        // ==================================
        // CLIENTE ADMINISTRATIVO DO SERVIDOR
        // ==================================

        const service = createClient(
            url,
            serviceKey,
            {
                auth: {
                    persistSession: false,
                    autoRefreshToken: false
                }
            }
        );

        // ==================================
        // VERIFICAR USUÁRIO DUPLICADO
        // ==================================

        const existing = await service
            .from('studio_clients')
            .select('id')
            .eq('email', email)
            .maybeSingle();

        if (existing.error) {

            console.error(existing.error);

            return reply({
                error: 'Não foi possível verificar o usuário.'
            }, 500);
        }

        if (existing.data) {

            return reply({
                error: 'Este nome de usuário já está cadastrado.'
            }, 409);
        }

        // ==================================
        // CRIAR CONTA NO SUPABASE AUTH
        // ==================================

        const created = await service.auth.admin.createUser({

            email,
            password,
            email_confirm: true,

            user_metadata: {
                full_name: name,
                username
            }

        });

        if (created.error) {

            return reply({
                error: created.error.message
            }, 400);
        }

        const id = created.data.user?.id;

        if (!id) {

            return reply({
                error: 'Não foi possível criar a conta.'
            }, 500);
        }

        // ==================================
        // SALVAR CLIENTE NO BANCO
        // ==================================

        const saved = await service
            .from('studio_clients')
            .insert({
                id,
                name,
                email
            });

        // Remover a conta criada caso o cadastro
        // no banco de dados apresente erro.

        if (saved.error) {

            const rollback =
                await service.auth.admin.deleteUser(id);

            if (rollback.error) {

                console.error(
                    'Falha ao reverter cadastro:',
                    rollback.error
                );
            }

            console.error(saved.error);

            return reply({
                error: 'Não foi possível salvar o cliente.'
            }, 500);
        }

        // ==================================
        // CADASTRO CONCLUÍDO
        // ==================================

        return reply({

            success: true,
            message: 'Cliente cadastrado com sucesso.',
            id,
            name,
            username

        }, 201);

    } catch (error) {

        console.error(error);

        return reply({
            error: 'Falha interna ao cadastrar cliente.'
        }, 500);
    }
});
