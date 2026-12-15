import JSZip from 'jszip';
import './gallery.css';
import { openStudioIntroEditor } from './studio-intro.js';

// ======================================================
// S7 STUDIO — PRIVATE MEDIA GALLERY 5.3
// Audiovisual por Sarah Oliveira
// Desenvolvido por S7 Systems
// ======================================================

const BUCKET = 'studio-private';
const MAX_ZIP_SIZE = 200 * 1024 * 1024;
const SIGNED_URL_DURATION = 3600;
const PAGE_SIZE = 500;
const BATCH_SIZE = 100;
const DAY_MS = 86400000;

const isVideo = media =>
    /\.(mp4|mov|webm)$/i.test(
        media.filename || media.path || ''
    );

// ======================================================
// 01. ÍCONES
// ======================================================

const ICONS = {
    play: '<circle cx="12" cy="12" r="9"/><path d="m10 8 6 4-6 4z"/>',
    folder: '<path d="M3 7V5a2 2 0 0 1 2-2h5l3 3h6a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    download: '<path d="M12 3v12m-5-5 5 5 5-5M4 17v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/>',
    image: '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/>',
    video: '<rect x="3" y="5" width="13" height="14" rx="2"/><path d="m16 10 5-3v10l-5-3"/>',
    check: '<path d="m5 12 4 4L19 6"/>',
    checkAll: '<rect x="3" y="3" width="18" height="18" rx="4"/><path d="m7 12 3 3 7-7"/>',
    close: '<path d="m6 6 12 12M18 6 6 18"/>',
    expand: '<path d="M8 3H3v5M16 3h5v5M21 16v5h-5M3 16v5h5"/>',
    left: '<path d="m15 18-6-6 6-6"/>',
    right: '<path d="m9 18 6-6-6-6"/>',
    grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
    loader: '<path d="M21 12a9 9 0 1 1-9-9"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    warning: '<path d="M12 3 2 21h20L12 3zM12 9v4M12 17h.01"/>',
    publish: '<path d="M12 16V3m-5 5 5-5 5 5M4 16v4h16v-4"/>',
    trash: '<path d="M3 6h18M8 6V3h8v3M5 6l1 15h12l1-15M10 10v7M14 10v7"/>',
    cinema: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m9 9 6 3-6 3zM3 8h18"/>',
    refresh: '<path d="M20 7v5h-5M4 17v-5h5"/><path d="M5 8a8 8 0 0 1 14-2M19 16a8 8 0 0 1-14 2"/>'
};

// ======================================================
// 02. FUNÇÕES AUXILIARES
// ======================================================

function icon(name, size = 20) {
    const svg = document.createElementNS(
        'http://www.w3.org/2000/svg',
        'svg'
    );

    const attributes = {
        viewBox: '0 0 24 24',
        width: size,
        height: size,
        fill: 'none',
        stroke: 'currentColor',
        'stroke-width': '1.7',
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
        'aria-hidden': 'true'
    };

    Object.entries(attributes).forEach(
        ([key, value]) => {
            svg.setAttribute(key, String(value));
        }
    );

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

    button.setAttribute('aria-label', label);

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
    button.setAttribute('aria-label', label);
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
    link.download = safeFilename(filename);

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

    if (!Number.isFinite(date.getTime())) {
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

    if (!Number.isFinite(date.getTime())) {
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

function validMediaPath(media, album) {
    if (
        typeof media?.path !== 'string' ||
        !album?.id ||
        !album?.client_id
    ) {
        return false;
    }

    const prefix = `${album.client_id}/${album.id}/`;

    return (
        media.path.startsWith(prefix) &&
        media.path.length > prefix.length &&
        !media.path.includes('..') &&
        !media.path.includes('\\')
    );
}

// ======================================================
// 03. CORREÇÕES VISUAIS DA GALERIA
// ======================================================

function installGalleryStyles() {
    [
        's7-gallery-v42',
        's7-gallery-v43',
        's7-gallery-v52'
    ].forEach(id => {
        document.getElementById(id)?.remove();
    });

    if (document.getElementById('s7-gallery-v53')) {
        return;
    }

    const style = document.createElement('style');

    style.id = 's7-gallery-v53';

    style.textContent = `
        #albumList {
            display: flex;
            flex-direction: column;
            width: 100%;
            gap: 24px;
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
            width: 100%;
            gap: 16px;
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
            aspect-ratio: 3 / 4;
            min-height: 120px;
            background: #050812;
            overflow: hidden;
        }

        #albumList .s7-thumb {
            position: relative;
            display: block;
            width: 100%;
            height: 100%;
            padding: 0;
            border: 0;
            background: transparent;
            cursor: pointer;
        }

        #albumList .s7-photo-image {
            display: block;
            width: 100%;
            height: 100%;
            object-fit: contain !important;
            object-position: center;
        }

        #albumList .s7-photo.is-loaded
        .s7-photo-image:not([hidden]),

        #albumList .s7-photo-image.is-loaded:not([hidden]) {
            display: block !important;
            opacity: 1 !important;
            visibility: visible !important;
            transform: none !important;
        }

        #albumList .s7-image-placeholder {
            position: absolute;
            inset: 0;
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            gap: 10px;
            padding: 12px;
            color: #8292aa;
            text-align: center;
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
            cursor: pointer;
        }

        #albumList .s7-intro-button.is-configured {
            border-color: rgba(96,182,255,.5);
            background: rgba(7,136,255,.12);
        }

        #albumList .s7-intro-indicator {
            display: inline-flex;
            align-items: center;
            gap: 6px;
            width: fit-content;
            margin-top: 9px;
            padding: 5px 8px;
            border-radius: 6px;
            background: rgba(7,136,255,.08);
            color: #a4c6e8;
            font-size: 10px;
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
            cursor: pointer;
        }

        #albumList .s7-delete-selected:hover:not(:disabled) {
            background: rgba(225,29,72,.24);
        }

        #albumList button:disabled {
            opacity: .45;
            cursor: not-allowed;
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

            #albumList .s7-album-actions,
            #albumList .s7-toolbar-right {
                width: 100%;
                justify-content: flex-start;
            }

            #albumList .s7-album-actions > button {
                flex: 1 1 auto;
                min-height: 42px;
                font-size: 11px;
            }
        }

        @media (max-width: 340px) {
            #albumList .s7-photo-grid > .s7-photo {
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

// ======================================================
// 04. DISPONIBILIDADE DAS COLEÇÕES
// ======================================================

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

    return {
        key: days <= 3 ? 'warning' : 'available',

        label: days === 1
            ? '1 dia restante'
            : `${days} dias restantes`,

        days,

        percent: Math.min(
            100,
            Math.max(0, remaining / (15 * DAY_MS) * 100)
        )
    };
}

function signedUrlLifetime(
    album,
    admin,
    maxSeconds = SIGNED_URL_DURATION
) {
    if (isCleaning(album)) {
        throw new Error(
            'Coleção em processo de exclusão.'
        );
    }

    if (admin) return maxSeconds;

    if (isExpired(album)) {
        throw new Error(
            'O prazo desta coleção terminou.'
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
        throw new Error('Coleção vencida.');
    }

    return Math.min(maxSeconds, remaining);
}

// ======================================================
// 05. ENCERRAR VISUALIZADORES
// ======================================================

function disposePreviews(list) {
    if (!list) return;

    list.querySelectorAll('dialog').forEach(dialog => {
        if (dialog.open) {
            dialog.close();
        }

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
    });

    list.querySelectorAll('.s7-photo-image').forEach(image => {
        image.onload = null;
        image.onerror = null;
        image.removeAttribute('src');
    });
}

export function closeGalleryPreviews(
    list = document.getElementById('albumList')
) {
    if (!list) return;

    list.s7RenderToken = Symbol('closed');

    disposePreviews(list);
}

// ======================================================
// 06. GALERIA PRINCIPAL
// ======================================================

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

    disposePreviews(list);

    list.replaceChildren();

    list.dataset.admin = String(admin);

    const renderToken = Symbol('gallery');

    list.s7RenderToken = renderToken;

    const bucket = db.storage.from(BUCKET);

    const active = () =>
        list.s7RenderToken === renderToken &&
        list.isConnected;

    function report(error) {
        console.error('S7 Studio:', error);

        if (!active()) return;

        status(
            error?.message ||
            'Não foi possível concluir a operação.',
            'error'
        );
    }

    function canAccess(album) {
        return (
            active() &&
            !isCleaning(album) &&
            (admin || !isExpired(album))
        );
    }

    function requireAccess(album) {
        if (!canAccess(album)) {
            throw new Error(
                'Esta coleção não está mais disponível.'
            );
        }
    }

    async function getSignedUrl(media, album) {
        requireAccess(album);

        if (!validMediaPath(media, album)) {
            throw new Error(
                'Caminho de arquivo inválido.'
            );
        }

        const data = check(
            await bucket.createSignedUrl(
                media.path,
                signedUrlLifetime(album, admin)
            )
        );

        requireAccess(album);

        if (!data?.signedUrl) {
            throw new Error(
                'Não foi possível gerar a URL privada.'
            );
        }

        return data.signedUrl;
    }

    async function downloadPhoto(media, album) {
        requireAccess(album);

        if (!validMediaPath(media, album)) {
            throw new Error('Arquivo inválido.');
        }

        const blob = check(
            await bucket.download(media.path)
        );

        requireAccess(album);

        if (!(blob instanceof Blob)) {
            throw new Error(
                'Não foi possível baixar o arquivo.'
            );
        }

        saveFile(blob, media.filename);
    }

    function emptyState(title, description) {
        const empty = element('div', 's7-empty');

        const emptyIcon = element(
            'div',
            's7-empty-icon'
        );

        emptyIcon.append(icon('folder', 34));

        empty.append(
            emptyIcon,
            element('h3', '', title),
            element('p', '', description)
        );

        return empty;
    }

    async function rerender(nextAlbums = albums) {
        if (!active()) return;

        await renderStudioGallery({
            db,
            albums: nextAlbums,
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

    const visibleAlbums = albums.filter(album =>
        admin ||
        (!isExpired(album) && !isCleaning(album))
    );

    if (!visibleAlbums.length) {
        list.append(
            emptyState(
                'Nenhuma coleção disponível',
                admin
                    ? 'Crie uma coleção para começar.'
                    : 'Suas fotografias e vídeos estarão disponíveis em breve.'
            )
        );

        return;
    }

    // ==================================================
    // 07. CARREGAR TODAS AS COLEÇÕES
    // ==================================================

    for (const album of visibleAlbums) {
        if (!active()) return;

        if (isCleaning(album)) {
            if (admin) {
                const section = element(
                    'section',
                    'panel album s7-album'
                );

                section.append(
                    element('h2', '', album.title || 'Coleção'),
                    element(
                        'p',
                        '',
                        'Coleção em processo de exclusão.'
                    )
                );

                list.append(section);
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
                requireAccess(album);

                const page = check(
                    await db
                        .from('studio_photos')
                        .select('*')
                        .eq('album_id', album.id)
                        .order('path', {
                            ascending: true
                        })
                        .order('id', {
                            ascending: true
                        })
                        .range(
                            offset,
                            offset + PAGE_SIZE - 1
                        )
                ) || [];

                if (!canAccess(album)) break;

                for (const media of page) {
                    if (validMediaPath(media, album)) {
                        photos.push(media);
                    } else {
                        console.warn(
                            'S7 Studio: registro com caminho inconsistente.',
                            media.id
                        );
                    }
                }

                if (page.length < PAGE_SIZE) {
                    break;
                }
            }

            photos.sort((a, b) =>
                String(a.filename || '').localeCompare(
                    String(b.filename || ''),
                    'pt-BR',
                    { numeric: true }
                )
            );

        } catch (error) {
            report(error);

            if (!active()) return;

            const failed = element(
                'section',
                'panel album s7-album'
            );

            failed.append(
                element('h2', '', album.title || 'Coleção'),
                emptyState(
                    'Falha ao carregar arquivos',
                    'Verifique a conexão e as permissões do Supabase.'
                ),
                createButton({
                    label: 'Tentar novamente',
                    iconName: 'refresh',
                    action: () => rerender()
                })
            );

            list.append(failed);

            continue;
        }

        if (!canAccess(album)) continue;

        // ==============================================
        // 08. ESTADO DO ÁLBUM
        // ==============================================

        const selected = new Set();
        const photoCards = [];
        const thumbnails = [];
        const filterButtons = [];

        let busy = false;
        let publishing = false;
        let editingIntro = false;
        let currentFilter = 'all';
        let currentIndex = 0;
        let previewVersion = 0;
        let previewTimer = null;

        let publishButton = null;
        let introButton = null;
        let deleteAlbumButton = null;
        let introIndicator = null;

        const client = clients.find(
            item => item.id === album.client_id
        );

        const videoTotal = photos.filter(isVideo).length;
        const photoTotal = photos.length - videoTotal;

        function locked() {
            return (
                busy ||
                publishing ||
                editingIntro ||
                !canAccess(album)
            );
        }

        function matchesFilter(media) {
            if (currentFilter === 'photo') {
                return !isVideo(media);
            }

            if (currentFilter === 'video') {
                return isVideo(media);
            }

            return true;
        }

        // ==============================================
        // 09. ESTRUTURA DA COLEÇÃO
        // ==============================================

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

        albumInfo.append(albumTitle, metadata);

        if (admin) {
            albumInfo.append(
                element(
                    'p',
                    's7-client-name',
                    `Cliente: ${client?.name || 'Não identificado'}`
                )
            );
        }

        // ==============================================
        // 10. VENCIMENTO
        // ==============================================

        const expirationState =
            getAlbumState(album) || defaultAlbumState(album);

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

            expirationFill.style.width = `${
                Math.min(
                    100,
                    Math.max(
                        0,
                        Number(expirationState.percent) || 0
                    )
                )
            }%`;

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

        } else if (admin && !album.published_at) {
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

        // ==============================================
        // 11. ABERTURA CINEMATOGRÁFICA
        // ==============================================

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

            introIndicator.hidden = !album.intro_enabled;

            albumInfo.append(introIndicator);
        }

        albumIdentity.append(
            folderIcon,
            albumInfo
        );

        const albumActions = element(
            'div',
            's7-album-actions'
        );

        function updateIntroInterface() {
            const enabled = Boolean(album.intro_enabled);

            if (introButton) {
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
            }

            if (introIndicator) {
                introIndicator.hidden = !enabled;
            }
        }

        if (admin && !isExpired(album)) {
            introButton = createButton({
                label: album.intro_enabled
                    ? 'Editar abertura'
                    : 'Personalizar abertura',

                iconName: 'cinema',
                className: 's7-intro-button',

                action: async () => {
                    if (locked() || isExpired(album)) return;

                    editingIntro = true;

                    syncSelection();

                    try {
                        requireAccess(album);

                        await openStudioIntroEditor({
                            db,
                            album,
                            client,

                            status: (message, type) => {
                                if (active()) {
                                    status(message, type);
                                }
                            },

                            onSaved: updatedAlbum => {
                                if (updatedAlbum) {
                                    Object.assign(
                                        album,
                                        updatedAlbum
                                    );
                                }

                                if (active()) {
                                    updateIntroInterface();
                                }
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

            albumActions.append(introButton);

            updateIntroInterface();
        }

        // ==============================================
        // 12. PROGRESSO DE DOWNLOAD
        // ==============================================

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

        const progressTrack = element(
            'div',
            's7-progress-track'
        );

        const progressFill = element(
            'div',
            's7-progress-fill'
        );

        progressInfo.append(
            progressLabel,
            progressPercent
        );

        progressTrack.append(progressFill);

        progress.append(
            progressInfo,
            progressTrack
        );

        progress.setAttribute('role', 'progressbar');
        progress.setAttribute('aria-valuemin', '0');
        progress.setAttribute('aria-valuemax', '100');
        progress.setAttribute(
            'aria-label',
            'Preparando download'
        );

        function updateProgress(value, message) {
            const percent = Math.min(
                100,
                Math.max(0, Math.round(value))
            );

            progress.hidden = false;
            progressLabel.textContent = message;
            progressPercent.textContent = `${percent}%`;
            progressFill.style.width = `${percent}%`;

            progress.setAttribute(
                'aria-valuenow',
                String(percent)
            );
        }

        // ==============================================
        // 13. DOWNLOAD EM ZIP
        // ==============================================

        async function downloadCollection(indices) {
            if (locked() || !indices.length) return;

            busy = true;

            syncSelection();

            try {
                const zip = new JSZip();
                const usedNames = new Set();

                let totalBytes = 0;

                updateProgress(
                    0,
                    'Preparando seus arquivos'
                );

                for (const [position, index] of indices.entries()) {
                    requireAccess(album);

                    const media = photos[index];

                    if (!validMediaPath(media, album)) {
                        throw new Error(
                            'Um dos arquivos está indisponível.'
                        );
                    }

                    const blob = check(
                        await bucket.download(media.path)
                    );

                    requireAccess(album);

                    if (!(blob instanceof Blob)) {
                        throw new Error(
                            'Não foi possível baixar uma das mídias.'
                        );
                    }

                    totalBytes += blob.size;

                    if (totalBytes > MAX_ZIP_SIZE) {
                        throw new Error(
                            'O lote ultrapassa 200 MB. Selecione menos arquivos.'
                        );
                    }

                    const originalName = safeFilename(
                        media.filename
                    );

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
                        (position + 1) / indices.length * 85,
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

        const downloadAllButton = createButton({
            label: 'Baixar álbum',
            iconName: 'download',
            className: 's7-primary',

            action: () => downloadCollection(
                photos.map((_, index) => index)
            )
        });

        // ==============================================
        // 14. PUBLICAR COLEÇÃO
        // ==============================================

        if (
            admin &&
            !album.published_at &&
            !album.expires_at &&
            typeof onPublishAlbum === 'function'
        ) {
            publishButton = createButton({
                label: 'Publicar coleção',
                iconName: 'publish',
                className: 's7-publish-button',

                action: async () => {
                    if (locked() || !photos.length) return;

                    publishing = true;

                    setButtonLabel(
                        publishButton,
                        'Publicando...'
                    );

                    syncSelection();

                    try {
                        const result = await onPublishAlbum(
                            album.id
                        );

                        if (
                            result === true ||
                            result?.success === true
                        ) {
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

            albumActions.append(publishButton);
        }

        albumActions.append(downloadAllButton);

        // ==============================================
        // 15. EXCLUSÃO ADMINISTRATIVA DO ÁLBUM
        // ==============================================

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
                        `Excluir a coleção "${album.title}"?\n\n` +
                        'Todos os arquivos desta coleção poderão ser apagados permanentemente.\n\n' +
                        'O cadastro do cliente será preservado.'
                    );

                    if (!confirmed) return;

                    busy = true;

                    syncSelection();

                    setButtonLabel(
                        deleteAlbumButton,
                        'Excluindo...'
                    );

                    try {
                        const result = await onDeleteAlbum(
                            album.id
                        );

                        if (result?.cancelled) return;

                        if (result?.dry_run === true) {
                            throw new Error(
                                'O servidor retornou uma simulação. Nenhum arquivo foi excluído.'
                            );
                        }

                        if (result?.success !== true) {
                            throw new Error(
                                result?.error ||
                                'A exclusão não foi confirmada pelo servidor.'
                            );
                        }

                        if (active()) {
                            status(
                                'Coleção excluída com sucesso.',
                                'success'
                            );

                            await rerender(
                                albums.filter(
                                    item => item.id !== album.id
                                )
                            );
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

            albumActions.append(deleteAlbumButton);
        }

        albumHeader.append(
            albumIdentity,
            albumActions
        );

        // ==============================================
        // 16. BARRA DE SELEÇÃO
        // ==============================================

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

        count.setAttribute('aria-live', 'polite');

        const selectAllButton = createButton({
            label: 'Selecionar todos',
            iconName: 'checkAll',
            className: 's7-ghost',

            action: () => {
                if (locked()) return;

                photos.forEach((_, index) => {
                    selected.add(index);
                });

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

        // ==============================================
        // 17. EXCLUSÃO DAS MÍDIAS SELECIONADAS
        // ==============================================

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
                ) {
                    return;
                }

                const selectedMedia = [...selected]
                    .sort((a, b) => a - b)
                    .map(index => photos[index])
                    .filter(Boolean);

                if (
                    !selectedMedia.length ||
                    selectedMedia.some(media =>
                        !media.id ||
                        !validMediaPath(media, album)
                    )
                ) {
                    report(
                        new Error(
                            'Um dos arquivos possui identificação inválida.'
                        )
                    );

                    return;
                }

                const confirmed = window.confirm(
                    `Excluir permanentemente ${selectedMedia.length} arquivo(s)?\n\n` +
                    `Coleção: ${album.title}\n\n` +
                    'O álbum e o cliente serão preservados.'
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

                    if (result?.dry_run === true) {
                        throw new Error(
                            'O servidor retornou uma simulação. Nenhum arquivo foi excluído.'
                        );
                    }

                    if (result?.success !== true) {
                        throw new Error(
                            result?.error ||
                            'Não foi possível confirmar a exclusão.'
                        );
                    }

                    selected.clear();

                    if (active()) {
                        status(
                            'Arquivos excluídos. Atualizando galeria.',
                            'success'
                        );

                        await rerender();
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

        // ==============================================
        // 18. GRID E FILTROS
        // ==============================================

        const filters = element(
            'div',
            's7-media-filters'
        );

        filters.setAttribute('role', 'group');

        filters.setAttribute(
            'aria-label',
            'Filtrar mídias'
        );

        const grid = element(
            'div',
            'photos s7-photo-grid'
        );

        section.append(
            albumHeader,
            filters,
            toolbar,
            progress,
            grid
        );

        list.append(section);

                // ==============================================
        // 19. VISUALIZADOR DE MÍDIAS
        // ==============================================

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

        const previewStage = element(
            'div',
            's7-stage'
        );

        const previewFooter = element(
            'div',
            's7-preview-footer'
        );

        // ==============================================
        // 20. VISUALIZADOR DE FOTOGRAFIAS
        // ==============================================

        const previewImage = element(
            'img',
            's7-preview-image'
        );

        previewImage.hidden = true;
        previewImage.decoding = 'async';
        previewImage.draggable = false;

        previewImage.style.objectFit = 'contain';
        previewImage.style.maxWidth = '100%';
        previewImage.style.maxHeight = '100%';

        // ==============================================
        // 21. PLAYER DE VÍDEOS
        // ==============================================

        const previewVideo = element(
            'video',
            's7-preview-video'
        );

        previewVideo.controls = true;
        previewVideo.playsInline = true;
        previewVideo.preload = 'metadata';
        previewVideo.hidden = true;

        previewVideo.style.objectFit = 'contain';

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

            previewImage.classList.remove('is-loaded');
        }

        // ==============================================
        // 22. INDICADOR DE CARREGAMENTO
        // ==============================================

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

        // ==============================================
        // 23. DOWNLOAD INDIVIDUAL
        // ==============================================

        async function handleDownload(media, button) {
            if (
                !media ||
                button.disabled ||
                locked()
            ) {
                return;
            }

            button.disabled = true;

            const previousLabel =
                button.getAttribute('aria-label') ||
                'Baixar arquivo';

            setButtonLabel(button, 'Baixando...');

            try {
                await downloadPhoto(media, album);

                if (active()) {
                    status(
                        'Download preparado.',
                        'success'
                    );
                }

            } catch (error) {
                report(error);

            } finally {
                button.disabled = !canAccess(album);

                setButtonLabel(
                    button,
                    previousLabel
                );
            }
        }

        // ==============================================
        // 24. BOTÕES DO VISUALIZADOR
        // ==============================================

        const previewSelectButton = createButton({
            label: 'Selecionar',
            iconName: 'check',
            className: 's7-preview-button',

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

        const previewDownloadButton = createButton({
            label: 'Baixar arquivo',
            iconName: 'download',
            className: 's7-preview-button',

            action: () => handleDownload(
                photos[currentIndex],
                previewDownloadButton
            )
        });

        const previewCloseButton = createButton({
            label: 'Fechar',
            iconName: 'close',
            className: 's7-preview-button',
            iconOnly: true,

            action: () => {
                if (preview.open) {
                    preview.close();
                }
            }
        });

        const previousButton = createButton({
            label: 'Arquivo anterior',
            iconName: 'left',
            className: 's7-navigation s7-prev',
            iconOnly: true,

            action: () => navigateMedia(-1)
        });

        const nextButton = createButton({
            label: 'Próximo arquivo',
            iconName: 'right',
            className: 's7-navigation s7-next',
            iconOnly: true,

            action: () => navigateMedia(1)
        });

        const retryPreviewButton = createButton({
            label: 'Tentar novamente',
            iconName: 'refresh',
            className: 's7-preview-button',

            action: () => showPhoto(currentIndex)
        });

        retryPreviewButton.hidden = true;

        previewActions.append(
            previewSelectButton,
            previewDownloadButton,
            previewCloseButton
        );

        previewHeader.append(
            previewIdentity,
            previewActions
        );

        previewStage.append(
            previewImage,
            previewVideo,
            previewLoader,
            previousButton,
            nextButton
        );

        previewFooter.append(
            element(
                'span',
                '',
                'S7 STUDIO — BEYOND THE MOMENT'
            ),
            retryPreviewButton
        );

        preview.append(
            previewHeader,
            previewStage,
            previewFooter
        );

        section.append(preview);

        // ==============================================
        // 25. ATUALIZAR SELEÇÃO DO VISUALIZADOR
        // ==============================================

        function updatePreviewSelection() {
            const checked = selected.has(currentIndex);

            previewSelectButton.classList.toggle(
                'is-selected',
                checked
            );

            previewSelectButton.setAttribute(
                'aria-pressed',
                String(checked)
            );

            setButtonLabel(
                previewSelectButton,
                checked ? 'Selecionado' : 'Selecionar'
            );

            previewSelectButton.disabled = locked();
            previewDownloadButton.disabled = locked();
        }

        // ==============================================
        // 26. ABRIR FOTO OU VÍDEO
        // ==============================================

        async function showPhoto(index) {
            if (!photos.length || locked()) {
                return;
            }

            currentIndex =
                (index + photos.length) % photos.length;

            const media = photos[currentIndex];
            const version = ++previewVersion;

            clearTimeout(previewTimer);

            resetVideo();
            resetImage();

            retryPreviewButton.hidden = true;

            previewFilename.textContent =
                media.filename || 'Mídia';

            const visibleIndices = photos
                .map((item, position) =>
                    matchesFilter(item)
                        ? position
                        : -1
                )
                .filter(position => position >= 0);

            const visiblePosition =
                visibleIndices.indexOf(currentIndex);

            previewCounter.textContent =
                visiblePosition >= 0
                    ? `${visiblePosition + 1} de ${visibleIndices.length}`
                    : `${currentIndex + 1} de ${photos.length}`;

            previousButton.hidden =
                visibleIndices.length <= 1;

            nextButton.hidden =
                visibleIndices.length <= 1;

            previewLoader.hidden = false;

            loaderText.textContent =
                'Carregando mídia...';

            if (!preview.open) {
                try {
                    preview.showModal();
                } catch (error) {
                    report(error);
                    return;
                }
            }

            updatePreviewSelection();

            const previewActive = () =>
                version === previewVersion &&
                preview.open &&
                canAccess(album);

            function showPreviewError(message) {
                if (!previewActive()) return;

                clearTimeout(previewTimer);

                previewImage.hidden = true;
                previewVideo.hidden = true;
                previewLoader.hidden = false;

                retryPreviewButton.hidden = false;

                loaderText.textContent = message;
            }

            previewTimer = setTimeout(() => {
                if (!previewActive()) return;

                if (!previewLoader.hidden) {
                    loaderText.textContent =
                        'O carregamento está demorando.';

                    retryPreviewButton.hidden = false;
                }
            }, 15000);

            try {
                const signedUrl = await getSignedUrl(
                    media,
                    album
                );

                if (!previewActive()) return;

                // --------------------------------------
                // VÍDEOS
                // --------------------------------------

                if (isVideo(media)) {
                    previewVideo.onloadedmetadata = () => {
                        if (!previewActive()) return;

                        clearTimeout(previewTimer);

                        previewVideo.hidden = false;
                        previewLoader.hidden = true;

                        retryPreviewButton.hidden = true;
                    };

                    previewVideo.onerror = () => {
                        showPreviewError(
                            'Vídeo incompatível ou indisponível. Utilize o download.'
                        );
                    };

                    previewVideo.hidden = false;
                    previewVideo.src = signedUrl;

                    previewVideo.load();

                    return;
                }

                // --------------------------------------
                // FOTOGRAFIAS
                // --------------------------------------

                const showLoaded = () => {
                    if (!previewActive()) return;

                    clearTimeout(previewTimer);

                    previewImage.hidden = false;

                    previewImage.classList.add(
                        'is-loaded'
                    );

                    previewImage.style.opacity = '1';

                    previewImage.style.visibility =
                        'visible';

                    previewLoader.hidden = true;

                    retryPreviewButton.hidden = true;
                };

                previewImage.onload = showLoaded;

                previewImage.onerror = () => {
                    showPreviewError(
                        'Não foi possível visualizar esta fotografia.'
                    );
                };

                previewImage.alt =
                    media.filename || 'Fotografia S7 Studio';

                previewImage.hidden = false;

                previewImage.src = signedUrl;

                if (
                    previewImage.complete &&
                    previewImage.naturalWidth > 0
                ) {
                    showLoaded();
                }

            } catch (error) {
                if (!previewActive()) return;

                showPreviewError(
                    'Não foi possível carregar esta mídia.'
                );

                report(error);
            }
        }

        // ==============================================
        // 27. NAVEGAÇÃO ENTRE ARQUIVOS
        // ==============================================

        function navigateMedia(direction) {
            if (locked() || !photos.length) return;

            const indices = photos
                .map((media, index) =>
                    matchesFilter(media)
                        ? index
                        : -1
                )
                .filter(index => index >= 0);

            if (!indices.length) return;

            const position = indices.indexOf(currentIndex);

            if (position === -1) {
                showPhoto(indices[0]);
                return;
            }

            const nextPosition =
                (
                    position +
                    direction +
                    indices.length
                ) % indices.length;

            showPhoto(indices[nextPosition]);
        }

        // ==============================================
        // 28. TECLADO E GESTOS
        // ==============================================

        preview.addEventListener('keydown', event => {
            if (!preview.open) return;

            const tag = event.target?.tagName;

            if (
                tag === 'VIDEO' ||
                tag === 'INPUT' ||
                tag === 'TEXTAREA'
            ) {
                return;
            }

            if (event.key === 'ArrowLeft') {
                event.preventDefault();

                navigateMedia(-1);
            }

            if (event.key === 'ArrowRight') {
                event.preventDefault();

                navigateMedia(1);
            }
        });

        let touchStartX = null;
        let touchStartY = null;

        previewStage.addEventListener(
            'touchstart',
            event => {
                if (
                    event.target.closest('video') ||
                    event.target.closest('button')
                ) {
                    touchStartX = null;
                    touchStartY = null;

                    return;
                }

                touchStartX =
                    event.changedTouches[0]?.clientX ?? null;

                touchStartY =
                    event.changedTouches[0]?.clientY ?? null;
            },
            { passive: true }
        );

        previewStage.addEventListener(
            'touchend',
            event => {
                if (
                    touchStartX === null ||
                    touchStartY === null
                ) {
                    return;
                }

                const touch = event.changedTouches[0];

                if (!touch) return;

                const deltaX =
                    touch.clientX - touchStartX;

                const deltaY =
                    touch.clientY - touchStartY;

                touchStartX = null;
                touchStartY = null;

                if (
                    Math.abs(deltaX) > 65 &&
                    Math.abs(deltaX) > Math.abs(deltaY) * 1.4
                ) {
                    navigateMedia(deltaX < 0 ? 1 : -1);
                }
            },
            { passive: true }
        );

        previewStage.addEventListener(
            'touchcancel',
            () => {
                touchStartX = null;
                touchStartY = null;
            }
        );

        preview.addEventListener('close', () => {
            ++previewVersion;

            clearTimeout(previewTimer);

            resetVideo();
            resetImage();

            previewLoader.hidden = true;
            retryPreviewButton.hidden = true;
        });

        // ==============================================
        // 29. SINCRONIZAR SELEÇÕES
        // ==============================================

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

            for (const button of filterButtons) {
                button.disabled = isLocked;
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

        // ==============================================
        // 30. COLEÇÃO SEM ARQUIVOS
        // ==============================================

        if (!photos.length) {
            grid.append(
                emptyState(
                    'Nenhum arquivo disponível',
                    admin
                        ? 'Envie fotografias ou vídeos para esta coleção.'
                        : 'Seus registros estarão disponíveis em breve.'
                )
            );

            filters.hidden = true;

            syncSelection();

            continue;
        }

        // ==============================================
        // 31. CRIAR CARDS DAS FOTOGRAFIAS
        // ==============================================

        for (const [index, mediaItem] of photos.entries()) {
            if (!canAccess(album)) break;

            const video = isVideo(mediaItem);

            const card = element(
                'article',
                'photo-card s7-photo'
            );

            card.dataset.mediaId = mediaItem.id || '';

            card.dataset.mediaType =
                video ? 'video' : 'photo';

            const media = element(
                'div',
                's7-photo-media'
            );

            const thumb = element(
                'button',
                's7-thumb'
            );

            thumb.type = 'button';

            thumb.setAttribute(
                'aria-label',
                `Visualizar ${mediaItem.filename || 'arquivo'}`
            );

            thumb.addEventListener(
                'click',
                () => showPhoto(index)
            );

            // ------------------------------------------
            // CARD DE VÍDEO
            // ------------------------------------------

            if (video) {
                const videoCard = element(
                    'div',
                    's7-video-card'
                );

                const videoIcon = element(
                    'div',
                    's7-video-icon'
                );

                videoIcon.append(icon('play', 44));

                const videoLabel = element(
                    'span',
                    's7-video-label',
                    'VÍDEO'
                );

                videoCard.append(
                    videoIcon,
                    videoLabel
                );

                thumb.append(videoCard);

                card.classList.add(
                    'is-video',
                    'is-loaded'
                );

            } else {

                // --------------------------------------
                // CARD DE FOTOGRAFIA
                // --------------------------------------

                const image = element(
                    'img',
                    's7-photo-image'
                );

                image.alt =
                    mediaItem.filename ||
                    'Fotografia S7 Studio';

                image.loading = 'lazy';
                image.decoding = 'async';
                image.draggable = false;
                image.hidden = true;

                const placeholder = element(
                    'div',
                    's7-image-placeholder'
                );

                placeholder.append(
                    icon('image', 30),
                    element(
                        'span',
                        '',
                        'Carregando fotografia...'
                    )
                );

                placeholder.hidden = false;

                thumb.append(
                    placeholder,
                    image
                );

                thumbnails.push({
                    photo: mediaItem,
                    image,
                    placeholder,
                    card
                });

                card.classList.add('is-loading');
            }

            media.append(thumb);

            // ==========================================
            // 32. CHECKBOX DE SELEÇÃO
            // ==========================================

            const selectionLabel = element(
                'label',
                's7-photo-select'
            );

            const checkbox = element(
                'input',
                's7-photo-checkbox'
            );

            checkbox.type = 'checkbox';

            checkbox.setAttribute(
                'aria-label',
                `Selecionar ${mediaItem.filename || 'arquivo'}`
            );

            const checkmark = element(
                'span',
                's7-checkmark'
            );

            checkmark.append(icon('check', 15));

            selectionLabel.append(
                checkbox,
                checkmark
            );

            selectionLabel.addEventListener(
                'click',
                event => {
                    event.stopPropagation();
                }
            );

            checkbox.addEventListener(
                'change',
                () => {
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
                }
            );

            // ==========================================
            // 33. EXPANDIR FOTOGRAFIA
            // ==========================================

            const expandButton = createButton({
                label: 'Visualizar arquivo',
                iconName: 'expand',
                className: 's7-expand',
                iconOnly: true,

                action: event => {
                    event.stopPropagation();

                    showPhoto(index);
                }
            });

            media.append(
                selectionLabel,
                expandButton
            );

            // ==========================================
            // 34. RODAPÉ DA MÍDIA
            // ==========================================

            const footer = element(
                'div',
                's7-photo-footer'
            );

            const filename = element(
                'span',
                's7-filename',
                mediaItem.filename || 'Arquivo'
            );

            filename.title =
                mediaItem.filename || 'Arquivo';

            const downloadButton = createButton({
                label: 'Baixar arquivo',
                iconName: 'download',
                className: 's7-photo-download',
                iconOnly: true,

                action: event => {
                    event.stopPropagation();

                    handleDownload(
                        mediaItem,
                        downloadButton
                    );
                }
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

        // ==============================================
        // 35. FILTROS DA GALERIA
        // ==============================================

        const filterEmpty = emptyState(
            'Nenhum arquivo encontrado',
            'Não existem mídias neste filtro.'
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

                    filterButtons.forEach(button => {
                        button.setAttribute(
                            'aria-pressed',
                            String(button === filterButton)
                        );
                    });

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
                        visibleCount > 0;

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

            filterButtons.push(filterButton);

            filters.append(filterButton);
        }

        syncSelection();

        // ==============================================
        // 36. MOTOR DE IMAGENS PRIVADAS
        // S7 STUDIO MEDIA ENGINE 5.3
        // ==============================================

        async function loadThumbnail(item, signedUrl) {
            if (!canAccess(album)) return;

            const {
                photo,
                image,
                placeholder,
                card
            } = item;

            let retried = false;

            function showLoaded() {
                if (!canAccess(album)) return;

                card.classList.remove(
                    'is-error',
                    'is-loading'
                );

                card.classList.add('is-loaded');

                image.classList.add('is-loaded');

                image.hidden = false;

                image.style.opacity = '1';

                image.style.visibility = 'visible';

                placeholder.hidden = true;
            }

            function showError() {
                if (!canAccess(album)) return;

                card.classList.remove(
                    'is-loaded',
                    'is-loading'
                );

                card.classList.add('is-error');

                image.classList.remove('is-loaded');

                image.hidden = true;

                placeholder.hidden = false;

                placeholder.replaceChildren(
                    icon('warning', 26),

                    element(
                        'span',
                        's7-thumbnail-error',
                        'Imagem indisponível'
                    ),

                    element(
                        'small',
                        '',
                        'Toque para visualizar'
                    )
                );

                placeholder.title =
                    'Clique para tentar abrir o arquivo original.';
            }

            card.classList.remove('is-error');
            card.classList.add('is-loading');

            image.hidden = true;
            placeholder.hidden = false;

            image.onload = showLoaded;

            image.onerror = async () => {
                if (!canAccess(album)) return;

                if (retried) {
                    showError();
                    return;
                }

                retried = true;

                try {
                    const freshUrl = await getSignedUrl(
                        photo,
                        album
                    );

                    if (!canAccess(album)) return;

                    image.hidden = false;
                    image.src = freshUrl;

                } catch (error) {
                    console.error(
                        'S7 Studio — falha ao recuperar fotografia:',
                        photo.filename,
                        error
                    );

                    showError();
                }
            };

            try {
                let url = signedUrl;

                if (!url) {
                    url = await getSignedUrl(
                        photo,
                        album
                    );
                }

                if (!canAccess(album)) return;

                if (!url) {
                    throw new Error(
                        'URL privada indisponível.'
                    );
                }

                // IMPORTANTE:
                // A imagem precisa estar visível para
                // que o carregamento lazy funcione.

                image.hidden = false;

                image.loading = 'lazy';

                image.style.opacity = '0';

                image.src = url;

                if (
                    image.complete &&
                    image.naturalWidth > 0
                ) {
                    showLoaded();
                }

            } catch (error) {
                console.error(
                    'S7 Studio — falha na miniatura:',
                    photo.filename,
                    error
                );

                showError();
            }
        }

        // ==============================================
        // 37. ASSINAR URLs EM LOTES
        // ==============================================

        async function loadAllThumbnails() {
            for (
                let offset = 0;
                offset < thumbnails.length;
                offset += BATCH_SIZE
            ) {
                if (!canAccess(album)) return;

                const batch = thumbnails.slice(
                    offset,
                    offset + BATCH_SIZE
                );

                const paths = batch.map(
                    item => item.photo.path
                );

                const signedUrls = new Map();

                try {
                    const result =
                        await bucket.createSignedUrls(
                            paths,
                            signedUrlLifetime(album, admin)
                        );

                    if (!canAccess(album)) return;

                    if (result.error) {
                        console.warn(
                            'S7 Studio — falha na assinatura em lote:',
                            result.error
                        );

                    } else {
                        for (const item of result.data || []) {
                            if (
                                item.path &&
                                item.signedUrl &&
                                !item.error
                            ) {
                                signedUrls.set(
                                    item.path,
                                    item.signedUrl
                                );
                            }
                        }
                    }

                } catch (error) {
                    console.error(
                        'S7 Studio — erro nas URLs privadas:',
                        error
                    );
                }

                // Limitar solicitações individuais
                // quando a assinatura em lote falhar.

                const concurrency = 6;

                for (
                    let index = 0;
                    index < batch.length;
                    index += concurrency
                ) {
                    if (!canAccess(album)) return;

                    const group = batch.slice(
                        index,
                        index + concurrency
                    );

                    await Promise.allSettled(
                        group.map(item =>
                            loadThumbnail(
                                item,
                                signedUrls.get(
                                    item.photo.path
                                )
                            )
                        )
                    );
                }
            }
        }

        // ==============================================
        // 38. INICIAR CARREGAMENTO DAS FOTOS
        // ==============================================

        // As miniaturas são carregadas em segundo plano.
        // Uma coleção não precisa esperar todas as fotos
        // da coleção anterior terminarem de carregar.

        loadAllThumbnails().catch(error => {
            if (active()) {
                console.error(
                    'S7 Studio — erro ao carregar miniaturas:',
                    error
                );
            }
        });

    }

    // ==================================================
    // 39. FINALIZAÇÃO DA GALERIA
    // ==================================================

    if (!active()) return;

    if (!list.children.length) {
        list.append(
            emptyState(
                'Nenhuma coleção disponível',
                'Não existem coleções disponíveis para visualização.'
            )
        );
    }
}

// ======================================================
// S7 STUDIO — PRIVATE MEDIA GALLERY 5.3
// Audiovisual por Sarah Oliveira
// Desenvolvido por S7 Systems
// FIM DO ARQUIVO GALLERY.JS
// ======================================================