import { createClient } from '@supabase/supabase-js';

import {
    renderStudioGallery,
    closeGalleryPreviews
} from './gallery.js';

import * as studioIntro from './studio-intro.js';

import './gallery.css';
import './media.css';
import './studio-intro.css';

// ==================================================
// S7 STUDIO — PRIVATE MEDIA EXPERIENCE 4.5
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
    initializing: false,
    sessionVersion: 0,
    managementVersion: 0,
    expirationTimer: null,
    statusTimer: null,
    introChecked: false,
    introPlaying: false,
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
    const value = String(email || '');

    return value.endsWith(CONFIG.clientSuffix)
        ? value.slice(0, -CONFIG.clientSuffix.length)
        : value;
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

function generateMediaFilename(
    title,
    sequence,
    extension
) {
    const prefix = normalizeCollectionName(title);

    return `${prefix}_${String(sequence).padStart(3, '0')}.${extension}`;
}

function formatBytes(bytes) {
    if (!bytes || bytes < 0) return '0 B';

    const units = ['B', 'KB', 'MB', 'GB'];

    const index = Math.max(
        0,
        Math.min(
            Math.floor(Math.log(bytes) / Math.log(1024)),
            units.length - 1
        )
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

    studioIntro.closeStudioIntro?.();

    $('sessionLoading').hidden = false;

    $('sessionLoading').setAttribute(
        'aria-busy',
        'false'
    );

    $('sessionLoadingText').textContent =
        friendlyError(error);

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
    if (
        !state.user ||
        !state.admin ||
        state.redirecting
    ) {
        throw new Error(
            'Acesso administrativo necessário.'
        );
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
    state.introChecked = false;
    state.introPlaying = false;

    clearInterval(state.expirationTimer);

    if (
        typeof studioIntro.resetStudioIntro === 'function'
    ) {
        studioIntro.resetStudioIntro();
    } else {
        studioIntro.closeStudioIntro?.();
    }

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

    $('clientForm')?.reset();
    $('albumForm')?.reset();
    $('uploadForm')?.reset();

    $('studioManagement')?.remove();

    const deleteDialog = $('studioDeleteDialog');

    if (deleteDialog && !deleteDialog.open) {
        deleteDialog.remove();
    }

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

    const timestamp = new Date(
        album.expires_at
    ).getTime();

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
    return Boolean(album) &&
        album.client_id === state.user?.id &&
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
            remaining /
                (CONFIG.albumDuration * DAY_MS) * 100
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
    if (!select) return;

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

    if (!clientSelect || !albumSelect) return;

    const previousClient = clientSelect.value;
    const previousAlbum = albumSelect.value;

    resetSelect(
        clientSelect,
        'Selecione um cliente'
    );

    for (const client of state.clients) {
        clientSelect.append(
            new Option(client.name, client.id)
        );
    }

    resetSelect(
        albumSelect,
        'Selecione uma coleção'
    );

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

    if (
        state.clients.some(
            client => client.id === previousClient
        )
    ) {
        clientSelect.value = previousClient;
    }

    if (
        state.albums.some(
            album =>
                album.id === previousAlbum &&
                canUpload(album)
        )
    ) {
        albumSelect.value = previousAlbum;
    }

    updateMediaSelection();
}

// ==================================================
// 08. ABERTURA PERSONALIZADA
// ==================================================
//
// A abertura será exibida a cada novo carregamento
// da página da galeria.
//
// Não utiliza sessionStorage ou localStorage para
// bloquear novas apresentações.
//
// Não é exibida para administradores.
//
// Não é repetida em atualizações internas.
//
// ==================================================

async function showClientIntro(
    ready = Promise.resolve()
) {
    if (
        state.admin ||
        state.introChecked ||
        state.introPlaying ||
        !state.user ||
        state.redirecting
    ) {
        return false;
    }

    state.introChecked = true;

    const version = state.sessionVersion;

    // Prioriza a coleção mais recente que possui
    // uma abertura personalizada habilitada.

    const album = state.albums.find(
        item =>
            canClientAccess(item) &&
            item.intro_enabled === true
    );

    if (!album) {
        return false;
    }

    const playIntro =
        studioIntro.showStudioIntro ||
        studioIntro.playStudioIntro ||
        studioIntro.playAlbumIntro;

    if (typeof playIntro !== 'function') {
        console.warn(
            'Função de abertura personalizada não encontrada.'
        );

        return false;
    }

    state.introPlaying = true;

    let timeout;

    try {
        requireSession(version);

        // Reinicia o controle interno de apresentações.

        studioIntro.resetStudioIntro?.();

        const presentation = Promise.resolve(
            playIntro({
                db,
                album,
                client: state.clients.find(
                    client => client.id === state.user.id
                ),
                photoPath: album.intro_photo_path,
                phrase: album.intro_phrase,
                seconds: album.intro_duration,
                ready,
                active: () => sessionActive(version),
                status
            })
        );

        // Proteção contra uma abertura travada.

        const fallback = new Promise(resolve => {
            timeout = setTimeout(() => {
                studioIntro.closeStudioIntro?.();

                resolve(false);
            }, 20000);
        });

        await Promise.race([
            presentation,
            fallback
        ]);

        requireSession(version);

        return true;

    } catch (error) {
        console.warn(
            'A abertura personalizada não pôde ser exibida:',
            error
        );

        studioIntro.closeStudioIntro?.();

        return false;

    } finally {
        clearTimeout(timeout);

        state.introPlaying = false;
    }
}

// ==================================================
// 09. CARREGAMENTO DA GALERIA
// ==================================================

async function load({
    initial = false
} = {}) {
    if (
        !state.user ||
        state.loading ||
        state.redirecting
    ) {
        return;
    }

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

        const renderGallery = () =>
            renderStudioGallery({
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

        if (initial && !state.admin) {

            // Prepara a galeria durante a apresentação,
            // evitando carregar tudo somente após a intro.

            const galleryReady = Promise.resolve()
                .then(renderGallery);

            const safeReady = galleryReady.catch(
                error => {
                    console.error(
                        'Falha ao preparar a galeria:',
                        error
                    );
                }
            );

            await showClientIntro(safeReady);

            await galleryReady;

        } else {
            await renderGallery();
        }

        requireSession(version);

        $('sessionLoading').hidden = true;

        $('sessionLoading').setAttribute(
            'aria-busy',
            'false'
        );

        $('admin').hidden = !state.admin;
        $('gallery').hidden = false;
        $('logout').hidden = false;

    } finally {
        state.loading = false;
    }
}

async function reloadAfterChange(message) {
    try {
        await load();

        if (!state.redirecting) {
            status(message, 'success');
        }

    } catch (error) {
        console.error(error);

        if (!state.redirecting) {
            status(
                `${message} Atualize a página para visualizar os dados.`,
                'error'
            );
        }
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
            'Gerencie a exclusão definitiva de clientes, coleções, fotografias e vídeos.'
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
        typeSelect.append(
            new Option(label, value)
        );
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
        'Excluir definitivamente'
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
            'A exclusão é permanente e não poderá ser desfeita.'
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

        if (state.processing || state.loading) {
            return;
        }

        if (!target.value || target.disabled) {
            status(
                'Selecione um registro.',
                'error'
            );

            return;
        }

        const type = typeSelect.value;
        const id = target.value;

        submit.disabled = true;
        submit.textContent = 'Processando...';

        try {
            await runDeletion(type, id);

        } finally {
            submit.disabled = false;
            submit.textContent =
                'Excluir definitivamente';
        }
    });
}

async function refreshManagementPanel() {
    const select = $('studioDeleteAlbum');

    if (!select) return;

    const previous = select.value;

    resetSelect(
        select,
        'Selecione uma coleção'
    );

    for (const album of state.albums) {
        if (isCleaning(album)) continue;

        const client = state.clients.find(
            item => item.id === album.client_id
        );

        select.append(
            new Option(
                `${album.title} — ${client?.name || 'Cliente'}`,
                album.id
            )
        );
    }

    if (
        state.albums.some(
            album =>
                album.id === previous &&
                !isCleaning(album)
        )
    ) {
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
        type === 'photo' ||
        type === 'video';

    albumField.hidden = !mediaType;

    albumSelect.required = mediaType;
    albumSelect.disabled = !mediaType;

    resetSelect(
        target,
        'Selecione um registro'
    );

    target.disabled = false;

    if (type === 'client') {
        for (const client of state.clients) {
            if (client.id === state.user.id) {
                continue;
            }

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

            const client = state.clients.find(
                item => item.id === album.client_id
            );

            target.append(
                new Option(
                    `${album.title} — ${client?.name || 'Cliente'}`,
                    album.id
                )
            );
        }

        return;
    }

    const albumId = albumSelect.value;

    if (!validId(albumId)) {
        target.disabled = true;
        return;
    }

    target.disabled = true;

    try {
        const media = await fetchAll(() =>
            db
                .from('studio_photos')
                .select('id,filename,path')
                .eq('album_id', albumId)
                .order('path')
        );

        if (
            version !== state.managementVersion ||
            !state.admin
        ) {
            return;
        }

        for (const item of media) {
            const matches =
                type === 'video'
                    ? isVideo(item)
                    : /\.(jpg|jpeg|png|webp)$/i.test(
                        item.filename || ''
                    );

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
// 12. CONFIRMAÇÃO DE EXCLUSÃO DEFINITIVA
// ==================================================

function confirmDeletion(message, names = []) {
    return new Promise(resolve => {
        const previous = $('studioDeleteDialog');

        if (previous?.open) {
            resolve(false);
            return;
        }

        previous?.remove();

        const dialog = element(
            'dialog',
            'studio-delete-dialog'
        );

        dialog.id = 'studioDeleteDialog';

        const title = element(
            'h2',
            '',
            'Confirmar exclusão definitiva'
        );

        title.id = 'studioDeleteTitle';

        dialog.setAttribute(
            'aria-labelledby',
            title.id
        );

        const description = element(
            'p',
            '',
            message
        );

        const warning = element(
            'div',
            'delete-warning',
            'ATENÇÃO: os registros e arquivos vinculados serão excluídos permanentemente. Esta ação não poderá ser desfeita.'
        );

        const field = element(
            'label',
            'field'
        );

        field.append(
            element(
                'span',
                '',
                'Digite EXCLUIR para confirmar:'
            )
        );

        const input = element('input');

        input.type = 'text';
        input.placeholder = 'EXCLUIR';
        input.autocomplete = 'off';
        input.spellcheck = false;
        input.maxLength = 20;

        field.append(input);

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
            'Excluir definitivamente'
        );

        confirm.type = 'button';
        confirm.disabled = true;

        let accepted = false;

        input.addEventListener('input', () => {
            confirm.disabled =
                input.value.trim() !== 'EXCLUIR';
        });

        cancel.addEventListener('click', () => {
            dialog.close();
        });

        confirm.addEventListener('click', () => {
            if (input.value.trim() !== 'EXCLUIR') {
                return;
            }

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

        dialog.append(
            warning,
            field,
            actions
        );

        dialog.addEventListener(
            'close',
            () => {
                dialog.remove();
                resolve(accepted);
            },
            { once: true }
        );

        document.body.append(dialog);

        try {
            dialog.showModal();
            input.focus();

        } catch (error) {
            dialog.remove();

            console.error(error);

            resolve(false);
        }
    });
}

// ==================================================
// 13. EXCLUSÃO DEFINITIVA INDIVIDUAL
// ==================================================

async function getDeletionDetails(type, id) {
    requireAdmin();

    if (
        !validId(id) ||
        ![
            'client',
            'album',
            'photo',
            'video'
        ].includes(type)
    ) {
        throw new Error('Registro inválido.');
    }

    if (type === 'client') {
        if (id === state.user.id) {
            throw new Error(
                'Não é possível excluir sua própria conta.'
            );
        }

        const client = check(
            await db
                .from('studio_clients')
                .select('id,name,email')
                .eq('id', id)
                .single()
        );

        if (
            !client.email?.endsWith(
                CONFIG.clientSuffix
            )
        ) {
            throw new Error(
                'A conta não está identificada como exclusiva do S7 Studio.'
            );
        }

        return {
            id: client.id,
            name: client.name,
            message:
                `Excluir o cliente "${client.name}" e todas as suas coleções?`
        };
    }

    if (type === 'album') {
        const album = await getAlbum(id);

        if (isCleaning(album)) {
            throw new Error(
                'Esta coleção já está em processo de exclusão.'
            );
        }

        return {
            id: album.id,
            name: album.title,
            message:
                `Excluir a coleção "${album.title}" e todos os seus arquivos? O cadastro do cliente será preservado.`
        };
    }

    const media = check(
        await db
            .from('studio_photos')
            .select('id,album_id,filename,path')
            .eq('id', id)
            .single()
    );

    const album = await getAlbum(media.album_id);

    if (isCleaning(album)) {
        throw new Error(
            'Esta coleção está em processo de exclusão.'
        );
    }

    const prefix =
        `${album.client_id}/${album.id}/`;

    if (
        !media.path?.startsWith(prefix) ||
        media.path.includes('..') ||
        media.path.includes('\\')
    ) {
        throw new Error(
            'Caminho de armazenamento inválido.'
        );
    }

    const validType =
        type === 'video'
            ? isVideo(media)
            : /\.(jpg|jpeg|png|webp)$/i.test(
                media.filename || ''
            );

    if (!validType) {
        throw new Error(
            'O tipo de arquivo não corresponde ao registro.'
        );
    }

    return {
        id: media.id,
        name: media.filename,
        message:
            `Excluir definitivamente "${media.filename}"?`
    };
}

async function executeRealDeletion(type, id) {
    requireAdmin();

    if (
        !validId(id) ||
        ![
            'client',
            'album',
            'photo',
            'video'
        ].includes(type)
    ) {
        throw new Error(
            'Identificação de exclusão inválida.'
        );
    }

    const result = await invokeFunction(
        'studio-delete',
        {
            type,
            id,
            dry_run: false,
            confirmation: 'EXCLUIR'
        }
    );

    if (
        result?.success !== true ||
        result.dry_run !== false
    ) {
        throw new Error(
            'O servidor não confirmou a exclusão definitiva.'
        );
    }

    return result;
}

async function runDeletion(type, id) {
    if (state.processing || state.loading) {
        return {
            success: false,
            error: 'Aguarde a operação atual.'
        };
    }

    state.processing = true;

    const version = state.sessionVersion;

    let requestStarted = false;

    try {
        requireAdmin();

        const details = await getDeletionDetails(
            type,
            id
        );

        requireSession(version);

        const confirmed = await confirmDeletion(
            details.message
        );

        requireSession(version);

        if (!confirmed) {
            status('');

            return {
                success: false,
                cancelled: true
            };
        }

        requireAdmin();

        status(
            'Realizando exclusão definitiva...',
            'loading'
        );

        requestStarted = true;

        const result = await executeRealDeletion(
            type,
            id
        );

        requireSession(version);

        const messages = {
            client:
                'Cliente excluído com sucesso.',
            album:
                'Coleção excluída com sucesso.',
            photo:
                'Fotografia excluída com sucesso.',
            video:
                'Vídeo excluído com sucesso.'
        };

        await reloadAfterChange(
            messages[type] ||
            'Registro excluído com sucesso.'
        );

        return result;

    } catch (error) {
        console.error(error);

        if (sessionActive(version)) {
            if (requestStarted) {
                try {
                    await load();

                } catch (reloadError) {
                    console.error(reloadError);
                }
            }

            status(
                friendlyError(error),
                'error'
            );
        }

        return {
            success: false,
            error: friendlyError(error)
        };

    } finally {
        state.processing = false;
    }
}

function deleteAlbum(albumId) {
    return runDeletion(
        'album',
        albumId
    );
}

// ==================================================
// 14. EXCLUSÃO DEFINITIVA MÚLTIPLA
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

    let deletedFiles = 0;
    let requestStarted = false;

    try {
        requireAdmin();

        if (!validId(albumId)) {
            throw new Error(
                'Coleção inválida.'
            );
        }

        if (!Array.isArray(mediaIds)) {
            throw new Error(
                'Seleção inválida.'
            );
        }

        const ids = [...new Set(mediaIds)];

        if (
            !ids.length ||
            ids.some(id => !validId(id))
        ) {
            throw new Error(
                'Arquivos inválidos.'
            );
        }

        const album = await getAlbum(albumId);

        requireSession(version);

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
                    .select(
                        'id,album_id,path,filename'
                    )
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

            if (
                !/\.(jpg|jpeg|png|webp|mp4|mov|webm)$/i
                    .test(item.filename || '')
            ) {
                throw new Error(
                    'Formato de arquivo inválido.'
                );
            }
        }

        const videos = media.filter(
            isVideo
        ).length;

        const photos = media.length - videos;

        requireSession(version);

        const confirmed = await confirmDeletion(
            `Excluir ${photos} fotografia(s) e ${videos} vídeo(s) da coleção "${album.title}"?`,
            media.map(item => item.filename)
        );

        requireSession(version);

        if (!confirmed) {
            status('');

            return {
                success: false,
                cancelled: true,
                deleted_files: 0
            };
        }

        for (const item of media) {
            requireSession(version);
            requireAdmin();

            status(
                `Excluindo ${deletedFiles + 1} de ${media.length} arquivos...`,
                'loading'
            );

            const type = isVideo(item)
                ? 'video'
                : 'photo';

            requestStarted = true;

            await executeRealDeletion(
                type,
                item.id
            );

            deletedFiles++;
        }

        requireSession(version);

        await reloadAfterChange(
            `${deletedFiles} arquivo(s) excluído(s) definitivamente.`
        );

        return {
            success: true,
            dry_run: false,
            deleted_files: deletedFiles
        };

    } catch (error) {
        console.error(error);

        const message =
            `${deletedFiles} exclusão(ões) confirmada(s). ` +
            friendlyError(error);

        if (sessionActive(version)) {
            if (requestStarted) {
                try {
                    await load();

                } catch (reloadError) {
                    console.error(reloadError);
                }
            }

            status(message, 'error');
        }

        return {
            success: false,
            deleted_files: deletedFiles,
            error: message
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

    if (!form) return;

    form.addEventListener('submit', async event => {
        event.preventDefault();

        if (
            state.processing ||
            state.loading ||
            !state.admin ||
            state.redirecting
        ) {
            return;
        }

        if (!form.reportValidity()) return;

        const data = new FormData(form);

        const button = form.querySelector(
            'button[type="submit"]'
        );

        if (!button) return;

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
        const version = state.sessionVersion;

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
            throw new Error(
                'Informe um nome válido.'
            );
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

        requireSession(version);

        if (result?.success !== true) {
            throw new Error(
                'Não foi possível confirmar o cadastro.'
            );
        }

        $('clientForm').reset();

        await reloadAfterChange(
            'Cliente cadastrado com sucesso.'
        );

        if (
            state.clients.some(
                client => client.id === result?.id
            )
        ) {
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
        const version = state.sessionVersion;

        const clientId = form.get('client');

        const title = String(
            form.get('title') || ''
        ).trim();

        if (
            !validId(clientId) ||
            !state.clients.some(
                client => client.id === clientId
            )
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
                    expires_at: null,
                    intro_enabled: false
                })
                .select()
                .single()
        );

        requireSession(version);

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
                maximum = Math.max(
                    maximum,
                    number
                );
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
    const albumSelect = $('albums');

    if (!input || !albumSelect) return;

    const files = [...(input.files || [])];

    const option = albumSelect.selectedOptions[0];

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

    $('selectedTotalSize').textContent =
        formatBytes(bytes);

    $('clearMediaSelection').hidden = !files.length;

    $('uploadLabel').textContent = files.length
        ? `${files.length} arquivo(s) selecionado(s)`
        : 'Selecionar fotografias e vídeos';

    $('uploadDescription').textContent =
        errorMessage ||
        (
            files.length
                ? 'Arquivos preparados para envio.'
                : 'Toque ou clique para escolher os arquivos.'
        );

    const panel = $('filenamePanel');
    const preview = $('filenamePreview');

    if (!panel || !preview) return;

    panel.hidden = !title || !files.length;

    preview.replaceChildren();

    if (panel.hidden) return;

    $('filenameCollection').textContent = title;

    for (
        const [index, file]
        of files.slice(0, 6).entries()
    ) {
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

$('photos')?.addEventListener(
    'change',
    updateMediaSelection
);

$('albums')?.addEventListener(
    'change',
    updateMediaSelection
);

$('clearMediaSelection')?.addEventListener(
    'click',
    () => {
        if (state.processing) return;

        $('photos').value = '';

        updateMediaSelection();
    }
);

$('uploadForm')?.addEventListener(
    'reset',
    () => {
        requestAnimationFrame(
            updateMediaSelection
        );
    }
);

// ==================================================
// 21. UPLOAD PRIVADO
// ==================================================

bindForm(
    'uploadForm',

    async (form, button) => {
        const version = state.sessionVersion;

        const albumId = form.get('album');

        const album = await getAlbum(albumId);

        requireSession(version);

        if (!canUpload(album)) {
            throw new Error(
                'Esta coleção não está disponível para upload.'
            );
        }

        const files = form.getAll('photos').filter(
            file =>
                file instanceof File &&
                file.name
        );

        if (!files.length) {
            throw new Error(
                'Selecione pelo menos um arquivo.'
            );
        }

        const validated = files.map(validateFile);

        const bucket = db.storage.from(
            CONFIG.bucket
        );

        let sequence = await getNextMediaSequence(
            album
        );

        let uploaded = 0;

        const progress = $('uploadProgress');
        const progressBar = $('uploadProgressBar');
        const progressText = $('uploadProgressText');

        progress.hidden = false;

        progressBar.max = 100;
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

                const filename =
                    generateMediaFilename(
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

                    // Verifica se o registro foi criado
                    // antes de remover um arquivo órfão.

                    try {
                        requireSession(version);

                        const existing = check(
                            await db
                                .from('studio_photos')
                                .select('path')
                                .eq('path', path)
                                .maybeSingle()
                        );

                        if (!existing) {
                            check(
                                await bucket.remove([
                                    path
                                ])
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
                    uploaded /
                    validated.length * 100
                );

                progressBar.value = percent;

                progressText.textContent =
                    `${uploaded} de ${validated.length} arquivos · ${percent}%`;
            }

            requireSession(version);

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
        state.introPlaying ||
        state.redirecting
    ) {
        return;
    }

    if (!state.admin) {
        const expired = state.albums.some(
            album => !canClientAccess(album)
        );

        if (expired) {
            closeGalleryPreviews(
                $('albumList')
            );

            await load();

            return;
        }
    }

    const expirationBoxes = [
        ...document.querySelectorAll(
            '[data-s7-expiration]'
        )
    ];

    for (const album of state.albums) {
        const box = expirationBoxes.find(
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
            label.textContent =
                expiration.label;
        }

        if (fill) {
            fill.style.width =
                `${expiration.percent}%`;
        }
    }
}

function startExpirationMonitor() {
    clearInterval(state.expirationTimer);

    state.expirationTimer = setInterval(
        () => {
            refreshExpiration().catch(
                console.error
            );
        },
        CONFIG.refreshInterval
    );
}

document.addEventListener(
    'visibilitychange',

    () => {
        if (!document.hidden) {
            refreshExpiration().catch(
                console.error
            );
        }
    }
);

// ==================================================
// 23. ENCERRAR SESSÃO
// ==================================================

$('logout')?.addEventListener(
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
            status(
                friendlyError(error),
                'error'
            );

            $('logout').disabled = false;
        }
    }
);

// ==================================================
// 24. AUTENTICAÇÃO INICIAL
// ==================================================

async function initialize() {
    if (
        state.initializing ||
        state.redirecting
    ) {
        return;
    }

    state.initializing = true;

    state.introChecked = false;
    state.introPlaying = false;

    $('sessionLoading').hidden = false;

    $('sessionLoading').setAttribute(
        'aria-busy',
        'true'
    );

    $('sessionSpinner').hidden = false;
    $('retrySession').hidden = true;

    $('admin').hidden = true;
    $('gallery').hidden = true;
    $('logout').hidden = true;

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

        if (state.redirecting) return;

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

    } finally {
        state.initializing = false;
    }
}

// ==================================================
// 25. EVENTOS DE AUTENTICAÇÃO
// ==================================================

db.auth.onAuthStateChange(
    (event, session) => {
        if (event === 'SIGNED_OUT') {
            setTimeout(
                redirectToLogin,
                0
            );

            return;
        }

        if (
            event === 'SIGNED_IN' &&
            state.user &&
            session?.user?.id &&
            session.user.id !== state.user.id
        ) {
            setTimeout(() => {
                window.location.reload();
            }, 0);
        }
    }
);

$('retrySession')?.addEventListener(
    'click',

    () => {
        window.location.reload();
    }
);

// ==================================================
// 26. RESTAURAÇÃO DA PÁGINA
// ==================================================
//
// Quando o navegador restaura a galeria pelo botão
// voltar, verifica novamente o acesso e a abertura.
//
// ==================================================

window.addEventListener(
    'pageshow',

    event => {
        if (event.persisted) {
            window.location.reload();
        }
    }
);

// ==================================================
// 27. INICIALIZAÇÃO DO S7 STUDIO
// ==================================================

initialize();

// ==================================================
// FIM — S7 STUDIO 4.5
// Audiovisual por Sarah Oliveira
// Desenvolvido por @s7systems
// ==================================================