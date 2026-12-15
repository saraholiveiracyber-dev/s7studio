
import JSZip from 'jszip';
import './gallery.css';

import {
    openStudioIntroEditor
} from './studio-intro.js';

// ==================================================
// S7 STUDIO — PRIVATE MEDIA GALLERY 4.3
// Audiovisual por Sarah Oliveira
// Desenvolvido por @s7systems
// ==================================================

const BUCKET = 'studio-private';
const MAX_ZIP_SIZE = 200 * 1024 * 1024;
const SIGNED_URL_DURATION = 3600;
const PAGE_SIZE = 500;
const BATCH_SIZE = 100;
const DAY_MS = 86400000;

const isVideo = photo =>
    /\.(mp4|mov|webm)$/i.test(photo.filename || '');

// ==================================================
// 01. BIBLIOTECA DE ÍCONES
// ==================================================

const ICONS = {

    play: `
        <circle cx="12" cy="12" r="9"/>
        <path d="m10 8 6 4-6 4z"/>
    `,

    folder: `
        <path d="M3 7V5a2 2 0 0 1 2-2h5l3 3h6
        a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H5
        a2 2 0 0 1-2-2z"/>
    `,

    download: `
        <path d="M12 3v12"/>
        <path d="m7 10 5 5 5-5"/>
        <path d="M4 17v3a1 1 0 0 0 1 1h14
        a1 1 0 0 0 1-1v-3"/>
    `,

    image: `
        <rect x="3" y="3" width="18" height="18" rx="3"/>
        <circle cx="8.5" cy="8.5" r="1.5"/>
        <path d="m21 15-5-5L5 21"/>
    `,

    video: `
        <rect x="3" y="5" width="13" height="14" rx="2"/>
        <path d="m16 10 5-3v10l-5-3"/>
    `,

    check: `
        <path d="m5 12 4 4L19 6"/>
    `,

    checkAll: `
        <rect x="3" y="3" width="18" height="18" rx="4"/>
        <path d="m7 12 3 3 7-7"/>
    `,

    close: `
        <path d="m6 6 12 12M18 6 6 18"/>
    `,

    expand: `
        <path d="M8 3H3v5M16 3h5v5
        M21 16v5h-5M3 16v5h5"/>
    `,

    left: `
        <path d="m15 18-6-6 6-6"/>
    `,

    right: `
        <path d="m9 18 6-6-6-6"/>
    `,

    shield: `
        <path d="M12 22s8-4 8-11V5l-8-3-8 3v6
        c0 7 8 11 8 11z"/>
        <path d="m9 12 2 2 4-4"/>
    `,

    grid: `
        <rect x="3" y="3" width="7" height="7" rx="1"/>
        <rect x="14" y="3" width="7" height="7" rx="1"/>
        <rect x="3" y="14" width="7" height="7" rx="1"/>
        <rect x="14" y="14" width="7" height="7" rx="1"/>
    `,

    loader: `
        <path d="M21 12a9 9 0 1 1-9-9"/>
    `,

    clock: `
        <circle cx="12" cy="12" r="9"/>
        <path d="M12 7v5l3 2"/>
    `,

    warning: `
        <path d="M10.3 3.9 2.5 18a2 2 0 0 0
        1.7 3h15.6a2 2 0 0 0 1.7-3L13.7 3.9
        a2 2 0 0 0-3.4 0z"/>
        <path d="M12 9v4M12 17h.01"/>
    `,

    publish: `
        <path d="M12 16V3"/>
        <path d="m7 8 5-5 5 5"/>
        <path d="M4 16v4a1 1 0 0 0 1 1h14
        a1 1 0 0 0 1-1v-4"/>
    `,

    lock: `
        <rect x="4" y="10" width="16" height="11" rx="2"/>
        <path d="M8 10V6a4 4 0 0 1 8 0v4"/>
    `,

    trash: `
        <path d="M3 6h18"/>
        <path d="M8 6V3h8v3"/>
        <path d="M5 6l1 15h12l1-15"/>
        <path d="M10 10v7M14 10v7"/>
    `,

    cinema: `
        <rect x="3" y="5" width="18" height="14" rx="2"/>
        <path d="m9 9 6 3-6 3z"/>
        <path d="M3 8h18"/>
    `,

    settings: `
        <circle cx="12" cy="12" r="3"/>
        <path d="M12 2v3M12 19v3M2 12h3M19 12h3
        M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2"/>
    `,

    sparkles: `
        <path d="m12 3 2.5 6.5L21 12l-6.5 2.5L12 21
        l-2.5-6.5L3 12l6.5-2.5z"/>
    `
};

// ==================================================
// 02. FUNÇÕES AUXILIARES
// ==================================================

function icon(name, size = 20) {

    const svg = document.createElementNS(
        'http://www.w3.org/2000/svg',
        'svg'
    );

    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', size);
    svg.setAttribute('height', size);
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.7');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');

    svg.innerHTML = ICONS[name] || '';

    return svg;
}

function element(tag, className = '', text = '') {

    const el = document.createElement(tag);

    if (className) {
        el.className = className;
    }

    if (text !== '') {
        el.textContent = text;
    }

    return el;
}

function check(result) {

    if (result.error) {
        throw result.error;
    }

    return result.data;
}

function createButton({

    label,
    iconName,
    className = '',
    action,
    iconOnly = false

}) {

    const button = element(
        'button',
        `s7-button ${className}`
    );

    button.type = 'button';
    button.title = label;

    button.setAttribute(
        'aria-label',
        label
    );

    if (iconName) {
        button.append(icon(iconName, 17));
    }

    if (!iconOnly) {
        button.append(element('span', '', label));
    }

    if (typeof action === 'function') {
        button.addEventListener('click', action);
    }

    return button;
}

function setButtonLabel(button, label) {

    if (!button) return;

    const span = button.querySelector('span');

    if (span) {
        span.textContent = label;
    }

    button.title = label;

    button.setAttribute(
        'aria-label',
        label
    );
}

function safeFilename(name) {

    return String(name || 'midia')
        .replace(/[\\/:*?"<>|\x00-\x1f]/g, '_')
        .replace(/^\.+$/, 'midia')
        .replace(/[. ]+$/, '')
        .slice(0, 180) || 'midia';
}

function saveFile(blob, filename) {

    const url = URL.createObjectURL(blob);

    const link = document.createElement('a');

    link.href = url;
    link.download = filename;

    document.body.append(link);

    link.click();
    link.remove();

    setTimeout(() => {

        URL.revokeObjectURL(url);

    }, 30000);
}

function formatDate(value) {

    if (!value) return '';

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
        return '';
    }

    return new Intl.DateTimeFormat('pt-BR', {

        day: '2-digit',
        month: 'long',
        year: 'numeric',
        timeZone: 'America/Sao_Paulo'

    }).format(date);
}

function defaultExpirationDate(value) {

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

function validMediaPath(photo, album) {

    if (!photo?.path || !album?.id || !album?.client_id) {
        return false;
    }

    const prefix =
        `${album.client_id}/${album.id}/`;

    return photo.path.startsWith(prefix) &&
        !photo.path.includes('..') &&
        !photo.path.includes('\\');
}

// ==================================================
// 03. ESTILOS COMPLEMENTARES
// ==================================================

function installGalleryStyles() {

    if (document.getElementById('s7-gallery-v43')) {
        return;
    }

    const oldStyle = document.getElementById(
        's7-gallery-v42'
    );

    oldStyle?.remove();

    const style = document.createElement('style');

    style.id = 's7-gallery-v43';

    style.textContent = `

        #albumList {
            display: flex;
            flex-direction: column;
            gap: 24px;
            width: 100%;
        }

        #albumList .s7-album {
            width: 100%;
            min-width: 0;
        }

        #albumList .s7-photo-grid {
            display: flex;
            flex-wrap: wrap;
            justify-content: center;
            align-items: stretch;
            gap: 16px;
            width: 100%;
        }

        #albumList .s7-photo-grid > .s7-photo {
            flex: 0 1 calc((100% - 48px) / 4);
            min-width: 0;
            max-width: 340px;
            box-sizing: border-box;
        }

        #albumList .s7-photo-grid > .s7-empty {
            flex: 1 1 100%;
            width: 100%;
        }

        #albumList .s7-photo-media {
            position: relative;
            background: #050812;
            overflow: hidden;
        }

        #albumList .s7-photo-image {
            width: 100%;
            height: 100%;
            object-fit: contain !important;
            object-position: center;
        }

        #albumList .s7-thumb {
            width: 100%;
            height: 100%;
        }

        #albumList .s7-album-actions {
            display: flex;
            align-items: center;
            justify-content: flex-end;
            flex-wrap: wrap;
            gap: 8px;
        }

        #albumList .s7-intro-button {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            gap: 8px;
            min-height: 40px;
            padding: 10px 14px;
            border: 1px solid rgba(130,197,255,.22);
            border-radius: 9px;
            background: rgba(7,136,255,.07);
            color: #a4c6e8;
            font-size: 12px;
            font-weight: 600;
            cursor: pointer;
            transition: background .2s, border-color .2s;
        }

        #albumList .s7-intro-button:hover:not(:disabled) {
            background: rgba(7,136,255,.15);
            border-color: #60b6ff;
        }

        #albumList .s7-intro-button.is-configured {
            background: rgba(7,136,255,.1);
            border-color: rgba(96,182,255,.4);
        }

        #albumList .s7-intro-button:disabled {
            opacity: .45;
            cursor: not-allowed;
        }

        #albumList .s7-intro-indicator {
            display: inline-flex;
            align-items: center;
            gap: 6px;
            width: fit-content;
            margin-top: 9px;
            padding: 5px 8px;
            border: 1px solid rgba(130,197,255,.14);
            border-radius: 6px;
            background: rgba(7,136,255,.05);
            color: #a4c6e8;
            font-size: 10px;
            font-weight: 500;
        }

        #albumList .s7-delete-selected {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            gap: 8px;
            padding: 10px 14px;
            border: 1px solid rgba(251,113,133,.35);
            border-radius: 9px;
            background: rgba(225,29,72,.12);
            color: #fb7185;
            font-size: 12px;
            font-weight: 600;
            cursor: pointer;
            transition: background .2s, border-color .2s;
        }

        #albumList .s7-delete-selected:hover:not(:disabled) {
            background: rgba(225,29,72,.24);
            border-color: #fb7185;
        }

        #albumList .s7-delete-selected:disabled {
            opacity: .45;
            cursor: not-allowed;
        }

        #albumList .s7-delete-selected svg {
            width: 17px;
            height: 17px;
            flex-shrink: 0;
        }

        #albumList[data-admin="true"] .s7-photo.is-selected {
            border-color: #fb7185 !important;
            box-shadow: 0 0 0 2px rgba(251,113,133,.15);
        }

        #albumList[data-admin="true"]
        .s7-photo.is-selected .s7-checkmark {
            background: #e11d48 !important;
            border-color: #fb7185 !important;
            color: #fff !important;
        }

        #albumList .s7-toolbar-right {
            display: flex;
            align-items: center;
            flex-wrap: wrap;
            gap: 8px;
        }

        #albumList [hidden] {
            display: none !important;
        }

        @media (max-width: 1100px) {

            #albumList .s7-photo-grid > .s7-photo {
                flex-basis: calc((100% - 32px) / 3);
            }

        }

        @media (max-width: 700px) {

            #albumList {
                gap: 16px;
            }

            #albumList .s7-photo-grid {
                gap: 10px;
            }

            #albumList .s7-photo-grid > .s7-photo {
                flex-basis: calc((100% - 10px) / 2);
            }

            #albumList .s7-album-actions {
                width: 100%;
                justify-content: flex-start;
            }

            #albumList .s7-album-actions > button {
                flex: 1 1 auto;
                min-height: 42px;
                font-size: 11px;
            }

            #albumList .s7-toolbar-right {
                width: 100%;
            }

            #albumList .s7-delete-selected {
                flex: 1;
            }

        }

        @media (max-width: 340px) {

            #albumList .s7-photo-grid > .s7-photo {
                flex-basis: 100%;
            }

            #albumList .s7-album-actions > button {
                flex-basis: 100%;
            }

        }

        @media (prefers-reduced-motion: reduce) {

            #albumList *,
            #albumList *::before,
            #albumList *::after {
                animation-duration: .01ms !important;
                transition-duration: .01ms !important;
            }

        }
    `;

    document.head.append(style);
}

// ==================================================
// 04. CONTROLE DE DISPONIBILIDADE
// ==================================================

function expirationTimestamp(album) {

    if (!album?.expires_at) {
        return null;
    }

    const timestamp = new Date(
        album.expires_at
    ).getTime();

    return Number.isFinite(timestamp)
        ? timestamp
        : null;
}

function isExpired(album) {

    const expiration = expirationTimestamp(album);

    if (album?.expires_at && expiration === null) {
        return true;
    }

    return expiration !== null &&
        expiration <= Date.now();
}

function isCleaning(album) {

    return Boolean(album?.cleanup_started_at);
}

function defaultAlbumState(album) {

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

    const expiration = expirationTimestamp(album);

    if (expiration === null) {

        return {

            key: 'unpublished',
            label: 'Sem vencimento definido',
            days: null,
            percent: 0

        };
    }

    const remaining = expiration - Date.now();

    const days = Math.max(
        0,
        Math.ceil(remaining / DAY_MS)
    );

    const percent = Math.min(
        100,
        Math.max(
            0,
            remaining / (15 * DAY_MS) * 100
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

function signedUrlLifetime(

    album,
    admin,
    maxSeconds = SIGNED_URL_DURATION

) {

    if (isCleaning(album)) {

        throw new Error(
            'Esta coleção está em processo de exclusão.'
        );
    }

    if (admin) {
        return maxSeconds;
    }

    if (isExpired(album)) {

        throw new Error(
            'O prazo de disponibilidade terminou.'
        );
    }

    const expiration = expirationTimestamp(album);

    if (expiration === null) {
        return maxSeconds;
    }

    const remaining = Math.floor(
        (expiration - Date.now()) / 1000
    );

    if (remaining <= 0) {

        throw new Error(
            'O prazo de disponibilidade desta coleção terminou.'
        );
    }

    return Math.min(
        maxSeconds,
        remaining
    );
}

// ==================================================
// 05. ENCERRAR VISUALIZADORES
// ==================================================

function disposePreviews(list) {

    if (!list) return;

    list.querySelectorAll('dialog').forEach(dialog => {

        dialog.querySelectorAll('video').forEach(video => {

            video.onloadedmetadata = null;
            video.onerror = null;

            video.pause();
            video.removeAttribute('src');
            video.load();
        });

        dialog.querySelectorAll('img').forEach(image => {

            image.onload = null;
            image.onerror = null;

            image.removeAttribute('src');
        });

        if (dialog.open) {
            dialog.close();
        }
    });
}

export function closeGalleryPreviews(

    list = document.getElementById('albumList')

) {

    disposePreviews(list);
}

// ==================================================
// 06. GALERIA PRINCIPAL
// ==================================================

export async function renderStudioGallery({

    db,

    albums = [],

    clients = [],

    admin = false,

    list,

    status = () => {},

    getAlbumState = defaultAlbumState,

    formatExpirationDate = defaultExpirationDate,

    onPublishAlbum,

    onDeleteAlbum,

    onDeleteMedia

}) {

    if (!list || !db) return;

    installGalleryStyles();

    list.dataset.admin = String(admin);

    const renderToken = Symbol('gallery');

    list.s7RenderToken = renderToken;

    disposePreviews(list);

    list.replaceChildren();

    const bucket = db.storage.from(BUCKET);

    const active = () =>

        list.s7RenderToken === renderToken &&

        list.isConnected &&

        !list.closest('[hidden]');

    function report(error) {

        console.error(error);

        if (!active()) return;

        status(

            error?.message ||

            'Não foi possível concluir a operação.',

            'error'
        );
    }

    // ==============================================
    // 07. VERIFICAR ACESSO
    // ==============================================

    function canAccess(album) {

        if (!active()) return false;

        if (isCleaning(album)) return false;

        if (admin) return true;

        return !isExpired(album);
    }

    function requireAccess(album) {

        if (!canAccess(album)) {

            throw new Error(
                'Esta coleção não está mais disponível.'
            );
        }
    }

    const visibleAlbums = albums.filter(album =>

        admin ||

        (!isExpired(album) && !isCleaning(album))

    );

    // ==============================================
    // 08. DOWNLOAD INDIVIDUAL
    // ==============================================

    async function downloadPhoto(photo, album) {

        requireAccess(album);

        if (!validMediaPath(photo, album)) {

            throw new Error(
                'Arquivo indisponível ou inválido.'
            );
        }

        const blob = check(

            await bucket.download(photo.path)

        );

        requireAccess(album);

        saveFile(

            blob,

            safeFilename(photo.filename)

        );
    }

    // ==============================================
    // 09. GALERIA VAZIA
    // ==============================================

    if (!visibleAlbums.length) {

        const empty = element(
            'div',
            's7-empty'
        );

        const emptyIcon = element(
            'div',
            's7-empty-icon'
        );

        emptyIcon.append(icon('folder', 34));

        empty.append(

            emptyIcon,

            element(
                'h3',
                '',
                'Nenhuma coleção disponível'
            ),

            element(
                'p',
                '',
                admin
                    ? 'Crie uma coleção para começar.'
                    : 'Suas fotografias e vídeos estarão disponíveis em breve.'
            )
        );

        list.append(empty);

        return;
    }

    // ==============================================
    // 10. CARREGAR COLEÇÕES
    // ==============================================

    for (const album of visibleAlbums) {

        if (!active()) return;

        if (isCleaning(album)) {

            if (admin) {

                const cleaningSection = element(
                    'section',
                    'panel album s7-album'
                );

                cleaningSection.append(

                    element(
                        'h2',
                        '',
                        album.title || 'Coleção'
                    ),

                    element(
                        'p',
                        '',
                        'Coleção em processo de exclusão.'
                    )
                );

                list.append(cleaningSection);
            }

            continue;
        }

        if (!canAccess(album)) continue;

        const photos = [];

        try {

            for (

                let offset = 0;

                ;

                offset += PAGE_SIZE

            ) {

                if (!active()) return;

                const page = check(

                    await db
                        .from('studio_photos')
                        .select('*')
                        .eq('album_id', album.id)
                        .order('path', {
                            ascending: true
                        })
                        .range(
                            offset,
                            offset + PAGE_SIZE - 1
                        )

                ) || [];

                if (!active()) return;

                photos.push(

                    ...page.filter(
                        photo => validMediaPath(photo, album)
                    )
                );

                if (page.length < PAGE_SIZE) {
                    break;
                }
            }

        } catch (error) {

            report(error);

            if (!active()) return;

            const failedAlbum = element(
                'section',
                'panel album s7-album'
            );

            failedAlbum.append(

                element(
                    'h2',
                    '',
                    album.title || 'Coleção'
                ),

                element(
                    'p',
                    '',
                    'Não foi possível carregar os arquivos desta coleção.'
                )
            );

            list.append(failedAlbum);

            continue;
        }

        if (!canAccess(album)) continue;

        const selected = new Set();

        const photoCards = [];

        let busy = false;

        let publishing = false;

        let editingIntro = false;

        let currentFilter = 'all';

        let publishButton = null;

        let introButton = null;

        let deleteAlbumButton = null;

        let introIndicator = null;

        function locked() {

            return busy ||

                publishing ||

                editingIntro ||

                !canAccess(album);
        }

        // ==========================================
        // 11. ESTRUTURA DO ÁLBUM
        // ==========================================

        const section = element(
            'section',
            'panel album s7-album'
        );

        section.dataset.albumId = album.id;

        const albumHeader = element(
            'div',
            's7-album-header'
        );

        const albumIdentity = element(
            'div',
            's7-album-identity'
        );

        const folderIcon = element(
            'div',
            's7-folder-icon'
        );

        folderIcon.append(icon('folder', 25));

        const albumInfo = element(
            'div',
            's7-album-info'
        );

        const albumTitle = element(
            'h2',
            '',
            album.title || 'Minha coleção'
        );

        const metadata = element(
            'div',
            's7-album-meta'
        );

        const videoTotal = photos.filter(isVideo).length;

        const photoTotal = photos.length - videoTotal;

        metadata.append(

            element(
                'span',
                '',
                `${photoTotal} ${photoTotal === 1 ? 'foto' : 'fotos'} · ` +
                `${videoTotal} ${videoTotal === 1 ? 'vídeo' : 'vídeos'}`
            )
        );

        const date = formatDate(

            album.published_at || album.created_at

        );

        if (date) {

            metadata.append(

                element('span', 's7-meta-dot'),

                element('span', '', date)

            );
        }

        albumInfo.append(
            albumTitle,
            metadata
        );

        // ==========================================
        // 12. IDENTIFICAÇÃO DO CLIENTE
        // ==========================================

        if (admin) {

            const client = clients.find(

                item => item.id === album.client_id

            );

            albumInfo.append(

                element(
                    'p',
                    's7-client-name',
                    `Cliente: ${client?.name || 'Não identificado'}`
                )
            );
        }

        // ==========================================
        // 13. DISPONIBILIDADE
        // ==========================================

        const expirationState = getAlbumState(album);

        const expirationBox = element(
            'div',
            's7-album-expiration'
        );

        expirationBox.dataset.s7Expiration = album.id;

        expirationBox.dataset.state = expirationState.key;

        const expirationLabel = element(
            'strong',
            's7-expiration-label',
            expirationState.label
        );

        expirationBox.append(expirationLabel);

        if (album.expires_at) {

            const expirationDate = element(
                'span',
                's7-expiration-date',
                `Disponível até ${formatExpirationDate(album.expires_at)}`
            );

            const expirationTrack = element(
                'div',
                's7-expiration-track'
            );

            const expirationFill = element(
                'div',
                's7-expiration-fill'
            );

            const percentage = Math.min(

                100,

                Math.max(
                    0,
                    Number(expirationState.percent) || 0
                )
            );

            expirationFill.style.width =
                `${percentage}%`;

            expirationTrack.append(expirationFill);

            expirationBox.append(
                expirationDate,
                expirationTrack
            );

            if (

                !admin &&

                expirationState.key === 'warning'

            ) {

                expirationBox.append(

                    element(
                        'span',
                        's7-expiration-date',
                        'Faça o download antes do vencimento.'
                    )
                );
            }

        } else if (

            admin &&

            !album.published_at &&

            !isCleaning(album)

        ) {

            expirationBox.append(

                element(
                    'span',
                    's7-expiration-date',
                    'Publique para iniciar o prazo de 15 dias.'
                )
            );
        }

        if (admin || album.expires_at) {

            albumInfo.append(expirationBox);
        }

        // ==========================================
        // 14. INDICADOR DE ABERTURA PERSONALIZADA
        // ==========================================

        if (admin) {

            introIndicator = element(
                'div',
                's7-intro-indicator'
            );

            introIndicator.append(

                icon('cinema', 13),

                element(
                    'span',
                    '',
                    'Abertura personalizada ativa'
                )
            );

            introIndicator.hidden =
                !album.intro_enabled;

            albumInfo.append(introIndicator);
        }

        albumIdentity.append(
            folderIcon,
            albumInfo
        );

        // ==========================================
        // 15. PROGRESSO DOS DOWNLOADS
        // ==========================================

        const progress = element(
            'div',
            's7-download-progress'
        );

        progress.hidden = true;

        const progressInfo = element(
            'div',
            's7-progress-info'
        );

        const progressLabel = element(
            'span',
            '',
            'Preparando arquivos'
        );

        const progressPercent = element(
            'strong',
            '',
            '0%'
        );

        progressInfo.append(
            progressLabel,
            progressPercent
        );

        const progressTrack = element(
            'div',
            's7-progress-track'
        );

        const progressFill = element(
            'div',
            's7-progress-fill'
        );

        progressTrack.append(progressFill);

        progress.append(
            progressInfo,
            progressTrack
        );

        progress.setAttribute(
            'role',
            'progressbar'
        );

        progress.setAttribute(
            'aria-label',
            'Preparando download'
        );

        progress.setAttribute('aria-valuemin', '0');
        progress.setAttribute('aria-valuemax', '100');

        function updateProgress(value, message) {

            const percent = Math.min(

                100,

                Math.max(
                    0,
                    Math.round(value)
                )
            );

            progress.hidden = false;

            progressLabel.textContent = message;

            progressPercent.textContent =
                `${percent}%`;

            progressFill.style.width =
                `${percent}%`;

            progress.setAttribute(
                'aria-valuenow',
                String(percent)
            );
        }

        // ==========================================
        // 16. DOWNLOAD MÚLTIPLO EM ZIP
        // ==========================================

        async function downloadCollection(indices) {

            if (locked() || !indices.length) return;

            busy = true;

            syncSelection();

            try {

                requireAccess(album);

                const zip = new JSZip();

                const usedNames = new Set();

                let totalBytes = 0;

                updateProgress(
                    0,
                    'Preparando seus arquivos'
                );

                for (

                    const [position, index]

                    of indices.entries()

                ) {

                    requireAccess(album);

                    const photo = photos[index];

                    if (!validMediaPath(photo, album)) {

                        throw new Error(
                            'Um dos arquivos está indisponível.'
                        );
                    }

                    const blob = check(

                        await bucket.download(photo.path)

                    );

                    requireAccess(album);

                    totalBytes += blob.size;

                    if (totalBytes > MAX_ZIP_SIZE) {

                        throw new Error(
                            'O lote ultrapassa 200 MB. Selecione menos arquivos por vez.'
                        );
                    }

                    // Preserva o nome definido no upload.

                    const originalName =
                        safeFilename(photo.filename);

                    let filename = originalName;

                    let duplicate = 1;

                    while (usedNames.has(filename.toLowerCase())) {

                        const dot = originalName.lastIndexOf('.');

                        const base = dot > 0
                            ? originalName.slice(0, dot)
                            : originalName;

                        const extension = dot > 0
                            ? originalName.slice(dot)
                            : '';

                        filename =
                            `${base}_${duplicate++}${extension}`;
                    }

                    usedNames.add(filename.toLowerCase());

                    zip.file(filename, blob);

                    updateProgress(

                        (position + 1) /
                        indices.length * 85,

                        `Preparando ${position + 1} de ${indices.length} arquivos`

                    );
                }

                requireAccess(album);

                const blob = await zip.generateAsync(

                    {

                        type: 'blob',

                        compression: 'STORE'

                    },

                    metadata => {

                        if (!canAccess(album)) return;

                        updateProgress(

                            85 + metadata.percent * .15,

                            'Finalizando download'

                        );
                    }
                );

                requireAccess(album);

                saveFile(

                    blob,

                    safeFilename(album.title) + '.zip'

                );

                if (active()) {

                    status(
                        'Download preparado com sucesso.',
                        'success'
                    );
                }

            } catch (error) {

                report(error);

            } finally {

                busy = false;

                progress.hidden = true;

                if (active()) {
                    syncSelection();
                }
            }
        }

        // ==========================================
        // 17. BAIXAR ÁLBUM
        // ==========================================

        const downloadAllButton = createButton({

            label: 'Baixar álbum',

            iconName: 'download',

            className: 's7-primary',

            action: () => downloadCollection(

                photos.map((_, index) => index)

            )
        });

        const albumActions = element(
            'div',
            's7-album-actions'
        );

        // ==========================================
        // 18. PERSONALIZAR ABERTURA
        // ==========================================

        function updateIntroInterface() {

            if (!introButton) return;

            const enabled =
                Boolean(album.intro_enabled);

            setButtonLabel(

                introButton,

                enabled

                    ? 'Editar abertura'

                    : 'Personalizar abertura'

            );

            introButton.classList.toggle(
                'is-configured',
                enabled
            );

            if (introIndicator) {

                introIndicator.hidden = !enabled;
            }
        }

        if (

            admin &&

            !isExpired(album) &&

            !isCleaning(album)

        ) {

            introButton = createButton({

                label: album.intro_enabled

                    ? 'Editar abertura'

                    : 'Personalizar abertura',

                iconName: 'cinema',

                className: 's7-intro-button',

                action: async () => {

                    if (locked()) return;

                    if (isExpired(album)) return;

                    editingIntro = true;

                    syncSelection();

                    try {

                        requireAccess(album);

                        await openStudioIntroEditor({

                            db,

                            album,

                            status: (message, type) => {

                                if (active()) {
                                    status(message, type);
                                }
                            },

                            onSaved: updatedAlbum => {

                                Object.assign(
                                    album,
                                    updatedAlbum
                                );

                                if (!active()) return;

                                updateIntroInterface();
                            }
                        });

                    } catch (error) {

                        report(error);

                    } finally {

                        editingIntro = false;

                        if (active()) {

                            updateIntroInterface();

                            syncSelection();
                        }
                    }
                }
            });

            updateIntroInterface();

            albumActions.append(introButton);
        }

        // ==========================================
        // 19. PUBLICAR COLEÇÃO
        // ==========================================

        if (

            admin &&

            !album.published_at &&

            !album.expires_at &&

            !isCleaning(album) &&

            typeof onPublishAlbum === 'function'

        ) {

            publishButton = createButton({

                label: 'Publicar coleção',

                iconName: 'publish',

                className: 's7-publish-button',

                action: async () => {

                    if (

                        locked() ||

                        publishButton.disabled

                    ) return;

                    publishing = true;

                    setButtonLabel(
                        publishButton,
                        'Publicando...'
                    );

                    syncSelection();

                    try {

                        const published =
                            await onPublishAlbum(album.id);

                        if (published === true ||
                            published?.success === true) {

                            publishButton.remove();
                        }

                    } catch (error) {

                        report(error);

                    } finally {

                        publishing = false;

                        setButtonLabel(
                            publishButton,
                            'Publicar coleção'
                        );

                        if (active()) {
                            syncSelection();
                        }
                    }
                }
            });

            publishButton.disabled = !photos.length;

            albumActions.append(publishButton);
        }

        // ==========================================
        // 20. EXCLUIR COLEÇÃO
        // ==========================================

        if (

            admin &&

            typeof onDeleteAlbum === 'function'

        ) {

            deleteAlbumButton = createButton({

                label: 'Excluir coleção',

                iconName: 'trash',

                className: 's7-delete-selected',

                action: async () => {

                    if (locked()) return;

                    const confirmed = window.confirm(

                        `Solicitar exclusão da coleção "${album.title}"?\n\n` +

                        'O servidor verificará a operação antes de qualquer exclusão.'

                    );

                    if (!confirmed) return;

                    busy = true;

                    syncSelection();

                    setButtonLabel(
                        deleteAlbumButton,
                        'Processando...'
                    );

                    try {

                        const result =
                            await onDeleteAlbum(album.id);

                        if (result?.cancelled) return;

                        if (result?.success === false) {

                            throw new Error(

                                result.error ||

                                'Não foi possível concluir a operação.'

                            );
                        }

                        if (result?.dry_run === true) {

                            if (active()) {

                                status(

                                    'Simulação concluída. Nenhum arquivo foi excluído.',

                                    'success'

                                );
                            }

                            return;
                        }

                        if (result?.success === true &&
                            result.dry_run === false) {

                            if (active()) {

                                await renderStudioGallery({

                                    db,

                                    albums: albums.filter(
                                        item => item.id !== album.id
                                    ),

                                    clients,

                                    admin,

                                    list,

                                    status,

                                    getAlbumState,

                                    formatExpirationDate,

                                    onPublishAlbum,

                                    onDeleteAlbum,

                                    onDeleteMedia

                                });
                            }
                        }

                    } catch (error) {

                        report(error);

                    } finally {

                        busy = false;

                        setButtonLabel(
                            deleteAlbumButton,
                            'Excluir coleção'
                        );

                        if (active()) {
                            syncSelection();
                        }
                    }
                }
            });
        }

        albumActions.append(downloadAllButton);

        if (deleteAlbumButton) {

            albumActions.append(deleteAlbumButton);
        }

        albumHeader.append(
            albumIdentity,
            albumActions
        );

        // ==========================================
        // 21. BARRA DE SELEÇÃO
        // ==========================================

        const toolbar = element(
            'div',
            's7-tools s7-selection-toolbar'
        );

        const toolbarLeft = element(
            'div',
            's7-toolbar-left'
        );

        const toolbarRight = element(
            'div',
            's7-toolbar-right'
        );

        const count = element(
            'span',
            's7-selection-count'
        );

        count.setAttribute(
            'aria-live',
            'polite'
        );

        const selectAllButton = createButton({

            label: 'Selecionar todos',

            iconName: 'checkAll',

            className: 's7-ghost',

            action: () => {

                if (locked()) return;

                photos.forEach(

                    (_, index) => selected.add(index)

                );

                syncSelection();
            }
        });

        const clearButton = createButton({

            label: 'Limpar seleção',

            iconName: 'close',

            className: 's7-ghost',

            action: () => {

                if (locked()) return;

                selected.clear();

                syncSelection();
            }
        });

        const downloadSelectedButton = createButton({

            label: 'Baixar selecionados',

            iconName: 'download',

            className: 's7-secondary',

            action: () => downloadCollection(

                [...selected].sort((a, b) => a - b)

            )
        });

        // ==========================================
        // 22. EXCLUSÃO DE MÍDIAS SELECIONADAS
        // ==========================================

        const deleteSelectedButton = createButton({

            label: 'Excluir do álbum',

            iconName: 'trash',

            className: 's7-delete-selected',

            action: async () => {

                if (

                    !admin ||

                    locked() ||

                    !selected.size ||

                    typeof onDeleteMedia !== 'function'

                ) return;

                const selectedMedia = [...selected]

                    .sort((a, b) => a - b)

                    .map(index => photos[index])

                    .filter(Boolean);

                if (!selectedMedia.length) return;

                if (

                    selectedMedia.some(media =>

                        !media.id ||

                        !validMediaPath(media, album)

                    )

                ) {

                    report(

                        new Error(
                            'Um dos arquivos não possui identificação válida.'
                        )
                    );

                    return;
                }

                const confirmed = window.confirm(

                    `Solicitar exclusão de ${selectedMedia.length} arquivo(s) ` +

                    `da coleção "${album.title}"?\n\n` +

                    'O álbum e o cliente serão preservados.\n\n' +

                    'A operação será verificada pelo servidor.'

                );

                if (!confirmed) return;

                busy = true;

                syncSelection();

                try {

                    const result = await onDeleteMedia({

                        albumId: album.id,

                        mediaIds: selectedMedia.map(

                            media => media.id

                        )
                    });

                    if (result?.cancelled) return;

                    if (result?.success === false) {

                        throw new Error(

                            result.error ||

                            'Não foi possível excluir os arquivos.'

                        );
                    }

                    if (result?.dry_run === true) {

                        if (active()) {

                            status(

                                'Simulação concluída. Nenhum arquivo foi excluído.',

                                'success'

                            );
                        }

                        return;
                    }

                    if (

                        result?.success === true &&

                        result.dry_run === false

                    ) {

                        selected.clear();

                        if (active()) {

                            status(

                                'Operação concluída. Atualizando a galeria.',

                                'success'

                            );

                            await renderStudioGallery({

                                db,

                                albums,

                                clients,

                                admin,

                                list,

                                status,

                                getAlbumState,

                                formatExpirationDate,

                                onPublishAlbum,

                                onDeleteAlbum,

                                onDeleteMedia

                            });
                        }
                    }

                } catch (error) {

                    report(error);

                } finally {

                    busy = false;

                    if (active()) {

                        syncSelection();
                    }
                }
            }
        });

        deleteSelectedButton.hidden = true;

        deleteSelectedButton.disabled = true;

        toolbarLeft.append(
            selectAllButton,
            clearButton
        );

        toolbarRight.append(
            count,
            downloadSelectedButton
        );

        if (admin) {

            toolbarRight.append(deleteSelectedButton);
        }

        toolbar.append(
            toolbarLeft,
            toolbarRight
        );

        // ==========================================
        // 23. ATUALIZAR SELEÇÃO
        // ==========================================

        function syncSelection() {

            const isLocked = locked();

            count.textContent = selected.size

                ? `${selected.size} de ${photos.length} selecionados`

                : `${photos.length} ${photos.length === 1 ? 'arquivo' : 'arquivos'}`;

            downloadSelectedButton.disabled =

                isLocked || !selected.size;

            downloadAllButton.disabled =

                isLocked || !photos.length;

            selectAllButton.disabled =

                isLocked ||

                !photos.length ||

                selected.size === photos.length;

            clearButton.hidden = !selected.size;

            clearButton.disabled = isLocked;

            deleteSelectedButton.hidden =

                !admin || !selected.size;

            deleteSelectedButton.disabled =

                isLocked ||

                !admin ||

                !selected.size ||

                typeof onDeleteMedia !== 'function';

            setButtonLabel(

                deleteSelectedButton,

                busy

                    ? 'Processando...'

                    : `Excluir do álbum (${selected.size})`

            );

            if (publishButton) {

                publishButton.disabled =

                    isLocked || !photos.length;
            }

            if (introButton) {

                introButton.disabled =

                    isLocked || isExpired(album);
            }

            if (deleteAlbumButton) {

                deleteAlbumButton.disabled = isLocked;
            }

            photoCards.forEach(

                ({ card, checkbox }, index) => {

                    const checked = selected.has(index);

                    checkbox.checked = checked;

                    checkbox.disabled = isLocked;

                    card.classList.toggle(

                        'is-selected',

                        checked

                    );
                }
            );

            updatePreviewSelection();
        }

        // ==========================================
        // 24. GRID DE MÍDIAS
        // ==========================================

        const grid = element(
            'div',
            'photos s7-photo-grid'
        );

        section.append(
            albumHeader,
            toolbar,
            progress,
            grid
        );

        list.append(section);

        // ==========================================
        // 25. VISUALIZADOR
        // ==========================================

        const preview = element(
            'dialog',
            's7-preview'
        );

        preview.setAttribute(

            'aria-label',

            'Visualizador de fotografias e vídeos'

        );

        const previewHeader = element(
            'div',
            's7-preview-header'
        );

        const previewIdentity = element(
            'div',
            's7-preview-identity'
        );

        const previewLogo = element(
            'span',
            's7-preview-logo',
            'S7.'
        );

        const previewInfo = element(
            'div',
            's7-preview-info'
        );

        const previewFilename = element(
            'strong',
            's7-preview-filename'
        );

        const previewCounter = element(
            'small',
            's7-preview-counter'
        );

        previewInfo.append(
            previewFilename,
            previewCounter
        );

        previewIdentity.append(
            previewLogo,
            previewInfo
        );

        const previewActions = element(
            'div',
            's7-preview-actions'
        );

        // ==========================================
        // 26. VISUALIZADOR DE FOTOGRAFIAS
        // ==========================================

        const previewImage = element(
            'img',
            's7-preview-image'
        );

        previewImage.hidden = true;

        previewImage.decoding = 'async';

        previewImage.draggable = false;

        // ==========================================
        // 27. PLAYER DE VÍDEOS
        // ==========================================

        const previewVideo = element(
            'video',
            's7-preview-video'
        );

        previewVideo.controls = true;

        previewVideo.playsInline = true;

        previewVideo.preload = 'metadata';

        previewVideo.hidden = true;

        function resetVideo() {

            previewVideo.onloadedmetadata = null;

            previewVideo.onerror = null;

            previewVideo.pause();

            previewVideo.removeAttribute('src');

            previewVideo.load();

            previewVideo.hidden = true;
        }

        function resetImage() {

            previewImage.onload = null;

            previewImage.onerror = null;

            previewImage.removeAttribute('src');

            previewImage.hidden = true;
        }

        // ==========================================
        // 28. ÁREA DE VISUALIZAÇÃO
        // ==========================================

        const previewStage = element(
            'div',
            's7-stage'
        );

        const previewLoader = element(
            'div',
            's7-preview-loader'
        );

        const loaderText = element(
            'span',
            '',
            'Carregando mídia'
        );

        previewLoader.append(

            icon('loader', 30),

            loaderText

        );

        previewLoader.hidden = true;

        let currentIndex = 0;

        let previewVersion = 0;

        let previewTimer = null;

        // ==========================================
        // 29. ABRIR FOTOGRAFIA OU VÍDEO
        // ==========================================

        async function showPhoto(index) {

            if (

                !photos.length ||

                locked()

            ) return;

            currentIndex =

                (index + photos.length) % photos.length;

            const version = ++previewVersion;

            const photo = photos[currentIndex];

            clearTimeout(previewTimer);

            resetVideo();

            resetImage();

            previewFilename.textContent =

                photo.filename || 'Mídia';

            previewCounter.textContent =

                `${currentIndex + 1} de ${photos.length}`;

            previewLoader.hidden = false;

            loaderText.textContent =

                'Carregando mídia';

            if (!preview.open) {

                preview.showModal();
            }

            updatePreviewSelection();

            const previewActive = () =>

                version === previewVersion &&

                preview.open &&

                canAccess(album);

            previewTimer = setTimeout(() => {

                if (!previewActive()) return;

                if (!previewLoader.hidden) {

                    loaderText.textContent =

                        'O carregamento está demorando. Você pode tentar baixar o arquivo.';

                }

            }, 15000);

            try {

                requireAccess(album);

                if (!validMediaPath(photo, album)) {

                    throw new Error(
                        'Arquivo inválido.'
                    );
                }

                const signed = check(

                    await bucket.createSignedUrl(

                        photo.path,

                        signedUrlLifetime(album, admin)

                    )
                );

                if (!previewActive()) return;

                if (!signed?.signedUrl) {

                    throw new Error(
                        'Link da mídia indisponível.'
                    );
                }

                if (isVideo(photo)) {

                    previewVideo.hidden = false;

                    previewVideo.onloadedmetadata = () => {

                        if (!previewActive()) return;

                        clearTimeout(previewTimer);

                        previewLoader.hidden = true;
                    };

                    previewVideo.onerror = () => {

                        if (!previewActive()) return;

                        clearTimeout(previewTimer);

                        previewVideo.hidden = true;

                        previewLoader.hidden = false;

                        loaderText.textContent =

                            'Vídeo incompatível ou indisponível. Utilize o download.';
                    };

                    previewVideo.src = signed.signedUrl;

                    return;
                }

                previewImage.onload = () => {

                    if (!previewActive()) return;

                    clearTimeout(previewTimer);

                    previewLoader.hidden = true;

                    previewImage.hidden = false;
                };

                previewImage.onerror = () => {

                    if (!previewActive()) return;

                    clearTimeout(previewTimer);

                    previewImage.hidden = true;

                    previewLoader.hidden = false;

                    loaderText.textContent =

                        'Não foi possível visualizar esta fotografia.';
                };

                previewImage.alt =

                    photo.filename || 'Fotografia S7 Studio';

                previewImage.src = signed.signedUrl;

            } catch (error) {

                if (

                    version !== previewVersion ||

                    !preview.open

                ) return;

                clearTimeout(previewTimer);

                previewLoader.hidden = false;

                loaderText.textContent =

                    'Mídia indisponível';

                report(error);
            }
        }

        // ==========================================
        // 30. DOWNLOAD INDIVIDUAL
        // ==========================================

        async function handleDownload(photo, button) {

            if (

                button.disabled ||

                locked()

            ) return;

            button.disabled = true;

            button.classList.add('is-loading');

            try {

                await downloadPhoto(
                    photo,
                    album
                );

            } catch (error) {

                report(error);

            } finally {

                button.disabled = locked();

                button.classList.remove('is-loading');
            }
        }

        // ==========================================
        // 31. BOTÕES DO VISUALIZADOR
        // ==========================================

        const previewDownload = createButton({

            label: 'Baixar mídia',

            iconName: 'download',

            className: 's7-preview-button',

            iconOnly: true,

            action: () => handleDownload(

                photos[currentIndex],

                previewDownload

            )
        });

        const previewSelect = createButton({

            label: 'Selecionar mídia',

            iconName: 'check',

            className: 's7-preview-button',

            iconOnly: true,

            action: () => {

                if (locked()) return;

                if (selected.has(currentIndex)) {

                    selected.delete(currentIndex);

                } else {

                    selected.add(currentIndex);
                }

                syncSelection();
            }
        });

        function updatePreviewSelection() {

            const checked =
                selected.has(currentIndex);

            previewSelect.classList.toggle(

                'is-active',

                checked

            );

            previewSelect.setAttribute(

                'aria-pressed',

                String(checked)

            );

            previewSelect.disabled = locked();

            setButtonLabel(

                previewSelect,

                checked

                    ? 'Remover da seleção'

                    : 'Selecionar mídia'

            );
        }

        const closePreview = createButton({

            label: 'Fechar visualizador',

            iconName: 'close',

            className: 's7-preview-button',

            iconOnly: true,

            action: () => preview.close()

        });

        // ==========================================
        // 32. NAVEGAÇÃO ENTRE MÍDIAS
        // ==========================================

        function matchesFilter(photo) {

            if (currentFilter === 'all') {

                return true;
            }

            if (currentFilter === 'video') {

                return isVideo(photo);
            }

            return !isVideo(photo);
        }

        function navigateMedia(direction) {

            if (!photos.length || locked()) return;

            for (

                let step = 1;

                step <= photos.length;

                step++

            ) {

                const index = (

                    currentIndex +

                    direction * step +

                    photos.length * 2

                ) % photos.length;

                if (matchesFilter(photos[index])) {

                    if (index !== currentIndex) {

                        showPhoto(index);
                    }

                    return;
                }
            }
        }

        const previousButton = createButton({

            label: 'Mídia anterior',

            iconName: 'left',

            className: 's7-navigation s7-prev',

            iconOnly: true,

            action: () => navigateMedia(-1)

        });

        const nextButton = createButton({

            label: 'Próxima mídia',

            iconName: 'right',

            className: 's7-navigation s7-next',

            iconOnly: true,

            action: () => navigateMedia(1)

        });

        previousButton.hidden = photos.length <= 1;

        nextButton.hidden = photos.length <= 1;

        previewActions.append(
            previewSelect,
            previewDownload,
            closePreview
        );

        previewHeader.append(
            previewIdentity,
            previewActions
        );

        previewStage.append(
            previousButton,
            previewLoader,
            previewImage,
            previewVideo,
            nextButton
        );

        const previewFooter = element(
            'div',
            's7-preview-footer'
        );

        previewFooter.append(

            document.createTextNode('Audiovisual por '),

            element(
                'strong',
                '',
                'Sarah Oliveira'
            )
        );

        preview.append(
            previewHeader,
            previewStage,
            previewFooter
        );

        section.append(preview);

        // ==========================================
        // 33. NAVEGAÇÃO PELO TECLADO
        // ==========================================

        preview.addEventListener('keydown', event => {

            if (

                event.target === previewVideo ||

                event.altKey ||

                event.ctrlKey ||

                event.metaKey

            ) return;

            if (event.key === 'ArrowLeft') {

                event.preventDefault();

                navigateMedia(-1);
            }

            if (event.key === 'ArrowRight') {

                event.preventDefault();

                navigateMedia(1);
            }
        });

        // ==========================================
        // 34. FECHAR VISUALIZADOR
        // ==========================================

        preview.addEventListener('close', () => {

            if (preview.open) return;

            previewVersion++;

            clearTimeout(previewTimer);

            resetVideo();

            resetImage();

            previewLoader.hidden = true;
        });

        // ==========================================
        // 35. NAVEGAÇÃO POR TOQUE
        // ==========================================

        let touchStartX = 0;

        let touchStartY = 0;

        let touchActive = false;

        previewStage.addEventListener(

            'touchstart',

            event => {

                touchActive = false;

                if (

                    !previewVideo.hidden ||

                    event.touches.length !== 1 ||

                    event.target.closest('button')

                ) return;

                touchStartX =

                    event.changedTouches[0].clientX;

                touchStartY =

                    event.changedTouches[0].clientY;

                touchActive = true;
            },

            { passive: true }
        );

        previewStage.addEventListener(

            'touchend',

            event => {

                if (

                    !touchActive ||

                    !previewVideo.hidden

                ) return;

                touchActive = false;

                const distanceX =

                    event.changedTouches[0].clientX -

                    touchStartX;

                const distanceY =

                    event.changedTouches[0].clientY -

                    touchStartY;

                if (

                    Math.abs(distanceX) < 60 ||

                    Math.abs(distanceX) < Math.abs(distanceY)

                ) return;

                navigateMedia(

                    distanceX < 0 ? 1 : -1

                );
            },

            { passive: true }
        );

        previewStage.addEventListener(

            'touchcancel',

            () => {

                touchActive = false;
            },

            { passive: true }
        );

        // ==========================================
        // 36. COLEÇÃO SEM ARQUIVOS
        // ==========================================

        if (!photos.length) {

            const empty = element(
                'div',
                's7-empty'
            );

            empty.append(

                icon('image', 35),

                element(
                    'h3',
                    '',
                    'Coleção em preparação'
                ),

                element(
                    'p',
                    '',
                    'Nenhuma mídia disponível.'
                )
            );

            grid.append(empty);
        }

        // ==========================================
        // 37. CARTÕES DE FOTOGRAFIAS E VÍDEOS
        // ==========================================

        const thumbnails = [];

        for (const [index, photo] of photos.entries()) {

            if (!active()) return;

            const card = element(
                'article',
                'photo s7-photo'
            );

            card.dataset.mediaType =

                isVideo(photo) ? 'video' : 'photo';

            if (photo.id) {

                card.dataset.mediaId = photo.id;
            }

            const media = element(
                'div',
                's7-photo-media'
            );

            const openButton = createButton({

                label: `Visualizar ${photo.filename || 'mídia'}`,

                className: 's7-thumb',

                iconOnly: true,

                action: () => showPhoto(index)

            });

            const placeholder = element(
                'div',
                's7-image-placeholder'
            );

            // ======================================
            // MINIATURA DE VÍDEO
            // ======================================

            if (isVideo(photo)) {

                card.classList.add('s7-video-card');

                placeholder.append(

                    icon('play', 44),

                    element(
                        'span',
                        's7-video-label',
                        'VÍDEO'
                    )
                );

                openButton.append(placeholder);

            } else {

                // ==================================
                // MINIATURA DE FOTOGRAFIA
                // ==================================

                const image = element(
                    'img',
                    's7-photo-image'
                );

                image.loading = 'lazy';

                image.decoding = 'async';

                image.draggable = false;

                image.alt =

                    photo.filename || 'Fotografia S7 Studio';

                placeholder.append(icon('image', 32));

                openButton.append(
                    placeholder,
                    image
                );

                thumbnails.push({

                    photo,

                    image,

                    placeholder,

                    card

                });
            }

            // ======================================
            // 38. SELEÇÃO CIRCULAR
            // ======================================

            const selectLabel = element(
                'label',
                's7-photo-select'
            );

            const checkbox = element('input');

            checkbox.type = 'checkbox';

            checkbox.setAttribute(

                'aria-label',

                `Selecionar ${photo.filename || 'mídia'}`

            );

            const checkmark = element(
                'span',
                's7-checkmark'
            );

            checkmark.append(icon('check', 15));

            selectLabel.append(
                checkbox,
                checkmark
            );

            checkbox.addEventListener('change', () => {

                if (locked()) {

                    checkbox.checked =
                        selected.has(index);

                    return;
                }

                if (checkbox.checked) {

                    selected.add(index);

                } else {

                    selected.delete(index);
                }

                syncSelection();
            });

            // ======================================
            // 39. AMPLIAR MÍDIA
            // ======================================

            const expandButton = createButton({

                label: 'Ampliar mídia',

                iconName: 'expand',

                className: 's7-expand',

                iconOnly: true,

                action: () => showPhoto(index)

            });

            media.append(
                openButton,
                selectLabel,
                expandButton
            );

            // ======================================
            // 40. INFORMAÇÕES DO ARQUIVO
            // ======================================

            const footer = element(
                'div',
                's7-photo-footer'
            );

            const filename = element(
                'div',
                's7-photo-filename'
            );

            filename.append(

                element(
                    'strong',
                    '',
                    photo.filename || 'Mídia'
                ),

                element(
                    'small',
                    '',
                    isVideo(photo)

                        ? 'Vídeo · Qualidade original'

                        : 'Foto · Qualidade original'
                )
            );

            filename.title = photo.filename || '';

            const downloadButton = createButton({

                label: 'Baixar mídia',

                iconName: 'download',

                className: 's7-photo-download',

                iconOnly: true,

                action: () => handleDownload(

                    photo,

                    downloadButton

                )
            });

            footer.append(
                filename,
                downloadButton
            );

            card.append(
                media,
                footer
            );

            grid.append(card);

            photoCards.push({

                card,

                checkbox

            });
        }

        // ==========================================
        // 41. FILTROS DE MÍDIAS
        // ==========================================

        const filters = element(
            'div',
            's7-media-filters'
        );

        filters.setAttribute(
            'role',
            'group'
        );

        filters.setAttribute(
            'aria-label',
            'Filtrar mídias'
        );

        const filterEmpty = element(
            'div',
            's7-empty',
            'Nenhum arquivo encontrado neste filtro.'
        );

        filterEmpty.hidden = true;

        grid.append(filterEmpty);

        const filterOptions = [

            {

                value: 'all',

                label: `Todos (${photos.length})`,

                iconName: 'grid'

            },

            {

                value: 'photo',

                label: `Fotografias (${photoTotal})`,

                iconName: 'image'

            },

            {

                value: 'video',

                label: `Vídeos (${videoTotal})`,

                iconName: 'video'

            }
        ];

        for (const option of filterOptions) {

            const filterButton = createButton({

                label: option.label,

                iconName: option.iconName,

                className: 's7-ghost',

                action: () => {

                    if (locked()) return;

                    currentFilter = option.value;

                    for (const button of filters.children) {

                        button.setAttribute(

                            'aria-pressed',

                            String(button === filterButton)

                        );
                    }

                    let visibleCount = 0;

                    photoCards.forEach(

                        ({ card }, index) => {

                            const visible = matchesFilter(

                                photos[index]

                            );

                            card.hidden = !visible;

                            if (visible) {

                                visibleCount++;
                            }
                        }
                    );

                    filterEmpty.hidden =

                        visibleCount > 0 ||

                        !photos.length;

                    previousButton.hidden =

                        visibleCount <= 1;

                    nextButton.hidden =

                        visibleCount <= 1;
                }
            });

            filterButton.setAttribute(

                'aria-pressed',

                String(option.value === 'all')

            );

            filters.append(filterButton);
        }

        if (photos.length) {

            section.insertBefore(
                filters,
                toolbar
            );
        }

        // ==========================================
        // 42. SINCRONIZAR CONTROLES
        // ==========================================

        syncSelection();

        // ==========================================
        // 43. CARREGAR MINIATURAS PRIVADAS
        // ==========================================

        for (

            let offset = 0;

            offset < thumbnails.length;

            offset += BATCH_SIZE

        ) {

            if (!canAccess(album)) break;

            const batch = thumbnails.slice(

                offset,

                offset + BATCH_SIZE

            );

            const paths = batch.map(

                item => item.photo.path

            );

            try {

                const result = await bucket.createSignedUrls(

                    paths,

                    signedUrlLifetime(album, admin)

                );

                if (!canAccess(album)) break;

                if (result.error) {

                    console.error(

                        'Falha ao carregar miniaturas:',

                        result.error

                    );

                    continue;
                }

                const signedUrls = new Map(

                    (result.data || [])

                        .filter(

                            item =>

                                item.path &&

                                item.signedUrl &&

                                !item.error

                        )

                        .map(

                            item => [

                                item.path,

                                item.signedUrl

                            ]
                        )
                );

                for (const item of batch) {

                    const url = signedUrls.get(

                        item.photo.path

                    );

                    if (!url) continue;

                    item.image.onload = () => {

                        if (!canAccess(album)) return;

                        item.card.classList.add(
                            'is-loaded'
                        );
                    };

                    item.image.onerror = () => {

                        item.card.classList.remove(
                            'is-loaded'
                        );
                    };

                    item.image.src = url;
                }

            } catch (error) {

                console.error(

                    'Erro nas miniaturas:',

                    error

                );

                if (!canAccess(album)) break;
            }
        }
    }
}

// ==================================================
// FIM — S7 STUDIO 4.3
// Audiovisual por Sarah Oliveira
// Desenvolvido por @s7systems
// ==================================================
