
import { createClient } from '@supabase/supabase-js';

import {
    renderStudioGallery,
    closeGalleryPreviews
} from './gallery.js';

import './gallery.css';
import './media.css';
import './studio-intro.css';

// ==================================================
// S7 STUDIO — PRIVATE MEDIA EXPERIENCE 4.4
// Audiovisual por Sarah Oliveira
// Desenvolvido por @s7systems
// ==================================================

// 01. CONFIGURAÇÕES

const CONFIG = Object.freeze({
    url: 'https://miflbeqglqrgrnuqfemh.supabase.co',
    key: 'sb_publishable_n9Oc7ELRtisX1GdUODMChg_DnnSkv1h',
    bucket: 'studio-private',
    clientSuffix: '@clientes.s7studio.example.com',
    loginPage: './login.html',
    maxFileSize: 50 * 1024 * 1024,
    albumDuration: 15,
    refreshInterval: 60000,
    pageSize: 500
});

const db = createClient(CONFIG.url, CONFIG.key);

const TYPES = Object.freeze({
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    webp: 'image/webp',
    mp4: 'video/mp4',
    mov: 'video/quicktime',
    webm: 'video/webm'
});

const UUID_REGEX =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const DAY_MS = 86400000;

const state = {
    user: null,
    admin: false,
    clients: [],
    albums: [],
    processing: false,
    loading: false,
    sessionVersion: 0,
    managementVersion: 0,
    expirationTimer: null,
    statusTimer: null,
    introChecked: false,
    redirecting: false
};

const $ = id => document.getElementById(id);

// ==================================================
// 02. FUNÇÕES AUXILIARES
// ==================================================

function check(result) {
    if (result.error) {
        throw result.error;
    }

    return result.data;
}

function element(tag, className = '', text = '') {
    const node = document.createElement(tag);

    if (className) {
        node.className = className;
    }

    if (text !== '') {
        node.textContent = text;
    }

    return node;
}

function validId(value) {
    return UUID_REGEX.test(String(value || ''));
}

function isVideo(media) {
    return /\.(mp4|mov|webm)$/i.test(
        media?.filename || ''
    );
}

function normalizeUsername(value) {
    return String(value || '')
        .trim()
        .toLowerCase();
}

function displayUsername(email) {
    return String(email || '')
        .replace(CONFIG.clientSuffix, '');
}

function normalizeCollectionName(value) {
    return String(value || 'colecao')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 100)
        .replace(/-+$/g, '') || 'colecao';
}

function generateMediaFilename(title, sequence, extension) {
    const prefix = normalizeCollectionName(title);

    return `${prefix}_${String(sequence).padStart(3, '0')}.${extension}`;
}

function formatBytes(bytes) {
    if (!bytes) return '0 B';

    const units = ['B', 'KB', 'MB', 'GB'];

    const index = Math.min(
        Math.floor(Math.log(bytes) / Math.log(1024)),
        units.length - 1
    );

    const value = bytes / Math.pow(1024, index);

    return `${value.toLocaleString('pt-BR', {
        maximumFractionDigits: 1
    })} ${units[index]}`;
}

function formatExpirationDate(value) {
    if (!value) return '';

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
        return '';
    }

    return new Intl.DateTimeFormat('pt-BR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'America/Sao_Paulo'
    }).format(date);
}

function friendlyError(error) {
    const message = String(
        error?.message || error || 'Erro inesperado.'
    );

    if (/failed to fetch|networkerror/i.test(message)) {
        return 'Falha de conexão. Verifique sua internet.';
    }

    if (/permission denied|row-level security/i.test(message)) {
        return 'Você não possui autorização para esta operação.';
    }

    if (/already registered|duplicate key/i.test(message)) {
        return 'Este registro já existe.';
    }

    if (/jwt expired|session expired/i.test(message)) {
        return 'Sua sessão expirou. Entre novamente.';
    }

    return message;
}

// ==================================================
// 03. NOTIFICAÇÕES
// ==================================================

function status(message = '', type = 'info') {
    const toast = $('status');

    if (!toast) return;

    clearTimeout(state.statusTimer);

    toast.textContent = message;
    toast.dataset.type = type;
    toast.className = `status-toast ${type}`;
    toast.hidden = !message;

    if (!message) return;

    toast.setAttribute(
        'role',
        type === 'error' ? 'alert' : 'status'
    );

    if (type !== 'loading') {
        state.statusTimer = setTimeout(() => {
            toast.hidden = true;
        }, type === 'error' ? 8000 : 4500);
    }
}

function sessionError(error) {
    console.error(error);

    $('sessionLoading').hidden = false;
    $('sessionLoading').setAttribute('aria-busy', 'false');
    $('sessionLoadingText').textContent = friendlyError(error);
    $('sessionSpinner').hidden = true;
    $('retrySession').hidden = false;

    $('admin').hidden = true;
    $('gallery').hidden = true;

    status(friendlyError(error), 'error');
}

// ==================================================
// 04. CONTROLE DE ACESSO
// ==================================================

function sessionActive(version) {
    return Boolean(state.user) &&
        version === state.sessionVersion &&
        !state.redirecting;
}

function requireAdmin() {
    if (!state.user || !state.admin || state.redirecting) {
        throw new Error('Acesso administrativo necessário.');
    }
}

function requireSession(version) {
    if (!sessionActive(version)) {
        throw new Error('A sessão foi encerrada.');
    }
}

function clearSessionView() {
    state.sessionVersion++;
    state.managementVersion++;

    state.user = null;
    state.admin = false;
    state.clients = [];
    state.albums = [];

    clearInterval(state.expirationTimer);

    const list = $('albumList');

    if (list) {
        list.s7RenderToken = Symbol('closed');
        closeGalleryPreviews(list);
        list.replaceChildren();
    }

    document.querySelectorAll('dialog[open]')
        .forEach(dialog => dialog.close());

    $('admin').hidden = true;
    $('gallery').hidden = true;
    $('logout').hidden = true;

    $('clientForm').reset();
    $('albumForm').reset();
    $('uploadForm').reset();

    $('studioManagement')?.remove();
    $('studioDeleteDialog')?.remove();

    status('');
}

function redirectToLogin() {
    if (state.redirecting) return;

    state.redirecting = true;

    clearSessionView();

    window.location.replace(CONFIG.loginPage);
}

// ==================================================
// 05. DISPONIBILIDADE DAS COLEÇÕES
// ==================================================

function expirationTimestamp(album) {
    if (!album?.expires_at) return null;

    const timestamp = new Date(album.expires_at).getTime();

    return Number.isFinite(timestamp)
        ? timestamp
        : null;
}

function isExpired(album) {
    const timestamp = expirationTimestamp(album);

    if (album?.expires_at && timestamp === null) {
        return true;
    }

    return timestamp !== null &&
        timestamp <= Date.now();
}

function isCleaning(album) {
    return Boolean(album?.cleanup_started_at);
}

function canClientAccess(album) {
    return album.client_id === state.user?.id &&
        !isExpired(album) &&
        !isCleaning(album);
}

function canUpload(album) {
    return Boolean(album) &&
        !isExpired(album) &&
        !isCleaning(album);
}

function getAlbumState(album) {
    if (isCleaning(album)) {
        return {
            key: 'cleaning',
            label: 'Em exclusão',
            days: 0,
            percent: 0
        };
    }

    if (isExpired(album)) {
        return {
            key: 'expired',
            label: 'Coleção vencida',
            days: 0,
            percent: 0
        };
    }

    const timestamp = expirationTimestamp(album);

    if (timestamp === null) {
        return {
            key: 'unpublished',
            label: album.published_at
                ? 'Sem vencimento definido'
                : 'Prazo ainda não iniciado',
            days: null,
            percent: 0
        };
    }

    const remaining = timestamp - Date.now();

    const days = Math.max(
        0,
        Math.ceil(remaining / DAY_MS)
    );

    const percent = Math.max(
        0,
        Math.min(
            100,
            remaining / (CONFIG.albumDuration * DAY_MS) * 100
        )
    );

    return {
        key: days <= 3 ? 'warning' : 'available',
        label: days === 1
            ? '1 dia restante'
            : `${days} dias restantes`,
        days,
        percent
    };
}

// ==================================================
// 06. CONSULTAS PAGINADAS
// ==================================================

async function fetchAll(queryFactory) {
    const records = [];

    for (
        let offset = 0;
        ;
        offset += CONFIG.pageSize
    ) {
        const page = check(
            await queryFactory().range(
                offset,
                offset + CONFIG.pageSize - 1
            )
        ) || [];

        records.push(...page);

        if (page.length < CONFIG.pageSize) {
            break;
        }
    }

    return records;
}

async function invokeFunction(name, body) {
    const result = await db.functions.invoke(name, {
        body
    });

    if (result.error) {
        let message = result.error.message;

        try {
            const payload =
                await result.error.context.json();

            message =
                payload.error ||
                payload.message ||
                message;
        } catch {
            // Preserva a mensagem original.
        }

        throw new Error(message);
    }

    if (result.data?.error) {
        throw new Error(result.data.error);
    }

    return result.data;
}

async function getAlbum(id) {
    if (!validId(id)) {
        throw new Error('Coleção inválida.');
    }

    return check(
        await db
            .from('studio_albums')
            .select('*')
            .eq('id', id)
            .single()
    );
}

// ==================================================
// 07. CAMPOS DE SELEÇÃO
// ==================================================

function resetSelect(select, placeholder) {
    select.replaceChildren();

    const option = new Option(placeholder, '');

    option.disabled = true;
    option.selected = true;

    select.append(option);
}

function loadAdminSelects() {
    if (!state.admin) return;

    const clientSelect = $('clients');
    const albumSelect = $('albums');

    const previousClient = clientSelect.value;
    const previousAlbum = albumSelect.value;

    resetSelect(clientSelect, 'Selecione um cliente');

    for (const client of state.clients) {
        const option = new Option(
            client.name,
            client.id
        );

        clientSelect.append(option);
    }

    resetSelect(albumSelect, 'Selecione uma coleção');

    for (const album of state.albums.filter(canUpload)) {
        const client = state.clients.find(
            item => item.id === album.client_id
        );

        const option = new Option(
            `${album.title} — ${client?.name || 'Cliente'}`,
            album.id
        );

        option.dataset.title = album.title;

        albumSelect.append(option);
    }

    if (state.clients.some(c => c.id === previousClient)) {
        clientSelect.value = previousClient;
    }

    if (state.albums.some(
        a => a.id === previousAlbum && canUpload(a)
    )) {
        albumSelect.value = previousAlbum;
    }

    updateMediaSelection();
}

// ==================================================
// 08. ABERTURA PERSONALIZADA
// ==================================================

async function showClientIntro() {
    if (
        state.admin ||
        state.introChecked ||
        !state.user
    ) return;

    state.introChecked = true;

    const version = state.sessionVersion;

    const album = state.albums.find(
        item =>
            canClientAccess(item) &&
            item.intro_enabled === true
    );

    if (!album) return;

    const key =
        `s7-intro:${state.user.id}:${album.id}`;

    try {
        if (sessionStorage.getItem(key)) {
            return;
        }
    } catch {
        // A galeria funciona sem sessionStorage.
    }

    try {
        const introModule =
            await import('./studio-intro.js');

        requireSession(version);

        // Compatibilidade com diferentes nomes de exportação.
        const playIntro =
            introModule.playStudioIntro ||
            introModule.showStudioIntro ||
            introModule.playAlbumIntro;

        if (typeof playIntro !== 'function') {
            console.warn(
                'O módulo de abertura não possui uma função de reprodução compatível.'
            );

            return;
        }

        await playIntro({
            db,
            album,
            client: state.clients.find(
                client => client.id === state.user.id
            ),
            status
        });

        requireSession(version);

        try {
            sessionStorage.setItem(key, '1');
        } catch {
            // Não impede o acesso à galeria.
        }

    } catch (error) {
        console.warn(
            'A abertura personalizada não pôde ser exibida:',
            error
        );
    }
}

// ==================================================
// 09. CARREGAR GALERIA
// ==================================================

async function load({
    initial = false
} = {}) {
    if (!state.user || state.loading) return;

    const version = state.sessionVersion;

    state.loading = true;

    try {
        let albums = await fetchAll(() => {
            let query = db
                .from('studio_albums')
                .select('*');

            if (!state.admin) {
                query = query.eq(
                    'client_id',
                    state.user.id
                );
            }

            return query
                .order('created_at', {
                    ascending: false
                })
                .order('id');
        });

        requireSession(version);

        const clients = await fetchAll(() => {
            let query = db
                .from('studio_clients')
                .select('id,name,email');

            if (!state.admin) {
                query = query.eq(
                    'id',
                    state.user.id
                );
            }

            return query
                .order('name')
                .order('id');
        });

        requireSession(version);

        if (!state.admin) {
            albums = albums.filter(canClientAccess);
        }

        state.albums = albums;
        state.clients = clients;

        if (state.admin) {
            loadAdminSelects();

            createManagementPanel();

            await refreshManagementPanel();
        }

        requireSession(version);

        $('galleryTitle').textContent =
            state.admin
                ? 'Coleções dos clientes'
                : 'Minhas coleções';

        if (initial && !state.admin) {
            await showClientIntro();
        }

        requireSession(version);

        $('sessionLoading').hidden = true;
        $('sessionLoading').setAttribute('aria-busy', 'false');

        $('admin').hidden = !state.admin;
        $('gallery').hidden = false;
        $('logout').hidden = false;

        await renderStudioGallery({
            db,
            albums: state.albums,
            clients: state.clients,
            admin: state.admin,
            list: $('albumList'),
            status: (message, type) => {
                if (sessionActive(version)) {
                    status(message, type);
                }
            },
            getAlbumState,
            formatExpirationDate,
            onPublishAlbum: state.admin
                ? publishAlbum
                : undefined,
            onDeleteAlbum: state.admin
                ? deleteAlbum
                : undefined,
            onDeleteMedia: state.admin
                ? deleteMedia
                : undefined
        });

    } finally {
        state.loading = false;
    }
}

async function reloadAfterChange(message) {
    try {
        await load();

        status(message, 'success');

    } catch (error) {
        console.error(error);

        status(
            `${message} Atualize a página para visualizar os dados.`,
            'error'
        );
    }
}

// ==================================================
// 10. PUBLICAÇÃO DA COLEÇÃO
// ==================================================

async function publishAlbum(albumId) {
    if (state.processing || state.loading) {
        return false;
    }

    requireAdmin();

    state.processing = true;

    const version = state.sessionVersion;

    try {
        const album = await getAlbum(albumId);

        requireSession(version);

        if (
            album.published_at ||
            album.expires_at ||
            isCleaning(album)
        ) {
            throw new Error(
                'Esta coleção não pode ser publicada.'
            );
        }

        const result = await db
            .from('studio_photos')
            .select('path', {
                count: 'exact',
                head: true
            })
            .eq('album_id', albumId);

        if (result.error) {
            throw result.error;
        }

        if (!result.count) {
            throw new Error(
                'Adicione arquivos antes de publicar.'
            );
        }

        const confirmed = window.confirm(
            `Publicar a coleção "${album.title}"?\n\n` +
            'O prazo de 15 dias será iniciado.'
        );

        if (!confirmed) return false;

        requireSession(version);

        check(
            await db.rpc('studio_publish_album', {
                p_album_id: albumId
            })
        );

        await reloadAfterChange(
            'Coleção publicada com sucesso.'
        );

        return true;

    } catch (error) {
        status(friendlyError(error), 'error');

        return false;

    } finally {
        state.processing = false;
    }
}

// ==================================================
// 11. GERENCIAMENTO ADMINISTRATIVO
// ==================================================

function createManagementPanel() {
    if (!state.admin || $('studioManagement')) {
        return;
    }

    const panel = element(
        'section',
        'panel management-panel'
    );

    panel.id = 'studioManagement';

    const heading = element(
        'div',
        'management-heading'
    );

    heading.append(
        element('h2', '', 'Gerenciar registros'),
        element(
            'p',
            'muted',
            'Selecione clientes, coleções ou arquivos para verificar uma exclusão.'
        )
    );

    const form = element(
        'form',
        'management-form'
    );

    form.id = 'studioManagementForm';
    form.method = 'post';

    const typeField = element('label', 'field');

    typeField.append(
        element('span', '', 'Tipo de registro')
    );

    const typeSelect = element('select');

    typeSelect.id = 'studioDeleteType';

    for (const [value, label] of [
        ['client', 'Cliente'],
        ['album', 'Coleção'],
        ['photo', 'Fotografia'],
        ['video', 'Vídeo']
    ]) {
        typeSelect.append(new Option(label, value));
    }

    typeField.append(typeSelect);

    const albumField = element('label', 'field');

    albumField.id = 'studioDeleteAlbumField';
    albumField.hidden = true;

    albumField.append(
        element('span', '', 'Coleção')
    );

    const albumSelect = element('select');

    albumSelect.id = 'studioDeleteAlbum';

    albumField.append(albumSelect);

    const targetField = element('label', 'field');

    targetField.append(
        element('span', '', 'Registro')
    );

    const target = element('select');

    target.id = 'studioDeleteTarget';
    target.required = true;

    targetField.append(target);

    const submit = element(
        'button',
        'danger-button',
        'Simular exclusão'
    );

    submit.type = 'submit';

    form.append(
        typeField,
        albumField,
        targetField,
        submit
    );

    panel.append(
        heading,
        form,
        element(
            'p',
            'management-note',
            'Para selecionar várias fotografias ou vídeos, utilize os controles da própria coleção.'
        )
    );

    $('admin').append(panel);

    typeSelect.addEventListener('change', () => {
        refreshManagementTargets().catch(error => {
            status(friendlyError(error), 'error');
        });
    });

    albumSelect.addEventListener('change', () => {
        refreshManagementTargets().catch(error => {
            status(friendlyError(error), 'error');
        });
    });

    form.addEventListener('submit', async event => {
        event.preventDefault();

        if (!target.value) {
            status('Selecione um registro.', 'error');
            return;
        }

        submit.disabled = true;

        try {
            await runDeletion(
                typeSelect.value,
                target.value
            );
        } finally {
            submit.disabled = false;
        }
    });
}

async function refreshManagementPanel() {
    const select = $('studioDeleteAlbum');

    if (!select) return;

    const previous = select.value;

    resetSelect(select, 'Selecione uma coleção');

    for (const album of state.albums) {
        if (isCleaning(album)) continue;

        select.append(
            new Option(album.title, album.id)
        );
    }

    if (state.albums.some(a => a.id === previous)) {
        select.value = previous;
    }

    await refreshManagementTargets();
}

async function refreshManagementTargets() {
    if (!state.admin) return;

    const version = ++state.managementVersion;

    const type = $('studioDeleteType')?.value;
    const target = $('studioDeleteTarget');
    const albumSelect = $('studioDeleteAlbum');
    const albumField = $('studioDeleteAlbumField');

    if (!target || !albumField || !albumSelect) {
        return;
    }

    const mediaType =
        type === 'photo' || type === 'video';

    albumField.hidden = !mediaType;

    resetSelect(target, 'Selecione um registro');

    target.disabled = false;

    if (type === 'client') {
        for (const client of state.clients) {
            if (client.id === state.user.id) continue;

            target.append(
                new Option(
                    `${client.name} — ${displayUsername(client.email)}`,
                    client.id
                )
            );
        }

        return;
    }

    if (type === 'album') {
        for (const album of state.albums) {
            if (isCleaning(album)) continue;

            target.append(
                new Option(album.title, album.id)
            );
        }

        return;
    }

    if (!validId(albumSelect.value)) {
        return;
    }

    target.disabled = true;

    try {
        const media = await fetchAll(() =>
            db
                .from('studio_photos')
                .select('id,filename,path')
                .eq('album_id', albumSelect.value)
                .order('path')
        );

        if (version !== state.managementVersion) {
            return;
        }

        for (const item of media) {
            const matches =
                type === 'video'
                    ? isVideo(item)
                    : !isVideo(item);

            if (matches && validId(item.id)) {
                target.append(
                    new Option(
                        item.filename,
                        item.id
                    )
                );
            }
        }

    } finally {
        if (version === state.managementVersion) {
            target.disabled = false;
        }
    }
}

// ==================================================
// 12. CONFIRMAÇÃO DE EXCLUSÃO
// ==================================================

function confirmDeletion(message, names = []) {
    return new Promise(resolve => {
        $('studioDeleteDialog')?.remove();

        const dialog = element(
            'dialog',
            'studio-delete-dialog'
        );

        dialog.id = 'studioDeleteDialog';

        const title = element(
            'h2',
            '',
            'Verificar exclusão'
        );

        const description = element(
            'p',
            '',
            message
        );

        const warning = element(
            'div',
            'delete-warning',
            'Modo de simulação. Nenhum registro ou arquivo será apagado.'
        );

        const actions = element(
            'div',
            'dialog-actions'
        );

        const cancel = element(
            'button',
            'secondary-button',
            'Cancelar'
        );

        cancel.type = 'button';

        const confirm = element(
            'button',
            'danger-button',
            'Concluir simulação'
        );

        confirm.type = 'button';

        let accepted = false;

        cancel.addEventListener('click', () => {
            dialog.close();
        });

        confirm.addEventListener('click', () => {
            accepted = true;
            dialog.close();
        });

        actions.append(cancel, confirm);

        dialog.append(title, description);

        if (names.length) {
            const list = element(
                'div',
                'delete-file-list'
            );

            for (const name of names.slice(0, 30)) {
                list.append(
                    element('p', '', name)
                );
            }

            if (names.length > 30) {
                list.append(
                    element(
                        'p',
                        '',
                        `Mais ${names.length - 30} arquivos`
                    )
                );
            }

            dialog.append(list);
        }

        dialog.append(warning, actions);

        dialog.addEventListener('close', () => {
            dialog.remove();
            resolve(accepted);
        }, { once: true });

        document.body.append(dialog);

        dialog.showModal();
    });
}

// ==================================================
// 13. SIMULAÇÃO DE EXCLUSÃO INDIVIDUAL
// ==================================================

async function simulateDeletion(type, id) {
    requireAdmin();

    if (
        !validId(id) ||
        !['client', 'album', 'photo', 'video'].includes(type)
    ) {
        throw new Error('Registro inválido.');
    }

    const result = await invokeFunction(
        'studio-delete',
        {
            type,
            id,
            dry_run: true
        }
    );

    if (
        result?.success !== true ||
        result.dry_run !== true ||
        !result.result
    ) {
        throw new Error(
            'Não foi possível validar a simulação.'
        );
    }

    return result.result;
}

async function runDeletion(type, id) {
    if (state.processing || state.loading) {
        return {
            success: false,
            error: 'Aguarde a operação atual.'
        };
    }

    state.processing = true;

    try {
        requireAdmin();

        const result = await simulateDeletion(type, id);

        const name =
            result.name ||
            result.title ||
            result.filename ||
            'Registro selecionado';

        const confirmed = await confirmDeletion(
            `Registro: ${name}`
        );

        if (!confirmed) {
            return {
                success: false,
                cancelled: true
            };
        }

        status(
            'Simulação concluída. Nenhum arquivo foi excluído.',
            'success'
        );

        return {
            success: true,
            dry_run: true
        };

    } catch (error) {
        status(friendlyError(error), 'error');

        return {
            success: false,
            error: friendlyError(error)
        };

    } finally {
        state.processing = false;
    }
}

function deleteAlbum(albumId) {
    return runDeletion('album', albumId);
}

// ==================================================
// 14. SIMULAÇÃO DE EXCLUSÃO MÚLTIPLA
// ==================================================

async function deleteMedia({
    albumId,
    mediaIds
} = {}) {
    if (state.processing || state.loading) {
        return {
            success: false,
            error: 'Aguarde a operação atual.'
        };
    }

    state.processing = true;

    const version = state.sessionVersion;

    try {
        requireAdmin();

        if (!validId(albumId)) {
            throw new Error('Coleção inválida.');
        }

        if (!Array.isArray(mediaIds)) {
            throw new Error('Seleção inválida.');
        }

        const ids = [...new Set(mediaIds)];

        if (
            !ids.length ||
            ids.some(id => !validId(id))
        ) {
            throw new Error('Arquivos inválidos.');
        }

        const album = await getAlbum(albumId);

        if (isCleaning(album)) {
            throw new Error(
                'Esta coleção está em processo de exclusão.'
            );
        }

        const media = [];

        for (
            let offset = 0;
            offset < ids.length;
            offset += 100
        ) {
            requireSession(version);

            const batch = ids.slice(
                offset,
                offset + 100
            );

            const records = check(
                await db
                    .from('studio_photos')
                    .select('id,album_id,path,filename')
                    .eq('album_id', albumId)
                    .in('id', batch)
            ) || [];

            media.push(...records);
        }

        if (media.length !== ids.length) {
            throw new Error(
                'Um ou mais arquivos não pertencem à coleção.'
            );
        }

        const prefix =
            `${album.client_id}/${album.id}/`;

        for (const item of media) {
            if (
                !item.path?.startsWith(prefix) ||
                item.path.includes('..') ||
                item.path.includes('\\')
            ) {
                throw new Error(
                    'Caminho de arquivo inválido.'
                );
            }
        }

        for (const [index, item] of media.entries()) {
            requireSession(version);

            status(
                `Verificando ${index + 1} de ${media.length} arquivos...`,
                'loading'
            );

            const result = await simulateDeletion(
                isVideo(item) ? 'video' : 'photo',
                item.id
            );

            if (result.id !== item.id) {
                throw new Error(
                    'A identificação do arquivo não corresponde.'
                );
            }
        }

        const videos = media.filter(isVideo).length;
        const photos = media.length - videos;

        const confirmed = await confirmDeletion(
            `${photos} fotografia(s) e ${videos} vídeo(s) da coleção "${album.title}".`,
            media.map(item => item.filename)
        );

        requireSession(version);

        if (!confirmed) {
            status('');

            return {
                success: false,
                cancelled: true
            };
        }

        status(
            'Simulação concluída. Nenhum arquivo foi excluído.',
            'success'
        );

        return {
            success: true,
            dry_run: true,
            validated_files: media.length,
            deleted_files: 0
        };

    } catch (error) {
        status(friendlyError(error), 'error');

        return {
            success: false,
            error: friendlyError(error)
        };

    } finally {
        state.processing = false;
    }
}

// ==================================================
// 15. PROTEÇÃO DOS FORMULÁRIOS
// ==================================================

function bindForm(id, handler, loadingLabel) {
    const form = $(id);

    form.addEventListener('submit', async event => {
        event.preventDefault();

        if (
            state.processing ||
            state.loading ||
            !state.admin
        ) return;

        if (!form.reportValidity()) return;

        const data = new FormData(form);

        const button = form.querySelector(
            'button[type="submit"]'
        );

        const originalText = button.textContent;

        const controls = [...form.elements].filter(
            control => !control.disabled
        );

        state.processing = true;

        controls.forEach(control => {
            control.disabled = true;
        });

        $('logout').disabled = true;

        button.textContent = loadingLabel;

        try {
            requireAdmin();

            await handler(data, button);

        } catch (error) {
            console.error(error);

            status(friendlyError(error), 'error');

        } finally {
            state.processing = false;

            controls.forEach(control => {
                control.disabled = false;
            });

            button.textContent = originalText;

            $('logout').disabled = false;

            updateMediaSelection();
        }
    });
}

// ==================================================
// 16. CADASTRAR CLIENTE
// ==================================================

bindForm(
    'clientForm',
    async form => {
        const name = String(
            form.get('name') || ''
        ).trim();

        const username = normalizeUsername(
            form.get('username')
        );

        const password = String(
            form.get('password') || ''
        );

        if (!name || name.length > 120) {
            throw new Error('Informe um nome válido.');
        }

        if (!/^[a-z0-9._-]{3,40}$/.test(username)) {
            throw new Error(
                'O usuário deve possuir de 3 a 40 caracteres válidos.'
            );
        }

        if (
            password.length < 6 ||
            new TextEncoder().encode(password).length > 72
        ) {
            throw new Error(
                'A senha deve possuir pelo menos 6 caracteres e até 72 bytes.'
            );
        }

        const result = await invokeFunction(
            'studio-create-client',
            {
                name,
                username,
                password
            }
        );

        $('clientForm').reset();

        await reloadAfterChange(
            'Cliente cadastrado com sucesso.'
        );

        if (state.clients.some(
            client => client.id === result?.id
        )) {
            $('clients').value = result.id;
        }
    },
    'Cadastrando...'
);

// ==================================================
// 17. CRIAR COLEÇÃO
// ==================================================

bindForm(
    'albumForm',
    async form => {
        const clientId = form.get('client');

        const title = String(
            form.get('title') || ''
        ).trim();

        if (
            !validId(clientId) ||
            !state.clients.some(c => c.id === clientId)
        ) {
            throw new Error(
                'Selecione um cliente válido.'
            );
        }

        if (!title || title.length > 150) {
            throw new Error(
                'Informe um nome válido para a coleção.'
            );
        }

        const album = check(
            await db
                .from('studio_albums')
                .insert({
                    client_id: clientId,
                    title,
                    published_at: null,
                    expires_at: null
                })
                .select()
                .single()
        );

        $('albumForm').reset();

        await reloadAfterChange(
            'Coleção criada com sucesso.'
        );

        $('albums').value = album.id;

        updateMediaSelection();
    },
    'Criando coleção...'
);

// ==================================================
// 18. NUMERAÇÃO AUTOMÁTICA DOS ARQUIVOS
// ==================================================

async function getNextMediaSequence(album) {
    const prefix = normalizeCollectionName(
        album.title
    );

    const records = await fetchAll(() =>
        db
            .from('studio_photos')
            .select('filename,path')
            .eq('album_id', album.id)
            .order('path')
    );

    const pattern = new RegExp(
        `^${prefix}_(\\d+)\\.[a-z0-9]+$`,
        'i'
    );

    let maximum = 0;

    for (const record of records) {
        const match = String(
            record.filename || ''
        ).match(pattern);

        if (match) {
            const number = Number(match[1]);

            if (Number.isSafeInteger(number)) {
                maximum = Math.max(maximum, number);
            }
        }
    }

    return maximum + 1;
}

// ==================================================
// 19. VALIDAÇÃO DE FOTOGRAFIAS E VÍDEOS
// ==================================================

function validateFile(file) {
    const extension = String(file.name || '')
        .split('.')
        .pop()
        .toLowerCase();

    const type = TYPES[extension];

    if (!type) {
        throw new Error(
            `Formato não permitido: ${file.name}`
        );
    }

    if (
        file.type &&
        file.type !== 'application/octet-stream' &&
        file.type !== type
    ) {
        throw new Error(
            `Tipo de arquivo incompatível: ${file.name}`
        );
    }

    if (!file.size) {
        throw new Error(
            `Arquivo vazio: ${file.name}`
        );
    }

    if (file.size > CONFIG.maxFileSize) {
        throw new Error(
            `O arquivo ultrapassa 50 MB: ${file.name}`
        );
    }

    return {
        file,
        type,
        extension
    };
}

// ==================================================
// 20. PRÉVIA DA NOMENCLATURA
// ==================================================

function updateMediaSelection() {
    const input = $('photos');

    const files = [...(input.files || [])];

    const option = $('albums').selectedOptions[0];

    const title = option?.dataset.title || '';

    let photos = 0;
    let videos = 0;
    let bytes = 0;
    let errorMessage = '';

    for (const file of files) {
        bytes += file.size;

        try {
            const validated = validateFile(file);

            if (validated.type.startsWith('video/')) {
                videos++;
            } else {
                photos++;
            }

        } catch (error) {
            errorMessage ||= error.message;
        }
    }

    input.setCustomValidity(errorMessage);

    $('mediaSummary').hidden = !files.length;

    $('selectedPhotoCount').textContent = photos;
    $('selectedVideoCount').textContent = videos;
    $('selectedTotalSize').textContent = formatBytes(bytes);

    $('clearMediaSelection').hidden = !files.length;

    $('uploadLabel').textContent = files.length
        ? `${files.length} arquivo(s) selecionado(s)`
        : 'Selecionar fotografias e vídeos';

    $('uploadDescription').textContent = errorMessage ||
        (files.length
            ? 'Arquivos preparados para envio.'
            : 'Toque ou clique para escolher os arquivos.');

    const panel = $('filenamePanel');
    const preview = $('filenamePreview');

    panel.hidden = !title || !files.length;

    preview.replaceChildren();

    if (panel.hidden) return;

    $('filenameCollection').textContent = title;

    for (const [index, file] of files.slice(0, 6).entries()) {
        const extension = file.name
            .split('.')
            .pop()
            .toLowerCase();

        if (!TYPES[extension]) continue;

        const item = element(
            'div',
            'filename-item'
        );

        item.append(
            element(
                'span',
                '',
                generateMediaFilename(
                    title,
                    index + 1,
                    extension
                )
            )
        );

        preview.append(item);
    }

    if (files.length > 6) {
        preview.append(
            element(
                'small',
                'filename-more',
                `Mais ${files.length - 6} arquivo(s)`
            )
        );
    }
}

$('photos').addEventListener(
    'change',
    updateMediaSelection
);

$('albums').addEventListener(
    'change',
    updateMediaSelection
);

$('clearMediaSelection').addEventListener(
    'click',
    () => {
        if (state.processing) return;

        $('photos').value = '';

        updateMediaSelection();
    }
);

$('uploadForm').addEventListener('reset', () => {
    requestAnimationFrame(updateMediaSelection);
});

// ==================================================
// 21. UPLOAD PRIVADO
// ==================================================

bindForm(
    'uploadForm',
    async (form, button) => {
        const version = state.sessionVersion;

        const albumId = form.get('album');

        const album = await getAlbum(albumId);

        if (!canUpload(album)) {
            throw new Error(
                'Esta coleção não está disponível para upload.'
            );
        }

        const files = form.getAll('photos').filter(
            file => file instanceof File && file.name
        );

        if (!files.length) {
            throw new Error(
                'Selecione pelo menos um arquivo.'
            );
        }

        const validated = files.map(validateFile);

        const bucket = db.storage.from(CONFIG.bucket);

        let sequence = await getNextMediaSequence(album);

        let uploaded = 0;

        const progress = $('uploadProgress');
        const progressBar = $('uploadProgressBar');
        const progressText = $('uploadProgressText');

        progress.hidden = false;

        progressBar.value = 0;

        try {
            for (const item of validated) {
                requireSession(version);

                const currentAlbum =
                    await getAlbum(album.id);

                if (
                    !canUpload(currentAlbum) ||
                    currentAlbum.client_id !== album.client_id ||
                    currentAlbum.title !== album.title
                ) {
                    throw new Error(
                        'A coleção foi alterada durante o envio.'
                    );
                }

                const filename = generateMediaFilename(
                    album.title,
                    sequence,
                    item.extension
                );

                const path =
                    `${album.client_id}/${album.id}/` +
                    `${crypto.randomUUID()}.${item.extension}`;

                button.textContent =
                    `Enviando ${uploaded + 1}/${validated.length}...`;

                progressText.textContent =
                    `Enviando ${filename}`;

                check(
                    await bucket.upload(
                        path,
                        item.file,
                        {
                            contentType: item.type,
                            upsert: false
                        }
                    )
                );

                try {
                    requireSession(version);

                    const verifiedAlbum =
                        await getAlbum(album.id);

                    if (
                        !canUpload(verifiedAlbum) ||
                        verifiedAlbum.client_id !== album.client_id ||
                        verifiedAlbum.title !== album.title
                    ) {
                        throw new Error(
                            'A coleção foi alterada durante o envio.'
                        );
                    }

                    check(
                        await db
                            .from('studio_photos')
                            .insert({
                                album_id: album.id,
                                path,
                                filename
                            })
                    );

                } catch (error) {
                    // Verifica se o registro foi criado antes
                    // de remover um possível arquivo órfão.

                    try {
                        const existing = check(
                            await db
                                .from('studio_photos')
                                .select('path')
                                .eq('path', path)
                                .maybeSingle()
                        );

                        if (!existing) {
                            check(
                                await bucket.remove([path])
                            );
                        }

                    } catch (cleanupError) {
                        console.error(
                            'Não foi possível verificar a limpeza:',
                            cleanupError
                        );
                    }

                    throw error;
                }

                uploaded++;
                sequence++;

                const percent = Math.round(
                    uploaded / validated.length * 100
                );

                progressBar.value = percent;

                progressText.textContent =
                    `${uploaded} de ${validated.length} arquivos · ${percent}%`;
            }

            $('photos').value = '';

            updateMediaSelection();

            await reloadAfterChange(
                `${uploaded} arquivo(s) enviado(s) com sucesso.`
            );

        } catch (error) {
            $('photos').value = '';

            updateMediaSelection();

            if (sessionActive(version)) {
                try {
                    await load();
                } catch (reloadError) {
                    console.error(reloadError);
                }
            }

            throw new Error(
                `${uploaded} de ${validated.length} arquivos enviados. ` +
                friendlyError(error)
            );

        } finally {
            progress.hidden = true;
        }
    },
    'Preparando arquivos...'
);

// ==================================================
// 22. MONITORAMENTO DO VENCIMENTO
// ==================================================

async function refreshExpiration() {
    if (
        !state.user ||
        state.processing ||
        state.loading ||
        state.redirecting
    ) return;

    if (!state.admin) {
        const expired = state.albums.some(
            album => !canClientAccess(album)
        );

        if (expired) {
            closeGalleryPreviews($('albumList'));

            await load();

            return;
        }
    }

    for (const album of state.albums) {
        const box = [
            ...document.querySelectorAll(
                '[data-s7-expiration]'
            )
        ].find(
            item =>
                item.dataset.s7Expiration === album.id
        );

        if (!box) continue;

        const expiration = getAlbumState(album);

        box.dataset.state = expiration.key;

        const label = box.querySelector(
            '.s7-expiration-label'
        );

        const fill = box.querySelector(
            '.s7-expiration-fill'
        );

        if (label) {
            label.textContent = expiration.label;
        }

        if (fill) {
            fill.style.width =
                `${expiration.percent}%`;
        }
    }
}

function startExpirationMonitor() {
    clearInterval(state.expirationTimer);

    state.expirationTimer = setInterval(() => {
        refreshExpiration().catch(console.error);
    }, CONFIG.refreshInterval);
}

document.addEventListener(
    'visibilitychange',
    () => {
        if (!document.hidden) {
            refreshExpiration().catch(console.error);
        }
    }
);

// ==================================================
// 23. ENCERRAR SESSÃO
// ==================================================

$('logout').addEventListener(
    'click',
    async () => {
        if (state.processing) {
            status(
                'Aguarde a operação atual terminar.',
                'info'
            );

            return;
        }

        $('logout').disabled = true;

        try {
            check(
                await db.auth.signOut()
            );

            redirectToLogin();

        } catch (error) {
            status(friendlyError(error), 'error');

            $('logout').disabled = false;
        }
    }
);

// ==================================================
// 24. AUTENTICAÇÃO INICIAL
// ==================================================

async function initialize() {
    $('sessionLoading').hidden = false;
    $('sessionSpinner').hidden = false;
    $('retrySession').hidden = true;

    $('sessionLoadingText').textContent =
        'Verificando seu acesso privado...';

    try {
        const sessionResult =
            await db.auth.getSession();

        if (sessionResult.error) {
            throw sessionResult.error;
        }

        if (!sessionResult.data.session) {
            redirectToLogin();

            return;
        }

        const userResult =
            await db.auth.getUser();

        if (userResult.error) {
            if (
                userResult.error.status === 401 ||
                userResult.error.status === 403
            ) {
                await db.auth.signOut({
                    scope: 'local'
                });

                redirectToLogin();

                return;
            }

            throw userResult.error;
        }

        if (!userResult.data.user) {
            redirectToLogin();

            return;
        }

        state.user = userResult.data.user;

        const version = ++state.sessionVersion;

        const adminResult =
            await db.rpc('is_studio_admin');

        requireSession(version);

        if (adminResult.error) {
            throw adminResult.error;
        }

        state.admin =
            adminResult.data === true;

        $('sessionLoadingText').textContent =
            'Preparando sua experiência...';

        await load({
            initial: true
        });

        requireSession(version);

        startExpirationMonitor();

    } catch (error) {
        if (!state.redirecting) {
            sessionError(error);
        }
    }
}

// ==================================================
// 25. EVENTOS DE AUTENTICAÇÃO
// ==================================================

db.auth.onAuthStateChange(event => {
    if (event === 'SIGNED_OUT') {
        setTimeout(redirectToLogin, 0);
    }
});

$('retrySession').addEventListener(
    'click',
    () => window.location.reload()
);

initialize();

// ==================================================
// FIM — S7 STUDIO
// Audiovisual por Sarah Oliveira
// Desenvolvido por @s7systems
// ==================================================
