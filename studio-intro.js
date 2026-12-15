import './studio-intro.css';

// ======================================================
// S7 STUDIO — CINEMATIC EXPERIENCE 5.1
// Audiovisual por Sarah Oliveira
// Desenvolvido por @s7systems
// ======================================================

const BUCKET = 'studio-private';

const LOGO = '/logo.png';

const DEFAULT_PHRASE =
    'O instante passou. A memória ficou.';

const CONFIG = Object.freeze({
    minDuration: 2,
    maxDuration: 6,
    defaultDuration: 3,
    imageTimeout: 5000,
    requestTimeout: 8000,
    safetyTimeout: 20000,
    exitDuration: 650,
    signedUrlDuration: 120,
    pageSize: 500,
    batchSize: 100
});

let currentIntro = null;
let currentEditor = null;

const viewedAlbums = new Set();

// ======================================================
// UTILITÁRIOS
// ======================================================

function create(tag, className = '', text = '') {

    const element = document.createElement(tag);

    if (className) {
        element.className = className;
    }

    if (text) {
        element.textContent = text;
    }

    return element;
}

function button(label, className = '') {

    const element = create(
        'button',
        className,
        label
    );

    element.type = 'button';

    return element;
}

function check(result) {

    if (result?.error) {
        throw result.error;
    }

    return result?.data;
}

function normalizePhrase(value) {

    return (
        String(value ?? '').trim() ||
        DEFAULT_PHRASE
    ).slice(0, 120);
}

function duration(value) {

    const seconds = Number(value);

    if (!Number.isFinite(seconds) || seconds <= 0) {
        return CONFIG.defaultDuration;
    }

    return Math.max(
        CONFIG.minDuration,
        Math.min(
            CONFIG.maxDuration,
            Math.round(seconds)
        )
    );
}

function reducedMotion() {

    return window.matchMedia(
        '(prefers-reduced-motion: reduce)'
    ).matches;
}

function available(album) {

    if (
        !album?.id ||
        !album?.client_id ||
        album.cleanup_started_at
    ) {
        return false;
    }

    if (!album.expires_at) {
        return true;
    }

    const expires = Date.parse(album.expires_at);

    return (
        Number.isFinite(expires) &&
        expires > Date.now()
    );
}

function validPath(path, album) {

    if (typeof path !== 'string') {
        return false;
    }

    const prefix =
        `${album.client_id}/${album.id}/`;

    return (
        path.startsWith(prefix) &&
        !path.includes('\\') &&
        !path.split('/').includes('..') &&
        /\.(jpg|jpeg|png|webp)$/i.test(path)
    );
}

function validPhoto(photo, album) {

    return Boolean(
        photo &&
        validPath(photo.path, album) &&
        /\.(jpg|jpeg|png|webp)$/i.test(
            photo.filename || ''
        )
    );
}

function getClientName(client) {

    if (Array.isArray(client)) {
        client = client[0];
    }

    if (typeof client === 'string') {
        return client.trim();
    }

    return String(
        client?.name ||
        client?.full_name ||
        ''
    ).trim();
}

function delay(ms, signal) {

    return new Promise(resolve => {

        if (signal?.aborted) {
            resolve(false);
            return;
        }

        let timer;

        function finish(result) {

            clearTimeout(timer);

            signal?.removeEventListener(
                'abort',
                abort
            );

            resolve(result);
        }

        function abort() {
            finish(false);
        }

        timer = setTimeout(
            () => finish(true),
            ms
        );

        signal?.addEventListener(
            'abort',
            abort,
            { once: true }
        );
    });
}

async function withTimeout(
    task,
    ms,
    fallback = null,
    signal
) {

    const controller = new AbortController();

    const abort = () => controller.abort();

    if (signal?.aborted) {
        controller.abort();
    }

    signal?.addEventListener(
        'abort',
        abort,
        { once: true }
    );

    try {

        return await Promise.race([

            Promise.resolve(task),

            delay(ms, controller.signal)
                .then(() => fallback)

        ]);

    } finally {

        controller.abort();

        signal?.removeEventListener(
            'abort',
            abort
        );
    }
}

function nextFrame() {

    return new Promise(resolve => {
        requestAnimationFrame(resolve);
    });
}

// ======================================================
// URL PRIVADA DA FOTOGRAFIA
// ======================================================

async function signedPhoto(db, path, album) {

    if (
        !available(album) ||
        !validPath(path, album)
    ) {
        return '';
    }

    let seconds = CONFIG.signedUrlDuration;

    if (album.expires_at) {

        const remaining = Math.floor(
            (
                Date.parse(album.expires_at) -
                Date.now()
            ) / 1000
        );

        if (remaining <= 0) {
            return '';
        }

        seconds = Math.min(
            seconds,
            remaining
        );
    }

    const result = await db.storage
        .from(BUCKET)
        .createSignedUrl(path, seconds);

    const data = check(result);

    return data?.signedUrl || '';
}

// ======================================================
// PRÉ-CARREGAMENTO DA FOTOGRAFIA
// ======================================================

function waitForImage(image, url, signal) {

    return new Promise(resolve => {

        if (!url || signal?.aborted) {
            resolve(false);
            return;
        }

        let finished = false;
        let timer;

        function finish(success) {

            if (finished) return;

            finished = true;

            clearTimeout(timer);

            image.removeEventListener(
                'load',
                loaded
            );

            image.removeEventListener(
                'error',
                failed
            );

            signal?.removeEventListener(
                'abort',
                failed
            );

            resolve(success);
        }

        function loaded() {
            finish(image.naturalWidth > 0);
        }

        function failed() {
            finish(false);
        }

        image.addEventListener(
            'load',
            loaded,
            { once: true }
        );

        image.addEventListener(
            'error',
            failed,
            { once: true }
        );

        signal?.addEventListener(
            'abort',
            failed,
            { once: true }
        );

        timer = setTimeout(
            failed,
            CONFIG.imageTimeout
        );

        image.src = url;

        if (image.complete) {
            loaded();
        }
    });
}

// ======================================================
// ENCERRAR APRESENTAÇÃO
// ======================================================

export function closeStudioIntro() {

    currentIntro?.finish();
}

export function resetStudioIntro() {

    closeStudioIntro();

    viewedAlbums.clear();

    if (currentEditor?.open) {
        currentEditor.close();
    }
}

// ======================================================
// CONSTRUIR INTERFACE CINEMATOGRÁFICA
// ======================================================

function buildIntro({
    album,
    client,
    preview,
    phrase,
    seconds
}) {

    const root = create(
        'dialog',
        's7-intro'
    );

    root.setAttribute(
        'aria-label',
        'Apresentação da coleção'
    );

    root.style.setProperty(
        '--s7-intro-duration',
        `${seconds}s`
    );

    root.classList.add('is-loading');

    if (preview) {
        root.classList.add('is-preview');
    }

    // Fundo desfocado

    const background = create(
        'div',
        's7-intro-background'
    );

    // Fotografia principal

    const photo = create(
        'img',
        's7-intro-photo'
    );

    photo.alt = '';
    photo.hidden = true;
    photo.decoding = 'async';
    photo.draggable = false;

    // Camadas cinematográficas

    const overlay = create(
        'div',
        's7-intro-overlay'
    );

    const vignette = create(
        'div',
        's7-intro-vignette'
    );

    const grain = create(
        'div',
        's7-intro-grain'
    );

    // Moldura

    const frame = create(
        'div',
        's7-intro-frame'
    );

    [
        'top-left',
        'top-right',
        'bottom-left',
        'bottom-right'
    ].forEach(position => {

        frame.append(
            create(
                'span',
                `s7-intro-corner ${position}`
            )
        );
    });

    // Identidade visual

    const brand = create(
        'div',
        's7-intro-brand'
    );

    const logo = create('img');

    logo.src = LOGO;
    logo.alt = 'S7 Studio';

    const brandText = create(
        'div',
        's7-intro-brand-text'
    );

    brandText.append(

        create(
            'strong',
            '',
            'S7 STUDIO'
        ),

        create(
            'span',
            '',
            'BEYOND THE MOMENT'
        )
    );

    brand.append(
        logo,
        brandText
    );

    // Identificação da coleção

    const collection = create(
        'div',
        's7-intro-collection'
    );

    collection.append(

        create(
            'span',
            's7-intro-live-dot'
        ),

        create(
            'span',
            '',
            preview
                ? 'PREVIEW EXPERIENCE'
                : 'PRIVATE COLLECTION'
        )
    );

    // Conteúdo principal

    const content = create(
        'div',
        's7-intro-content'
    );

    const eyebrow = create(
        'span',
        's7-intro-eyebrow',
        'UMA HISTÓRIA. UM OLHAR.'
    );

    const clientName = getClientName(client);

    const welcome = create(
        'p',
        's7-intro-welcome',
        clientName
            ? `Uma coleção especial para ${clientName}`
            : 'Uma coleção especial para você'
    );

    const title = create(
        'h2',
        's7-intro-title',
        normalizePhrase(phrase)
    );

    const collectionTitle = create(
        'p',
        's7-intro-collection-title',
        album.title || 'Sua coleção'
    );

    const line = create(
        'span',
        's7-intro-divider'
    );

    const signature = create(
        'div',
        's7-intro-signature'
    );

    signature.append(

        create(
            'span',
            '',
            'REGISTRADO POR'
        ),

        create(
            'strong',
            '',
            'Sarah Oliveira'
        )
    );

    content.append(
        eyebrow,
        welcome,
        title,
        collectionTitle,
        line,
        signature
    );

    // Estado de carregamento

    const loading = create(
        'div',
        's7-intro-loading'
    );

    loading.setAttribute(
        'role',
        'status'
    );

    loading.setAttribute(
        'aria-live',
        'polite'
    );

    const loadingLogo = create('img');

    loadingLogo.src = LOGO;
    loadingLogo.alt = '';

    const loadingText = create(
        'span',
        's7-intro-loading-text',
        'Preparando sua experiência...'
    );

    loading.append(

        loadingLogo,

        create(
            'span',
            's7-intro-spinner'
        ),

        loadingText
    );

    // Progresso

    const track = create(
        'div',
        's7-intro-track'
    );

    track.setAttribute(
        'aria-hidden',
        'true'
    );

    const progress = create(
        'div',
        's7-intro-progress'
    );

    track.append(progress);

    // Rodapé

    const footer = create(
        'div',
        's7-intro-footer'
    );

    footer.append(

        create(
            'span',
            '',
            'MEMÓRIAS QUE PERMANECEM'
        ),

        create(
            'span',
            '',
            'S7 SYSTEMS'
        )
    );

    // Botão de saída

    const skip = button(
        preview
            ? 'Fechar prévia'
            : 'Pular apresentação',
        's7-intro-skip'
    );

    skip.append(
        create('span', '', '→')
    );

    root.append(
        background,
        photo,
        overlay,
        vignette,
        grain,
        frame,
        brand,
        collection,
        content,
        loading,
        track,
        footer,
        skip
    );

    return {
        root,
        background,
        photo,
        content,
        loading,
        loadingText,
        progress,
        skip
    };
}

// ======================================================
// APRESENTAÇÃO CINEMATOGRÁFICA
// ======================================================

export async function showStudioIntro({

    db,
    album,
    client = null,
    preview = false,
    photoPath,
    phrase,
    seconds,
    ready = Promise.resolve(),
    active = () => true

}) {

    // Trata rejeições desde o início.

    const galleryReady = Promise.resolve(ready)
        .catch(error => {

            console.warn(
                'Carregamento da galeria:',
                error
            );
        });

    if (
        !db ||
        !available(album) ||
        !active()
    ) {
        return;
    }

    if (!preview) {

        if (!album.intro_enabled) {
            return;
        }

        if (viewedAlbums.has(album.id)) {
            return;
        }
    }

    closeStudioIntro();

    const introSeconds = duration(
        seconds ?? album.intro_duration
    );

    const ui = buildIntro({

        album,

        client,

        preview,

        phrase:
            phrase ??
            album.intro_phrase ??
            DEFAULT_PHRASE,

        seconds: introSeconds
    });

    const {
        root,
        background,
        photo,
        loadingText,
        skip
    } = ui;

    const controller = new AbortController();

    const signal = controller.signal;

    const previousFocus =
        document.activeElement;

    const previousOverflow =
        document.body.style.overflow;

    let closed = false;
    let leaving = false;
    let safetyTimer;
    let resolveFinished;

    const finished = new Promise(resolve => {
        resolveFinished = resolve;
    });

    function finish() {

        if (closed) return;

        closed = true;

        controller.abort();

        clearTimeout(safetyTimer);

        if (root.open) {
            root.close();
        }

        photo.removeAttribute('src');

        background.style.backgroundImage = '';

        root.remove();

        document.body.style.overflow =
            previousOverflow;

        if (currentIntro?.root === root) {
            currentIntro = null;
        }

        if (
            previousFocus?.isConnected &&
            typeof previousFocus.focus === 'function'
        ) {

            previousFocus.focus({
                preventScroll: true
            });
        }

        resolveFinished();
    }

    async function leave() {

        if (closed || leaving) return;

        leaving = true;

        skip.disabled = true;

        root.classList.add('is-leaving');

        await delay(

            reducedMotion()
                ? 0
                : CONFIG.exitDuration,

            signal
        );

        finish();
    }

    function handleCancel(event) {

        event.preventDefault();

        leave();
    }

    root.addEventListener(
        'cancel',
        handleCancel
    );

    root.addEventListener(
        'close',
        finish
    );

    skip.addEventListener(
        'click',
        leave
    );

    currentIntro = {
        root,
        finish
    };

    document.body.append(root);

    try {

        root.showModal();

        document.body.style.overflow =
            'hidden';

        skip.focus({
            preventScroll: true
        });

    } catch (error) {

        finish();

        console.warn(
            'Não foi possível abrir a apresentação:',
            error
        );

        return finished;
    }

    safetyTimer = setTimeout(
        finish,
        CONFIG.safetyTimeout
    );

    async function start() {

        const path =
            photoPath ??
            album.intro_photo_path;

        let loaded = false;

        // ==============================================
        // 1. PREPARAR FOTOGRAFIA
        // ==============================================

        try {

            if (path && validPath(path, album)) {

                const url = await withTimeout(

                    signedPhoto(
                        db,
                        path,
                        album
                    ),

                    CONFIG.requestTimeout,

                    '',

                    signal
                );

                if (
                    closed ||
                    leaving ||
                    !active()
                ) {

                    if (!leaving) finish();

                    return;
                }

                if (url) {

                    loaded = await waitForImage(
                        photo,
                        url,
                        signal
                    );

                    if (
                        closed ||
                        leaving ||
                        !active()
                    ) {

                        if (!leaving) finish();

                        return;
                    }

                    if (loaded) {

                        photo.hidden = false;

                        background.style.backgroundImage =
                            `url(${JSON.stringify(url)})`;

                        root.classList.add(
                            'has-photo'
                        );

                        if (
                            photo.naturalHeight >
                            photo.naturalWidth
                        ) {

                            root.classList.add(
                                'is-portrait'
                            );

                        } else {

                            root.classList.add(
                                'is-landscape'
                            );
                        }
                    }
                }
            }

        } catch (error) {

            console.warn(
                'Fotografia de abertura indisponível:',
                error
            );
        }

        if (
            closed ||
            leaving ||
            !active() ||
            !available(album)
        ) {

            if (!leaving) finish();

            return;
        }

        // ==============================================
        // 2. FALLBACK SEM FOTOGRAFIA
        // ==============================================

        if (!loaded) {

            root.classList.add(
                'is-logo-only'
            );
        }

        // ==============================================
        // 3. INICIAR ANIMAÇÃO
        // ==============================================

        loadingText.textContent =
            'Sua história começa aqui.';

        await nextFrame();
        await nextFrame();

        if (
            closed ||
            leaving ||
            !active()
        ) {

            if (!leaving) finish();

            return;
        }

        root.classList.remove(
            'is-loading'
        );

        root.classList.add(
            'is-playing'
        );

        if (!preview) {
            viewedAlbums.add(album.id);
        }

        // A duração começa somente depois
        // do carregamento da fotografia.

        await delay(
            introSeconds * 1000,
            signal
        );

        if (
            closed ||
            leaving ||
            !active()
        ) {

            if (!leaving) finish();

            return;
        }

        // ==============================================
        // 4. AGUARDAR GALERIA
        // ==============================================

        root.classList.add(
            'is-complete'
        );

        await withTimeout(

            galleryReady,

            6000,

            null,

            signal
        );

        if (
            closed ||
            leaving ||
            !active()
        ) {

            if (!leaving) finish();

            return;
        }

        // ==============================================
        // 5. TRANSIÇÃO FINAL
        // ==============================================

        await leave();
    }

    start().catch(error => {

        console.warn(
            'Erro na apresentação:',
            error
        );

        finish();
    });

    return finished;
}

// Compatibilidade com versões anteriores.

export const playStudioIntro =
    showStudioIntro;

export const playAlbumIntro =
    showStudioIntro;

// ======================================================
// CARREGAR FOTOGRAFIAS
// ======================================================

async function getAlbumPhotos(db, album) {

    const photos = [];

    const pageSize = CONFIG.pageSize;

    for (
        let offset = 0;
        ;
        offset += pageSize
    ) {

        const result = await db
            .from('studio_photos')
            .select('id,album_id,path,filename')
            .eq('album_id', album.id)
            .order('path')
            .range(
                offset,
                offset + pageSize - 1
            );

        const rows = check(result) || [];

        photos.push(

            ...rows.filter(photo =>
                validPhoto(photo, album)
            )
        );

        if (rows.length < pageSize) {
            break;
        }
    }

    return photos;
}

// ======================================================
// EDITOR ADMINISTRATIVO
// ======================================================

export async function openStudioIntroEditor({

    db,
    album,
    client = null,
    status = () => {},
    onSaved = () => {}

}) {

    if (!available(album)) {

        status(
            'Esta coleção está indisponível.',
            'error'
        );

        return;
    }

    if (currentEditor?.open) {
        return;
    }

    const dialog = create(
        'dialog',
        's7-intro-editor'
    );

    dialog.setAttribute(
        'aria-label',
        'Personalizar abertura cinematográfica'
    );

    currentEditor = dialog;

    let selectedPath =
        album.intro_photo_path || null;

    let saving = false;
    let previewing = false;
    let loadingPhotos = true;

    let photos = [];

    // ==============================================
    // CABEÇALHO
    // ==============================================

    const header = create(
        'div',
        's7-intro-editor-header'
    );

    const heading = create('div');

    heading.append(

        create(
            'span',
            's7-intro-editor-eyebrow',
            'S7 CINEMATIC EXPERIENCE'
        ),

        create(
            'h2',
            '',
            'Personalizar abertura'
        ),

        create(
            'p',
            '',
            album.title || 'Coleção'
        )
    );

    const close = button(
        '×',
        's7-intro-close'
    );

    close.setAttribute(
        'aria-label',
        'Fechar configurações'
    );

    header.append(
        heading,
        close
    );

    // ==============================================
    // ATIVAR APRESENTAÇÃO
    // ==============================================

    const toggle = create(
        'label',
        's7-intro-toggle'
    );

    const enabled = create('input');

    enabled.type = 'checkbox';

    enabled.checked = Boolean(
        album.intro_enabled
    );

    const toggleText = create('div');

    toggleText.append(

        create(
            'strong',
            '',
            'Abertura cinematográfica'
        ),

        create(
            'small',
            '',
            'Apresentar antes de abrir a galeria.'
        )
    );

    toggle.append(
        enabled,
        toggleText
    );

    // ==============================================
    // FRASE PERSONALIZADA
    // ==============================================

    const phraseField = create(
        'div',
        's7-intro-editor-field'
    );

    const phraseLabel = create(
        'label',
        '',
        'Frase de apresentação'
    );

    phraseLabel.htmlFor =
        'studioIntroPhrase';

    const phraseInput = create('input');

    phraseInput.id =
        'studioIntroPhrase';

    phraseInput.type = 'text';

    phraseInput.maxLength = 120;

    phraseInput.placeholder =
        DEFAULT_PHRASE;

    phraseInput.value = normalizePhrase(
        album.intro_phrase
    );

    const phraseCounter = create(
        'small',
        's7-intro-counter'
    );

    function updateCounter() {

        phraseCounter.textContent =
            `${phraseInput.value.length}/120`;
    }

    phraseInput.addEventListener(
        'input',
        updateCounter
    );

    updateCounter();

    phraseField.append(
        phraseLabel,
        phraseInput,
        phraseCounter
    );

    // ==============================================
    // SUGESTÕES DE FRASES
    // ==============================================

    const suggestions = create(
        'div',
        's7-intro-suggestions'
    );

    const phrases = [

        'O instante passou. A memória ficou.',

        'Muito além do instante.',

        'Alguns momentos merecem durar para sempre.',

        'O tempo passa. As memórias permanecem.',

        'Cada imagem carrega uma história.',

        'Reviva o que fez esse momento único.'

    ];

    phrases.forEach(text => {

        const option = button(
            text,
            's7-intro-suggestion'
        );

        option.addEventListener('click', () => {

            phraseInput.value = text;

            updateCounter();
        });

        suggestions.append(option);
    });

    phraseField.append(suggestions);

    // ==============================================
    // DURAÇÃO
    // ==============================================

    const durationField = create(
        'div',
        's7-intro-editor-field'
    );

    const durationLabel = create(
        'label',
        '',
        'Duração da apresentação'
    );

    durationLabel.htmlFor =
        'studioIntroDuration';

    const durationSelect = create('select');

    durationSelect.id =
        'studioIntroDuration';

    for (
        let n = CONFIG.minDuration;
        n <= CONFIG.maxDuration;
        n++
    ) {

        durationSelect.add(

            new Option(

                n === 5
                    ? '5 segundos — recomendado'
                    : `${n} segundos`,

                String(n)
            )
        );
    }

    durationSelect.value = String(
        duration(album.intro_duration)
    );

    durationField.append(
        durationLabel,
        durationSelect
    );

    // ==============================================
    // FOTOGRAFIA SELECIONADA
    // ==============================================

    const selectedPreview = create(
        'div',
        's7-intro-selected-preview'
    );

    const selectedImage = create('img');

    selectedImage.src = LOGO;

    selectedImage.alt =
        'Fotografia selecionada';

    const selectedInfo = create(
        'div',
        's7-intro-selected-info'
    );

    const selectedLabel = create(
        'span',
        '',
        'FOTOGRAFIA DE ABERTURA'
    );

    const selectedName = create(
        'strong',
        '',
        'Logo S7 Studio'
    );

    selectedInfo.append(
        selectedLabel,
        selectedName
    );

    selectedPreview.append(
        selectedImage,
        selectedInfo
    );

    // ==============================================
    // SELEÇÃO DE FOTOGRAFIAS
    // ==============================================

    const photoField = create(
        'div',
        's7-intro-editor-field'
    );

    const search = create('input');

    search.type = 'search';

    search.placeholder =
        'Buscar fotografia pelo nome...';

    search.setAttribute(
        'aria-label',
        'Buscar fotografia'
    );

    const picker = create(
        'div',
        's7-intro-picker'
    );

    photoField.append(

        create(
            'label',
            '',
            'Selecione uma fotografia'
        ),

        search,

        selectedPreview,

        picker
    );

    // ==============================================
    // STATUS
    // ==============================================

    const message = create(
        'div',
        's7-intro-editor-status'
    );

    message.setAttribute(
        'role',
        'status'
    );

    function setMessage(
        text,
        error = false
    ) {

        message.textContent = text;

        message.dataset.error =
            String(error);
    }

    // ==============================================
    // BOTÕES
    // ==============================================

    const actions = create(
        'div',
        's7-intro-editor-actions'
    );

    const cancel = button('Cancelar');

    const previewButton = button(
        'Pré-visualizar',
        's7-intro-preview-button'
    );

    const save = button(
        'Salvar apresentação',
        's7-intro-save'
    );

    actions.append(
        cancel,
        previewButton,
        save
    );

    dialog.append(
        header,
        toggle,
        phraseField,
        durationField,
        photoField,
        message,
        actions
    );

    document.body.append(dialog);

    try {

        dialog.showModal();

    } catch (error) {

        dialog.remove();

        currentEditor = null;

        status(
            'Não foi possível abrir o editor.',
            'error'
        );

        return;
    }

    // ==============================================
    // CONTROLE DO EDITOR
    // ==============================================

    function closeEditor() {

        if (
            !saving &&
            !previewing &&
            dialog.open
        ) {
            dialog.close();
        }
    }

    close.addEventListener(
        'click',
        closeEditor
    );

    cancel.addEventListener(
        'click',
        closeEditor
    );

    dialog.addEventListener(
        'cancel',
        event => {

            if (saving || previewing) {
                event.preventDefault();
            }
        }
    );

    dialog.addEventListener(
        'close',
        () => {

            dialog.remove();

            if (currentEditor === dialog) {
                currentEditor = null;
            }
        }
    );

    function syncSelection() {

        picker.querySelectorAll(
            '.s7-intro-option'
        ).forEach(option => {

            const selected =
                (
                    option.dataset.path ||
                    null
                ) === selectedPath;

            option.classList.toggle(
                'is-selected',
                selected
            );

            option.setAttribute(
                'aria-pressed',
                String(selected)
            );
        });

        const selected = [
            ...picker.querySelectorAll(
                '.s7-intro-option'
            )
        ].find(option =>

            (
                option.dataset.path ||
                null
            ) === selectedPath
        );

        if (selected) {

            selectedImage.src =
                selected.querySelector('img')?.src ||
                LOGO;

            selectedName.textContent =
                selected.dataset.filename ||
                'Logo S7 Studio';

        } else {

            selectedImage.src = LOGO;

            selectedName.textContent =
                'Logo S7 Studio';
        }
    }

    function addPhotoOption(photo, url) {

        const option = button(
            '',
            's7-intro-option'
        );

        option.dataset.path =
            photo?.path || '';

        option.dataset.filename =
            photo?.filename ||
            'Usar apenas a logo';

        const image = create('img');

        image.src = url || LOGO;

        image.alt = '';

        image.loading = 'lazy';

        image.decoding = 'async';

        image.addEventListener(

            'error',

            () => {
                image.src = LOGO;
            },

            { once: true }
        );

        const checkmark = create(
            'span',
            's7-intro-option-check',
            '✓'
        );

        const label = create(
            'span',
            's7-intro-option-name',
            photo?.filename ||
            'Usar apenas a logo'
        );

        option.append(
            image,
            checkmark,
            label
        );

        option.addEventListener('click', () => {

            if (saving || previewing) {
                return;
            }

            selectedPath =
                photo?.path || null;

            enabled.checked = true;

            syncSelection();
        });

        picker.append(option);
    }

    // ==============================================
    // PESQUISA DE FOTOGRAFIAS
    // ==============================================

    function filterPhotos() {

        const term = search.value
            .trim()
            .toLowerCase();

        picker.querySelectorAll(
            '.s7-intro-option'
        ).forEach(option => {

            const name = (
                option.dataset.filename ||
                ''
            ).toLowerCase();

            option.hidden =
                !name.includes(term);
        });
    }

    search.addEventListener(
        'input',
        filterPhotos
    );

    // ==============================================
    // CARREGAMENTO DAS FOTOGRAFIAS
    // ==============================================

    save.disabled = true;

    previewButton.disabled = true;

    setMessage(
        'Carregando fotografias da coleção...'
    );

    addPhotoOption(null, LOGO);

    try {

        photos = await getAlbumPhotos(
            db,
            album
        );

        if (!dialog.open) return;

        if (

            selectedPath &&

            !photos.some(photo =>
                photo.path === selectedPath
            )

        ) {

            selectedPath = null;
        }

        const batchSize = CONFIG.batchSize;

        for (

            let i = 0;

            i < photos.length;

            i += batchSize

        ) {

            const batch = photos.slice(
                i,
                i + batchSize
            );

            let lifetime = 600;

            if (album.expires_at) {

                lifetime = Math.min(

                    lifetime,

                    Math.floor(
                        (
                            Date.parse(album.expires_at) -
                            Date.now()
                        ) / 1000
                    )
                );
            }

            if (lifetime <= 0) {

                throw new Error(
                    'Esta coleção está vencida.'
                );
            }

            const result = await db.storage

                .from(BUCKET)

                .createSignedUrls(

                    batch.map(photo =>
                        photo.path
                    ),

                    lifetime
                );

            const urls = check(result) || [];

            if (!dialog.open) return;

            const urlMap = new Map(

                urls.map(item => [

                    item.path,

                    item.signedUrl

                ])
            );

            batch.forEach(photo => {

                addPhotoOption(

                    photo,

                    urlMap.get(photo.path)
                );
            });

            syncSelection();

            filterPhotos();

            setMessage(

                `${Math.min(
                    i + batchSize,
                    photos.length
                )} de ${photos.length} fotografias carregadas.`

            );
        }

        loadingPhotos = false;

        syncSelection();

        setMessage(

            photos.length

                ? `${photos.length} fotografia(s) disponível(is).`

                : 'Nenhuma fotografia disponível. Você pode usar a logo.'

        );

        save.disabled = false;

        previewButton.disabled = false;

    } catch (error) {

        loadingPhotos = false;

        setMessage(

            error.message ||
            'Não foi possível carregar as fotografias.',

            true
        );

        // Mantém o salvamento bloqueado
        // se a coleção não foi carregada corretamente.

        save.disabled = true;

        previewButton.disabled = true;
    }

    // ==============================================
    // PRÉ-VISUALIZAÇÃO
    // ==============================================

    previewButton.addEventListener(

        'click',

        async () => {

            if (
                saving ||
                previewing ||
                loadingPhotos
            ) {
                return;
            }

            previewing = true;

            previewButton.disabled = true;

            save.disabled = true;

            try {

                // A apresentação possui seu próprio
                // diálogo modal e aparece sobre o editor.

                await showStudioIntro({

                    db,

                    album,

                    client,

                    preview: true,

                    photoPath:
                        selectedPath || '',

                    phrase:
                        phraseInput.value,

                    seconds:
                        durationSelect.value,

                    active:
                        () => dialog.open

                });

            } catch (error) {

                setMessage(

                    error.message ||
                    'Não foi possível reproduzir a apresentação.',

                    true
                );

            } finally {

                previewing = false;

                if (dialog.open) {

                    previewButton.disabled = false;

                    save.disabled = false;

                    previewButton.focus({
                        preventScroll: true
                    });
                }
            }
        }
    );

    // ==============================================
    // SALVAR CONFIGURAÇÕES
    // ==============================================

    save.addEventListener(

        'click',

        async () => {

            if (
                saving ||
                previewing ||
                loadingPhotos
            ) {
                return;
            }

            if (!available(album)) {

                setMessage(
                    'Esta coleção está indisponível.',
                    true
                );

                return;
            }

            if (

                selectedPath &&

                !photos.some(photo =>
                    photo.path === selectedPath
                )

            ) {

                setMessage(
                    'Selecione uma fotografia válida.',
                    true
                );

                return;
            }

            saving = true;

            const controls = [

                ...dialog.querySelectorAll(
                    'button, input, select'
                )

            ];

            const states = controls.map(
                element => ({

                    element,

                    disabled: element.disabled

                })
            );

            controls.forEach(element => {
                element.disabled = true;
            });

            save.textContent =
                'Salvando apresentação...';

            setMessage('');

            let saved = false;

            try {

                const result = await db.rpc(

                    'studio_save_intro',

                    {

                        p_album_id:
                            album.id,

                        p_photo_path:
                            selectedPath,

                        p_phrase:
                            normalizePhrase(
                                phraseInput.value
                            ),

                        p_enabled:
                            enabled.checked,

                        p_duration:
                            duration(
                                durationSelect.value
                            )
                    }
                );

                const data = check(result);

                if (!data?.success) {

                    throw new Error(

                        'Não foi possível salvar a apresentação.'

                    );
                }

                Object.assign(album, {

                    intro_photo_path:
                        data.intro_photo_path,

                    intro_phrase:
                        data.intro_phrase,

                    intro_enabled:
                        data.intro_enabled,

                    intro_duration:
                        data.intro_duration

                });

                saved = true;

                status(

                    'Abertura cinematográfica salva com sucesso.',

                    'success'
                );

            } catch (error) {

                setMessage(

                    error.message ||
                    'Erro ao salvar apresentação.',

                    true
                );

            } finally {

                saving = false;

                save.textContent =
                    'Salvar apresentação';

                states.forEach(
                    ({ element, disabled }) => {

                        element.disabled =
                            disabled;
                    }
                );
            }

            if (saved) {

                if (dialog.open) {
                    dialog.close();
                }

                try {

                    await onSaved(album);

                } catch (error) {

                    console.warn(

                        'Apresentação salva, mas a interface não foi atualizada:',

                        error
                    );
                }
            }
        }
    );
}