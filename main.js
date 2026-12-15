
import { createClient } from '@supabase/supabase-js';
import { renderStudioGallery } from './gallery.js';
import './gallery.css';

// ==========================================
// S7 STUDIO — CONFIGURAÇÃO SUPABASE
// Desenvolvido por S7 Systems
// ==========================================

const SUPABASE_URL =
    'https://miflbeqglqrgrnuqfemh.supabase.co';

const SUPABASE_KEY =
    'sb_publishable_n9Oc7ELRtisX1GdUODMChg_DnnSkv1h';

const db = createClient(SUPABASE_URL, SUPABASE_KEY);

const CLIENT_SUFFIX = '@clientes.s7studio.example.com';
const DEFAULT_PASSWORD = 's71234';
const BUCKET = 'studio-private';

const MAX_FILE_SIZE = 50 * 1024 * 1024;

const ALLOWED_TYPES = [
    'image/jpeg',
    'image/png',
    'image/webp'
];

// ==========================================
// ESTADO DO SISTEMA
// ==========================================

let current = null;
let admin = false;

let albums = [];
let clients = [];

let processing = false;
let sessionVersion = 0;
let statusTimer = null;

const $ = id => document.getElementById(id);

// ==========================================
// NOTIFICAÇÕES PROFISSIONAIS
// ==========================================

function status(message = '', type = 'info') {

    const element = $('status');

    if (!element) return;

    clearTimeout(statusTimer);

    const text = String(message || '').trim();

    const normalized = text
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase();

    // Mensagens que não precisam ser exibidas.

    const silentMessages = [
        'zip pronto',
        'arquivo zip pronto',
        'download iniciado',
        'download concluido',
        'download realizado',
        'download finalizado',
        'zip gerado',
        'zip concluido',
        'arquivo pronto para download',
        'bem-vindo ao s7 studio'
    ];

    const silent = silentMessages.some(
        item => normalized.startsWith(item)
    );

    if (!text || (silent && type !== 'error')) {

        element.textContent = '';

        delete element.dataset.type;

        return;
    }

    // Substituir mensagens técnicas por textos
    // mais claros e profissionais.

    let finalMessage = text;

    if (type === 'error') {

        finalMessage = friendlyError(text);

    } else if (
        normalized.startsWith('preparando zip') ||
        normalized.startsWith('gerando zip') ||
        normalized.startsWith('compactando')
    ) {

        const progress = text.match(/\d+(?:[.,]\d+)?%/);

        finalMessage = progress
            ? `Preparando suas fotografias... ${progress[0]}`
            : 'Preparando suas fotografias...';

    } else if (normalized === 'processando...') {

        finalMessage = 'Aguarde um instante...';

    }

    element.textContent = finalMessage;

    element.dataset.type = type;

    // Notificações temporárias.
    // Mensagens de progresso permanecem visíveis.

    if (type === 'success') {

        statusTimer = setTimeout(() => {

            element.textContent = '';

        }, 3500);

    } else if (type === 'error') {

        statusTimer = setTimeout(() => {

            element.textContent = '';

        }, 8000);

    }
}

// ==========================================
// TRATAMENTO DE ERROS
// ==========================================

function friendlyError(error) {

    const message = String(
        error?.message || error || ''
    ).trim();

    const normalized = message.toLowerCase();

    if (
        normalized.includes('invalid login credentials')
    ) {

        return 'Usuário ou senha incorretos.';

    }

    if (
        normalized.includes('permission denied') ||
        normalized.includes('row-level security')
    ) {

        return 'Você não possui permissão para realizar esta operação.';

    }

    if (
        normalized.includes('failed to fetch') ||
        normalized.includes('networkerror') ||
        normalized.includes('network request failed')
    ) {

        return 'Não foi possível estabelecer conexão. Tente novamente.';

    }

    if (
        normalized.includes('jwt expired') ||
        normalized.includes('session expired')
    ) {

        return 'Sua sessão expirou. Acesse novamente.';

    }

    if (
        normalized.includes('user already registered') ||
        normalized.includes('duplicate key')
    ) {

        return 'Já existe um cadastro com essas informações.';

    }

    if (
        normalized.includes('object not found')
    ) {

        return 'Esta fotografia não está disponível no momento.';

    }

    return message ||
        'Não foi possível concluir a operação. Tente novamente.';
}

// ==========================================
// FUNÇÕES AUXILIARES
// ==========================================

function check(result) {

    if (result.error) {

        throw result.error;

    }

    return result.data;
}

function normalizeUsername(value) {

    return String(value || '')
        .trim()
        .toLowerCase();
}

function loginEmail(value) {

    const username = normalizeUsername(value);

    return username.includes('@')
        ? username
        : username + CLIENT_SUFFIX;
}

function displayUsername(email) {

    const value = String(email || '');

    return value.endsWith(CLIENT_SUFFIX)
        ? value.slice(0, -CLIENT_SUFFIX.length)
        : value;
}

function option(select, value, label) {

    const element = document.createElement('option');

    element.value = value;
    element.textContent = label;

    select.append(element);
}

function resetSelect(select, placeholder) {

    select.replaceChildren();

    const element = document.createElement('option');

    element.value = '';
    element.textContent = placeholder;
    element.disabled = true;
    element.selected = true;

    select.append(element);
}

// ==========================================
// CONTROLE DOS FORMULÁRIOS
// ==========================================

function bind(id, handler, loadingText = 'Aguarde...') {

    const form = $(id);

    if (!form) return;

    form.addEventListener('submit', async event => {

        event.preventDefault();

        if (processing) return;

        const button = form.querySelector(
            'button[type="submit"], button'
        );

        if (!button) return;

        const originalText = button.textContent.trim();

        const formData = new FormData(form);

        processing = true;

        button.disabled = true;
        button.textContent = loadingText;

        form.setAttribute('aria-busy', 'true');

        $('logout').disabled = true;

        // Evita mensagens duplicadas enquanto
        // o próprio botão indica o processamento.

        status('');

        try {

            await handler(formData);

        } catch (error) {

            console.error(error);

            status(
                friendlyError(error),
                'error'
            );

        } finally {

            processing = false;

            button.disabled = false;
            button.textContent = originalText;

            form.removeAttribute('aria-busy');

            $('logout').disabled = false;

        }
    });
}

function requireAdmin() {

    if (!current || !admin) {

        throw new Error(
            'Acesso administrativo não autorizado.'
        );

    }
}

// ==========================================
// LIMPAR DADOS DA SESSÃO
// ==========================================

function clearSessionView() {

    current = null;
    admin = false;

    albums = [];
    clients = [];

    $('admin').hidden = true;
    $('gallery').hidden = true;
    $('logout').hidden = true;

    $('albumList').replaceChildren();

    resetSelect(
        $('clients'),
        'Selecione um cliente'
    );

    resetSelect(
        $('albums'),
        'Selecione um álbum'
    );

    $('clientForm').reset();
    $('albumForm').reset();
    $('uploadForm').reset();

    document.querySelectorAll('dialog[open]')
        .forEach(dialog => dialog.close());

    status('');
}

// ==========================================
// AUTENTICAÇÃO
// ==========================================

bind('loginForm', async form => {

    const username = normalizeUsername(
        form.get('username')
    );

    const password = String(
        form.get('password') || ''
    );

    if (!username || !password) {

        throw new Error(
            'Informe seu usuário e sua senha.'
        );

    }

    const result = await db.auth.signInWithPassword({

        email: loginEmail(username),
        password

    });

    if (result.error) {

        throw result.error;

    }

    $('loginForm').reset();

    await refresh();

    // Não exibir notificações de boas-vindas.
    // A própria galeria já apresenta a interface.

    status('');

}, 'Acessando...');

// ==========================================
// ENCERRAR SESSÃO
// ==========================================

$('logout').addEventListener('click', async () => {

    if (processing) return;

    const button = $('logout');

    processing = true;

    button.disabled = true;

    const originalText = button.textContent.trim();

    button.textContent = 'Saindo...';

    try {

        check(await db.auth.signOut());

        sessionVersion++;

        clearSessionView();

        // Limpar completamente o estado da galeria.

        window.location.reload();

    } catch (error) {

        console.error(error);

        status(
            friendlyError(error),
            'error'
        );

    } finally {

        processing = false;

        button.disabled = false;
        button.textContent = originalText;

    }
});

// ==========================================
// VERIFICAR SESSÃO E PERMISSÕES
// ==========================================

async function refresh() {

    const version = ++sessionVersion;

    clearSessionView();

    $('login').hidden = true;

    const sessionData = check(
        await db.auth.getSession()
    );

    if (version !== sessionVersion) return;

    if (!sessionData.session) {

        $('login').hidden = false;

        return;
    }

    const userData = check(
        await db.auth.getUser()
    );

    if (version !== sessionVersion) return;

    current = userData.user;

    if (!current) {

        $('login').hidden = false;

        return;
    }

    $('logout').hidden = false;

    const isAdmin = check(
        await db.rpc('is_studio_admin')
    );

    if (version !== sessionVersion) return;

    admin = isAdmin === true;

    $('admin').hidden = !admin;
    $('gallery').hidden = false;

    $('galleryTitle').textContent = admin
        ? 'Álbuns cadastrados'
        : 'Meus álbuns';

    await load();

    if (version !== sessionVersion) return;

    status('');
}

// ==========================================
// CARREGAR CLIENTES E ÁLBUNS
// ==========================================

async function load() {

    if (!current) return;

    const version = sessionVersion;

    let query = db
        .from('studio_albums')
        .select('*')
        .order('created_at', {
            ascending: false
        });

    // Filtro adicional para clientes.
    // A autorização real continua no RLS.

    if (!admin) {

        query = query.eq(
            'client_id',
            current.id
        );

    }

    const loadedAlbums = check(
        await query
    ) || [];

    if (version !== sessionVersion) return;

    albums = loadedAlbums;

    if (admin) {

        const loadedClients = check(

            await db
                .from('studio_clients')
                .select('*')
                .order('name')

        ) || [];

        if (version !== sessionVersion) return;

        clients = loadedClients;

        loadAdminSelects();

    } else {

        clients = [];

    }

    await renderGallery();
}

// ==========================================
// LISTAS ADMINISTRATIVAS
// ==========================================

function loadAdminSelects() {

    const selectedClient = $('clients').value;
    const selectedAlbum = $('albums').value;

    resetSelect(
        $('clients'),
        'Selecione um cliente'
    );

    resetSelect(
        $('albums'),
        'Selecione um álbum'
    );

    for (const client of clients) {

        option(

            $('clients'),

            client.id,

            `${client.name} — ${displayUsername(client.email)}`

        );
    }

    for (const album of albums) {

        const client = clients.find(
            item => item.id === album.client_id
        );

        option(

            $('albums'),

            album.id,

            `${album.title} — ${client?.name || 'Cliente'}`

        );
    }

    if (
        clients.some(
            client => client.id === selectedClient
        )
    ) {

        $('clients').value = selectedClient;

    }

    if (
        albums.some(
            album => album.id === selectedAlbum
        )
    ) {

        $('albums').value = selectedAlbum;

    }
}

// ==========================================
// ATUALIZAR PAINEL APÓS ALTERAÇÕES
// ==========================================

async function reloadAfterChange(successMessage) {

    try {

        await load();

        status(successMessage, 'success');

    } catch (error) {

        console.error(error);

        status(
            `${successMessage} Atualize a página para visualizar as alterações.`,
            'success'
        );

    }
}

// ==========================================
// CADASTRAR NOVO CLIENTE
// ==========================================

bind('clientForm', async form => {

    requireAdmin();

    const name = String(
        form.get('name') || ''
    ).trim();

    const username = normalizeUsername(
        form.get('username')
    );

    const password = String(
        form.get('password') || DEFAULT_PASSWORD
    );

    if (!name || name.length > 120) {

        throw new Error(
            'Informe um nome válido.'
        );

    }

    if (!/^[a-z0-9._-]{3,40}$/.test(username)) {

        throw new Error(
            'Utilize um nome de usuário entre 3 e 40 caracteres.'
        );

    }

    if (
        password.length < 6 ||
        password.length > 72
    ) {

        throw new Error(
            'A senha deve ter entre 6 e 72 caracteres.'
        );

    }

    const exists = clients.some(

        client =>
            displayUsername(client.email)
                .toLowerCase() === username

    );

    if (exists) {

        throw new Error(
            'Este nome de usuário já está cadastrado.'
        );

    }

    const result = await db.functions.invoke(

        'studio-create-client',

        {
            body: {
                name,
                username,
                password
            }
        }
    );

    if (result.error) {

        let message = result.error.message;

        try {

            const body =
                await result.error.context.json();

            message =
                body.error ||
                body.message ||
                message;

        } catch {

            // Mantém a mensagem original.

        }

        throw new Error(message);
    }

    if (result.data?.error) {

        throw new Error(
            result.data.error
        );

    }

    $('clientForm').reset();

    $('clientForm').elements.password.value =
        DEFAULT_PASSWORD;

    await reloadAfterChange(
        'Cliente cadastrado com sucesso.'
    );

    if (
        result.data?.id &&
        clients.some(client => client.id === result.data.id)
    ) {

        $('clients').value = result.data.id;

    }

}, 'Cadastrando...');

// ==========================================
// CRIAR ÁLBUM
// ==========================================

bind('albumForm', async form => {

    requireAdmin();

    const clientId = form.get('client');

    const title = String(
        form.get('title') || ''
    ).trim();

    if (!clientId) {

        throw new Error(
            'Selecione um cliente.'
        );

    }

    if (!title || title.length > 150) {

        throw new Error(
            'Informe um nome válido para o álbum.'
        );

    }

    const album = check(

        await db
            .from('studio_albums')
            .insert({
                client_id: clientId,
                title
            })
            .select()
            .single()

    );

    $('albumForm').reset();

    await reloadAfterChange(
        'Álbum criado com sucesso.'
    );

    if (
        album?.id &&
        albums.some(item => item.id === album.id)
    ) {

        $('albums').value = album.id;

    }

}, 'Criando álbum...');

// ==========================================
// ENVIAR FOTOGRAFIAS
// ==========================================

bind('uploadForm', async form => {

    requireAdmin();

    const album = albums.find(

        item => item.id === form.get('album')

    );

    if (!album) {

        throw new Error(
            'Selecione um álbum válido.'
        );

    }

    const files = form
        .getAll('photos')
        .filter(file =>

            file instanceof File &&
            file.size > 0

        );

    if (!files.length) {

        throw new Error(
            'Selecione pelo menos uma fotografia.'
        );

    }

    // Validar os arquivos antes do envio.

    for (const file of files) {

        if (!ALLOWED_TYPES.includes(file.type)) {

            throw new Error(
                `Formato não permitido: ${file.name}`
            );

        }

        if (file.size > MAX_FILE_SIZE) {

            throw new Error(
                `${file.name} ultrapassa o limite de 50 MB.`
            );

        }
    }

    let uploaded = 0;

    const uploadButton = $('uploadForm')
        .querySelector('button[type="submit"]');

    try {

        for (const file of files) {

            const percentage = Math.round(
                uploaded / files.length * 100
            );

            uploadButton.textContent =
                `Enviando... ${percentage}%`;

            status(
                `Enviando fotografias · ${uploaded + 1} de ${files.length}`
            );

            const path = [

                album.client_id,
                album.id,
                crypto.randomUUID()

            ].join('/');

            // Enviar ao Storage privado.

            check(

                await db.storage
                    .from(BUCKET)
                    .upload(path, file, {

                        contentType: file.type,
                        upsert: false

                    })

            );

            // Registrar fotografia no banco.

            const result = await db
                .from('studio_photos')
                .insert({

                    album_id: album.id,
                    path,
                    filename: file.name

                });

            // Remover arquivo caso o registro falhe.

            if (result.error) {

                const cleanup = await db.storage
                    .from(BUCKET)
                    .remove([path]);

                if (cleanup.error) {

                    console.error(

                        'Falha ao remover arquivo:',

                        cleanup.error

                    );
                }

                throw result.error;

            }

            uploaded++;

            const progress = Math.round(
                uploaded / files.length * 100
            );

            uploadButton.textContent =
                `Enviando... ${progress}%`;

        }

    } catch (error) {

        console.error(error);

        const photoInput =
            $('uploadForm').elements.photos;

        photoInput.value = '';

        // Atualiza a área de seleção personalizada.

        photoInput.dispatchEvent(
            new Event('change', {
                bubbles: true
            })
        );

        try {

            await load();

        } catch (loadError) {

            console.error(loadError);

        }

        throw new Error(

            `${uploaded} de ${files.length} fotografias enviadas. ${friendlyError(error)} Selecione apenas os arquivos restantes.`

        );

    }

    $('uploadForm').reset();

    uploadButton.textContent = 'Atualizando galeria...';

    const successMessage = uploaded === 1

        ? 'Fotografia disponibilizada com sucesso.'

        : `${uploaded} fotografias disponibilizadas com sucesso.`;

    await reloadAfterChange(successMessage);

    if (albums.some(item => item.id === album.id)) {

        $('albums').value = album.id;

    }

}, 'Preparando envio...');

// ==========================================
// S7 STUDIO — GALERIA 2.0
// ==========================================

async function renderGallery() {

    if (!current) return;

    const version = sessionVersion;

    const list = $('albumList');

    await renderStudioGallery({

        db,

        albums,

        clients,

        admin,

        list,

        status: (message, type) => {

            // Impede notificações de uma sessão
            // que já foi encerrada.

            if (
                version !== sessionVersion ||
                !current
            ) return;

            status(message, type);

        }

    });

    if (version !== sessionVersion) {

        list.replaceChildren();

    }
}

// ==========================================
// MONITORAR ENCERRAMENTO DA SESSÃO
// ==========================================

db.auth.onAuthStateChange((event) => {

    if (event === 'SIGNED_OUT') {

        sessionVersion++;

        clearSessionView();

        $('login').hidden = false;

    }

});

// ==========================================
// INICIALIZAR S7 STUDIO
// ==========================================

refresh().catch(error => {

    console.error(error);

    $('admin').hidden = true;
    $('gallery').hidden = true;

    $('login').hidden = !!current;
    $('logout').hidden = !current;

    status(

        friendlyError(error),

        'error'

    );

});
