
import JSZip from 'jszip';
import './gallery.css';

// ==========================================
// S7 STUDIO — PRIVATE MEDIA GALLERY 4.0
// Desenvolvido por S7 Systems
// ==========================================

const isVideo = photo => /\.(mp4|mov|webm)$/i.test(photo.filename || '');

const BUCKET = 'studio-private';

const MAX_ZIP_SIZE = 200 * 1024 * 1024;

// ==========================================
// BIBLIOTECA DE ÍCONES
// ==========================================

const ICONS = {

    play: `<circle cx="12" cy="12" r="9"/><path d="m10 8 6 4-6 4z"/>`,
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
    `

};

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

// ==========================================
// FUNÇÕES AUXILIARES
// ==========================================

function element(tag, className = '', text = '') {

    const el = document.createElement(tag);

    if (className) {
        el.className = className;
    }

    if (text) {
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

    button.setAttribute('aria-label', label);

    button.title = label;

    if (iconName) {
        button.append(icon(iconName, 17));
    }

    if (!iconOnly) {

        button.append(
            element('span', '', label)
        );

    }

    button.addEventListener('click', action);

    return button;
}

function safeFilename(name) {

    return String(name || 'mídia')
        .replace(/[\\/:*?"<>|\x00-\x1f]/g, '_')
        .replace(/^\.+$/, 'mídia')
        .replace(/[. ]+$/, '')
        .slice(0, 180) || 'mídia';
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
        year: 'numeric'

    }).format(date);
}

// ==========================================
// GALERIA PRINCIPAL
// ==========================================

export async function renderStudioGallery({

    db,
    albums,
    clients,
    admin,
    list,
    status

}) {

    list.replaceChildren();

    const bucket = db.storage.from(BUCKET);

    // Evita que uma renderização antiga continue
    // inserindo conteúdo na galeria.

    const renderToken = Symbol('gallery');

    list.s7RenderToken = renderToken;

    const active = () =>

        list.s7RenderToken === renderToken &&
        list.isConnected &&
        !list.closest('[hidden]');

    const report = error => {

        console.error(error);

        if (!active()) return;

        status(
            error.message ||
            'Não foi possível concluir a operação.',
            'error'
        );

    };

    // ======================================
    // DOWNLOAD INDIVIDUAL
    // ======================================

    async function downloadPhoto(photo) {

        if (!active()) return;

        const blob = check(
            await bucket.download(photo.path)
        );

        if (!active()) return;

        saveFile(
            blob,
            safeFilename(photo.filename)
        );

    }

    // ======================================
    // GALERIA VAZIA
    // ======================================

    if (!albums.length) {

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
                    : 'Suas arquivos estarão disponíveis em breve.'
            )

        );

        list.append(empty);

        return;
    }

    // ======================================
    // CARREGAR ÁLBUNS
    // ======================================

    for (const album of albums) {

        if (!active()) return;

        // Paginação para não limitar a galeria
        // às primeiras 1.000 arquivos.

        const photos = [];

        const pageSize = 500;

        for (let offset = 0; ; offset += pageSize) {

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
                        offset + pageSize - 1
                    )

            ) || [];

            if (!active()) return;

            photos.push(...page);

            if (page.length < pageSize) {
                break;
            }

        }

        const selected = new Set();

        const photoCards = [];

        let busy = false;

        // ==================================
        // ESTRUTURA DO ÁLBUM
        // ==================================

        const section = element(
            'section',
            'panel album s7-album'
        );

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

        folderIcon.append(
            icon('folder', 25)
        );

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

        const photoCount = element(

            'span',
            '',
            `${photos.filter(p => !isVideo(p)).length} fotos · ${photos.filter(isVideo).length} vídeos`

        );

        metadata.append(photoCount);

        const date = formatDate(
            album.created_at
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

        albumIdentity.append(
            folderIcon,
            albumInfo
        );

        // ==================================
        // BARRA DE PROGRESSO DO DOWNLOAD
        // ==================================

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
                Math.max(0, Math.round(value))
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

        // ==================================
        // DOWNLOAD MÚLTIPLO
        // ==================================

        async function downloadCollection(indices) {

            if (
                busy ||
                !indices.length ||
                !active()
            ) return;

            busy = true;

            syncSelection();

            try {

                const zip = new JSZip();

                let totalBytes = 0;

                updateProgress(
                    0,
                    'Preparando suas arquivos'
                );

                for (
                    const [position, index]
                    of indices.entries()
                ) {

                    if (!active()) return;

                    const photo = photos[index];

                    const blob = check(

                        await bucket.download(
                            photo.path
                        )

                    );

                    if (!active()) return;

                    totalBytes += blob.size;

                    if (totalBytes > MAX_ZIP_SIZE) {

                        throw new Error(

                            'O lote ultrapassa 200 MB. Selecione menos arquivos por vez.'

                        );

                    }

                    const filename =

                        String(index + 1)
                            .padStart(4, '0') +

                        '-' +

                        safeFilename(photo.filename);

                    zip.file(
                        filename,
                        blob
                    );

                    updateProgress(

                        (position + 1) /
                        indices.length * 85,

                        `Preparando ${position + 1} de ${indices.length} arquivos`

                    );

                }

                const blob = await zip.generateAsync({

                    type: 'blob',

                    compression: 'STORE'

                }, metadata => {

                    if (!active()) return;

                    updateProgress(

                        85 + metadata.percent * .15,

                        'Finalizando download'

                    );

                });

                if (!active()) return;

                saveFile(

                    blob,

                    safeFilename(album.title) +
                    '.zip'

                );

                // Nenhuma mensagem "ZIP pronto".
                // A barra desaparece automaticamente.

            } catch (error) {

                report(error);

            } finally {

                busy = false;

                progress.hidden = true;

                syncSelection();

            }

        }

        // ==================================
        // BOTÕES PRINCIPAIS
        // ==================================

        const downloadAllButton = createButton({

            label: 'Baixar álbum',

            iconName: 'download',

            className: 's7-primary',

            action: () => downloadCollection(

                photos.map((_, index) => index)

            )

        });

        albumHeader.append(

            albumIdentity,

            downloadAllButton

        );

        // ==================================
        // BARRA DE SELEÇÃO
        // ==================================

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

                if (busy) return;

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

                if (busy) return;

                selected.clear();

                syncSelection();

            }

        });

        const downloadSelectedButton = createButton({

            label: 'Baixar selecionados',

            iconName: 'download',

            className: 's7-secondary',

            action: () => downloadCollection(

                [...selected].sort(
                    (a, b) => a - b
                )

            )

        });

        toolbarLeft.append(

            selectAllButton,

            clearButton

        );

        toolbarRight.append(

            count,

            downloadSelectedButton

        );

        toolbar.append(

            toolbarLeft,

            toolbarRight

        );

        // ==================================
        // ATUALIZAR SELEÇÃO
        // ==================================

        function syncSelection() {

            count.textContent = selected.size

                ? `${selected.size} de ${photos.length} selecionados`

                : `${photos.length} arquivos`;

            downloadSelectedButton.disabled =

                busy || !selected.size;

            downloadAllButton.disabled =

                busy || !photos.length;

            selectAllButton.disabled =

                busy ||
                !photos.length ||
                selected.size === photos.length;

            clearButton.hidden = !selected.size;

            clearButton.disabled = busy;

            photoCards.forEach(
                ({ card, checkbox }, index) => {

                    const checked =
                        selected.has(index);

                    checkbox.checked = checked;

                    checkbox.disabled = busy;

                    card.classList.toggle(
                        'is-selected',
                        checked
                    );

                }
            );

        }

        // ==================================
        // GRID DE FOTOGRAFIAS
        // ==================================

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

        // ==================================
        // VISUALIZADOR CINEMATOGRÁFICO
        // ==================================

        const preview = element(
            'dialog',
            's7-preview'
        );

        preview.setAttribute(
            'aria-label',
            'Visualizador de arquivos'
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

        const previewImage = element(
            'img',
            's7-preview-image'
        );

        const previewVideo = element('video', 's7-preview-video');
        previewVideo.controls = true;
        previewVideo.playsInline = true;
        previewVideo.preload = 'metadata';
        previewVideo.hidden = true;

        function resetVideo() {
            previewVideo.pause();
            previewVideo.onloadedmetadata = null;
            previewVideo.onerror = null;
            previewVideo.removeAttribute('src');
            previewVideo.load();
            previewVideo.hidden = true;
        }

        const previewStage = element(
            'div',
            's7-stage'
        );

        const previewLoader = element(
            'div',
            's7-preview-loader'
        );

        previewLoader.append(

            icon('loader', 30),

            element(
                'span',
                '',
                'Carregando mídia'
            )

        );

        previewLoader.hidden = true;

        let currentIndex = 0;

        let previewVersion = 0;

        // ==================================
        // ABRIR FOTOGRAFIA
        // ==================================

        async function showPhoto(index) {

            if (!photos.length || !active()) {
                return;
            }

            currentIndex =

                (index + photos.length) %
                photos.length;

            const version = ++previewVersion;

            const photo = photos[currentIndex];

            previewFilename.textContent =

                photo.filename || 'Mídia';

            previewCounter.textContent =

                `${currentIndex + 1} de ${photos.length}`;

            resetVideo();
            previewImage.removeAttribute('src');

            previewImage.hidden = true;

            previewLoader.hidden = false;

            previewLoader.querySelector('span')
                .textContent = 'Carregando mídia';

            if (!preview.open) {

                preview.showModal();

            }

            updatePreviewSelection();

            try {

                const signed = check(

                    await bucket.createSignedUrl(

                        photo.path,

                        3600

                    )

                );

                if (

                    version !== previewVersion ||
                    !preview.open ||
                    !active()

                ) return;

                if (isVideo(photo)) {
                    previewVideo.hidden = false;
                    previewLoader.hidden = true;
                    previewVideo.onerror = () => {
                        if (version !== previewVersion || !preview.open) return;
                        previewVideo.hidden = true;
                        previewLoader.hidden = false;
                        previewLoader.querySelector('span').textContent = 'Vídeo incompatível ou indisponível. Utilize o download.';
                    };
                    previewVideo.src = signed.signedUrl;
                    return;
                }
                previewImage.onload = () => {

                    if (
                        version !== previewVersion ||
                        !preview.open
                    ) return;

                    previewLoader.hidden = true;

                    previewImage.hidden = false;

                };

                previewImage.onerror = () => {

                    if (
                        version !== previewVersion ||
                        !preview.open
                    ) return;

                    previewLoader.querySelector('span')
                        .textContent = 'Mídia indisponível';

                };

                previewImage.alt = photo.filename;

                previewImage.src = signed.signedUrl;

            } catch (error) {

                if (version !== previewVersion) {
                    return;
                }

                previewLoader.querySelector('span')
                    .textContent = 'Mídia indisponível';

                report(error);

            }

        }

        // ==================================
        // DOWNLOAD COM ESTADO DE CARREGAMENTO
        // ==================================

        async function handleDownload(photo, button) {

            if (button.disabled) return;

            button.disabled = true;

            button.classList.add('is-loading');

            try {

                await downloadPhoto(photo);

            } catch (error) {

                report(error);

            } finally {

                button.disabled = false;

                button.classList.remove('is-loading');

            }

        }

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

                if (busy) return;

                if (selected.has(currentIndex)) {

                    selected.delete(currentIndex);

                } else {

                    selected.add(currentIndex);

                }

                syncSelection();

                updatePreviewSelection();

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

        }

        const closePreview = createButton({

            label: 'Fechar visualizador',

            iconName: 'close',

            className: 's7-preview-button',

            iconOnly: true,

            action: () => preview.close()

        });

        const previousButton = createButton({

            label: 'Mídia anterior',

            iconName: 'left',

            className: 's7-navigation s7-prev',

            iconOnly: true,

            action: () => showPhoto(currentIndex - 1)

        });

        const nextButton = createButton({

            label: 'Próxima mídia',

            iconName: 'right',

            className: 's7-navigation s7-next',

            iconOnly: true,

            action: () => showPhoto(currentIndex + 1)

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

            's7-preview-footer',

            'S7 STUDIO — PRIVATE MEDIA GALLERY'

        );

        preview.append(

            previewHeader,

            previewStage,

            previewFooter

        );

        section.append(preview);

        // ==================================
        // NAVEGAÇÃO PELO TECLADO
        // ==================================

        preview.addEventListener('keydown', event => {
            if (event.target === previewVideo) return;

            if (event.key === 'ArrowLeft') {

                event.preventDefault();

                showPhoto(currentIndex - 1);

            }

            if (event.key === 'ArrowRight') {

                event.preventDefault();

                showPhoto(currentIndex + 1);

            }

        });

        preview.addEventListener('close', () => {

            previewVersion++;

            previewImage.onload = null;

            previewImage.onerror = null;

            resetVideo();
            previewImage.removeAttribute('src');

        });

        // ==================================
        // NAVEGAÇÃO POR TOQUE
        // ==================================

        let touchStartX = 0;

        let touchStartY = 0;

        previewStage.addEventListener(

            'touchstart',

            event => {

                if (!previewVideo.hidden) return;
                touchStartX =
                    event.changedTouches[0].clientX;

                touchStartY =
                    event.changedTouches[0].clientY;

            },

            { passive: true }

        );

        previewStage.addEventListener(

            'touchend',

            event => {

                if (!previewVideo.hidden) return;
                const distanceX =

                    event.changedTouches[0].clientX -
                    touchStartX;

                const distanceY =

                    event.changedTouches[0].clientY -
                    touchStartY;

                if (

                    Math.abs(distanceX) < 60 ||

                    Math.abs(distanceX) <
                    Math.abs(distanceY)

                ) return;

                showPhoto(

                    currentIndex +
                    (distanceX < 0 ? 1 : -1)

                );

            },

            { passive: true }

        );

        // ==================================
        // ÁLBUM SEM FOTOGRAFIAS
        // ==================================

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

        // ==================================
        // CARTÕES DAS FOTOGRAFIAS
        // ==================================

        const thumbnails = [];

        for (const [index, photo] of photos.entries()) {

            const card = element(

                'article',

                'photo s7-photo'

            );

            const media = element(

                'div',

                's7-photo-media'

            );

            // Botão de visualização.

            const openButton = createButton({

                label: `Visualizar ${photo.filename}`,

                className: 's7-thumb',

                iconOnly: true,

                action: () => showPhoto(index)

            });

            const image = element(

                'img',

                's7-photo-image'

            );

            image.loading = 'lazy';

            image.decoding = 'async';

            image.alt = photo.filename ||
                'Mídia S7 Studio';

            const placeholder = element(

                'div',

                's7-image-placeholder'

            );

            placeholder.append(
                icon('image', 32)
            );

            openButton.append(

                placeholder,

                image

            );

            // Seleção circular sobre a mídia.

            const selectLabel = element(

                'label',

                's7-photo-select'

            );

            const checkbox = element('input');

            checkbox.type = 'checkbox';

            checkbox.setAttribute(

                'aria-label',

                `Selecionar ${photo.filename}`

            );

            const checkmark = element(

                'span',

                's7-checkmark'

            );

            checkmark.append(
                icon('check', 15)
            );

            selectLabel.append(

                checkbox,

                checkmark

            );

            checkbox.addEventListener('change', () => {

                if (checkbox.checked) {

                    selected.add(index);

                } else {

                    selected.delete(index);

                }

                syncSelection();

            });

            // Ícone de ampliação.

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

            // Informações inferiores.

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

                    isVideo(photo) ? 'Vídeo · Qualidade original' : 'Foto · Qualidade original'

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

            if (isVideo(photo)) {
                card.classList.add('s7-video-card');
                image.remove();
                placeholder.replaceChildren(icon('play', 44), element('span', 's7-video-label', 'VÍDEO'));
            } else thumbnails.push({

                photo,

                image,

                placeholder,

                card

            });

        }

        const filters = element('div', 's7-media-filters');
        filters.setAttribute('role', 'group');
        filters.setAttribute('aria-label', 'Filtrar mídias');
        for (const [value, label] of [['all','Todos'],['photo','Fotografias'],['video','Vídeos']]) {
            const filter = createButton({label, className:'s7-ghost', action:()=>{
                for(const b of filters.children) b.setAttribute('aria-pressed',String(b===filter));
                photoCards.forEach(({card},i)=>{card.hidden = value !== 'all' && (value==='video') !== isVideo(photos[i]);});
            }});
            filter.setAttribute('aria-pressed',String(value==='all'));
            filters.append(filter);
        }
        section.insertBefore(filters, grid);
        syncSelection();

        // ==================================
        // CARREGAR MINIATURAS EM LOTES
        // ==================================

        const batchSize = 100;

        for (

            let offset = 0;

            offset < thumbnails.length;

            offset += batchSize

        ) {

            if (!active()) return;

            const batch = thumbnails.slice(

                offset,

                offset + batchSize

            );

            const result = await bucket.createSignedUrls(

                batch.map(item => item.photo.path),

                3600

            );

            if (!active()) return;

            if (result.error) {

                console.error(result.error);

                continue;

            }

            const signedUrls = new Map(

                (result.data || []).map(item => [

                    item.path,

                    item.signedUrl

                ])

            );

            for (const item of batch) {

                const url = signedUrls.get(

                    item.photo.path

                );

                if (!url) continue;

                item.image.onload = () => {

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

        }

    }

}
