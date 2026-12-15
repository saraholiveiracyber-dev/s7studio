
import './studio-intro.css';

// ==========================================
// S7 STUDIO — CINEMATIC EXPERIENCE
// Audiovisual por Sarah Oliveira
// Desenvolvido por @s7systems
// ==========================================

const BUCKET = 'studio-private';

const DEFAULT_PHRASE =
    'O instante passou. A memória ficou.';

let currentIntro = null;
let currentEditor = null;

const viewedAlbums = new Set();

function create(tag, className = '', text = '') {

    const el = document.createElement(tag);

    if (className) el.className = className;

    if (text) el.textContent = text;

    return el;
}

function button(label, className = '') {

    const el = create('button', className, label);

    el.type = 'button';

    return el;
}

function check(result) {

    if (result.error) throw result.error;

    return result.data;
}

function validPhoto(photo, album) {

    return Boolean(
        photo?.path &&
        /\.(jpg|jpeg|png|webp)$/i.test(
            photo.filename || ''
        ) &&
        photo.path.startsWith(
            `${album.client_id}/${album.id}/`
        )
    );
}

function available(album) {

    if (!album || album.cleanup_started_at) {
        return false;
    }

    if (!album.expires_at) return true;

    const expires = Date.parse(album.expires_at);

    return Number.isFinite(expires) &&
        expires > Date.now();
}

function duration(value) {

    const seconds = Number(value);

    return Number.isFinite(seconds)
        ? Math.max(2, Math.min(6, seconds))
        : 3;
}

async function signedPhoto(db, path, album) {

    if (!path || !available(album)) return '';

    const prefix =
        `${album.client_id}/${album.id}/`;

    if (!path.startsWith(prefix)) return '';

    let seconds = 120;

    if (album.expires_at) {

        const remaining = Math.floor(
            (Date.parse(album.expires_at) -
                Date.now()) / 1000
        );

        if (remaining <= 0) return '';

        seconds = Math.min(seconds, remaining);
    }

    const data = check(
        await db.storage
            .from(BUCKET)
            .createSignedUrl(path, seconds)
    );

    return data?.signedUrl || '';
}

function waitForImage(image, url) {

    return new Promise(resolve => {

        let finished = false;

        const finish = success => {

            if (finished) return;

            finished = true;

            clearTimeout(timer);

            image.onload = null;
            image.onerror = null;

            resolve(success);
        };

        const timer = setTimeout(
            () => finish(false),
            4000
        );

        image.onload = () => finish(true);

        image.onerror = () => finish(false);

        image.src = url;
    });
}

// ==========================================
// ENCERRAR APRESENTAÇÃO
// ==========================================

export function closeStudioIntro() {

    if (!currentIntro) return;

    const intro = currentIntro;

    currentIntro = null;

    intro.finish();
}

export function resetStudioIntro() {

    closeStudioIntro();

    viewedAlbums.clear();

    if (currentEditor?.open) {
        currentEditor.close();
    }
}

// ==========================================
// APRESENTAÇÃO CINEMATOGRÁFICA
// ==========================================

export async function showStudioIntro({

    db,
    album,
    preview = false,
    photoPath,
    phrase,
    seconds,
    ready = Promise.resolve(),
    active = () => true

}) {

    if (!album || !available(album)) return;

    if (!active()) return;

    if (!preview) {

        if (!album.intro_enabled) return;

        if (viewedAlbums.has(album.id)) return;

        viewedAlbums.add(album.id);
    }

    closeStudioIntro();

    const root = create('div', 's7-intro');

    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute(
        'aria-label',
        'Apresentação da coleção'
    );

    const background = create(
        'div',
        's7-intro-background'
    );

    const photo = create(
        'img',
        's7-intro-photo'
    );

    photo.alt = '';
    photo.hidden = true;

    const overlay = create(
        'div',
        's7-intro-overlay'
    );

    const brand = create(
        'div',
        's7-intro-brand'
    );

    const logo = create('img');

    logo.src = '/logo.png';
    logo.alt = 'S7 Studio';

    brand.append(
        logo,
        create('span', '', 'PRIVATE COLLECTION')
    );

    const content = create(
        'div',
        's7-intro-content'
    );

    const title = create(
        'h2',
        '',
        String(
            phrase ??
            album.intro_phrase ??
            DEFAULT_PHRASE
        ).trim() || DEFAULT_PHRASE
    );

    const loading = create(
        'div',
        's7-intro-loading'
    );

    loading.setAttribute('role', 'status');

    loading.append(
        create('span', 's7-intro-spinner'),
        create(
            'span',
            '',
            preview
                ? 'Pré-visualização'
                : 'Carregando sua galeria...'
        )
    );

    const track = create(
        'div',
        's7-intro-track'
    );

    track.setAttribute('aria-hidden', 'true');

    track.append(
        create('div', 's7-intro-progress')
    );

    content.append(title, loading, track);

    const footer = create(
        'div',
        's7-intro-footer'
    );

    footer.append(
        document.createTextNode('Audiovisual por '),
        create('strong', '', 'Sarah Oliveira')
    );

    const skip = button(
        preview ? 'Fechar' : 'Pular',
        's7-intro-skip'
    );

    root.append(
        background,
        photo,
        overlay,
        brand,
        content,
        footer,
        skip
    );

    const previousOverflow =
        document.body.style.overflow;

    const previousFocus =
        document.activeElement;

    const siblings = [
        ...document.body.children
    ].filter(el =>
        !['SCRIPT', 'STYLE'].includes(el.tagName)
    );

    const previousInert = siblings.map(el => ({
        el,
        inert: el.inert
    }));

    siblings.forEach(el => {
        el.inert = true;
    });

    document.body.append(root);

    document.body.style.overflow = 'hidden';

    skip.focus();

    let closed = false;
    let timer;
    let safetyTimer;
    let resolveFinished;

    const finished = new Promise(resolve => {
        resolveFinished = resolve;
    });

    function finish() {

        if (closed) return;

        closed = true;

        clearTimeout(timer);
        clearTimeout(safetyTimer);

        root.removeEventListener(
            'keydown',
            handleKey
        );

        photo.removeAttribute('src');

        root.remove();

        previousInert.forEach(({ el, inert }) => {
            el.inert = inert;
        });

        document.body.style.overflow =
            previousOverflow;

        if (currentIntro?.root === root) {
            currentIntro = null;
        }

        if (previousFocus?.isConnected) {
            previousFocus.focus();
        }

        resolveFinished();
    }

    function handleKey(event) {

        if (event.key === 'Escape') {
            finish();
        }

        if (event.key === 'Tab') {
            event.preventDefault();
            skip.focus();
        }
    }

    currentIntro = { root, finish };

    root.addEventListener(
        'keydown',
        handleKey
    );

    skip.addEventListener('click', finish);

    // Evita bloquear o cliente indefinidamente.

    safetyTimer = setTimeout(finish, 20000);

    async function start() {

        const path =
            photoPath ?? album.intro_photo_path;

        try {

            if (path) {

                const url = await signedPhoto(
                    db,
                    path,
                    album
                );

                if (closed || !active()) {
                    finish();
                    return;
                }

                if (url) {

                    const loaded = await waitForImage(
                        photo,
                        url
                    );

                    if (closed || !active()) {
                        finish();
                        return;
                    }

                    if (loaded) {

                        photo.hidden = false;

                        background.style.backgroundImage =
                            `url(${JSON.stringify(url)})`;
                    }
                }
            }

        } catch (error) {

            // Mantém a logo quando a fotografia
            // estiver indisponível.

            console.warn(
                'Abertura sem fotografia:',
                error
            );
        }

        if (closed || !active()) {
            finish();
            return;
        }

        const minimumTime = new Promise(resolve => {

            timer = setTimeout(
                resolve,
                duration(
                    seconds ?? album.intro_duration
                ) * 1000
            );
        });

        await Promise.all([
            minimumTime,
            Promise.resolve(ready).catch(() => {})
        ]);

        if (closed || !active()) {
            finish();
            return;
        }

        root.classList.add('is-leaving');

        timer = setTimeout(finish, 450);
    }

    start().catch(finish);

    return finished;
}

// ==========================================
// CARREGAR FOTOGRAFIAS DO ÁLBUM
// ==========================================

async function getAlbumPhotos(db, album) {

    const photos = [];

    const pageSize = 500;

    for (let offset = 0; ; offset += pageSize) {

        const rows = check(

            await db
                .from('studio_photos')
                .select('id,album_id,path,filename')
                .eq('album_id', album.id)
                .order('path')
                .range(
                    offset,
                    offset + pageSize - 1
                )

        ) || [];

        photos.push(
            ...rows.filter(
                photo => validPhoto(photo, album)
            )
        );

        if (rows.length < pageSize) break;
    }

    return photos;
}

// ==========================================
// EDITOR ADMINISTRATIVO
// ==========================================

export async function openStudioIntroEditor({

    db,
    album,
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

    if (currentEditor?.open) return;

    const dialog = create(
        'dialog',
        's7-intro-editor'
    );

    dialog.setAttribute(
        'aria-label',
        'Personalizar abertura'
    );

    currentEditor = dialog;

    let selectedPath =
        album.intro_photo_path || null;

    let saving = false;

    const header = create(
        'div',
        's7-intro-editor-header'
    );

    const heading = create('div');

    heading.append(
        create('h2', '', 'Personalizar abertura'),
        create('p', '', album.title)
    );

    const close = button('×', 's7-intro-close');

    close.setAttribute(
        'aria-label',
        'Fechar configurações'
    );

    header.append(heading, close);

    const toggle = create(
        'label',
        's7-intro-toggle'
    );

    const enabled = create('input');

    enabled.type = 'checkbox';

    enabled.checked = Boolean(
        album.intro_enabled
    );

    toggle.append(
        enabled,
        create(
            'span',
            '',
            'Ativar abertura cinematográfica'
        )
    );

    const phraseField = create(
        'div',
        's7-intro-editor-field'
    );

    const phraseLabel = create(
        'label',
        '',
        'Frase de apresentação'
    );

    phraseLabel.htmlFor = 'studioIntroPhrase';

    const phraseInput = create('input');

    phraseInput.id = 'studioIntroPhrase';
    phraseInput.type = 'text';
    phraseInput.maxLength = 120;

    phraseInput.value =
        album.intro_phrase || DEFAULT_PHRASE;

    phraseField.append(
        phraseLabel,
        phraseInput
    );

    const durationField = create(
        'div',
        's7-intro-editor-field'
    );

    const durationLabel = create(
        'label',
        '',
        'Duração da abertura'
    );

    durationLabel.htmlFor =
        'studioIntroDuration';

    const durationSelect = create('select');

    durationSelect.id =
        'studioIntroDuration';

    for (let n = 2; n <= 6; n++) {

        durationSelect.add(
            new Option(`${n} segundos`, n)
        );
    }

    durationSelect.value = String(
        duration(album.intro_duration)
    );

    durationField.append(
        durationLabel,
        durationSelect
    );

    const photoField = create(
        'div',
        's7-intro-editor-field'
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
        picker
    );

    const message = create(
        'div',
        's7-intro-editor-status'
    );

    message.setAttribute('role', 'status');

    const actions = create(
        'div',
        's7-intro-editor-actions'
    );

    const cancel = button('Cancelar');

    const preview = button('Pré-visualizar');

    const save = button(
        'Salvar apresentação',
        's7-intro-save'
    );

    actions.append(cancel, preview, save);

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

    dialog.showModal();

    function setMessage(text, error = false) {

        message.textContent = text;

        message.dataset.error = String(error);
    }

    function closeEditor() {

        if (!saving && dialog.open) {
            dialog.close();
        }
    }

    close.addEventListener('click', closeEditor);

    cancel.addEventListener('click', closeEditor);

    dialog.addEventListener('cancel', event => {

        if (saving) event.preventDefault();
    });

    dialog.addEventListener('close', () => {

        dialog.remove();

        if (currentEditor === dialog) {
            currentEditor = null;
        }
    });

    function syncSelection() {

        picker.querySelectorAll('button')
            .forEach(option => {

                const selected =
                    (option.dataset.path || null) ===
                    selectedPath;

                option.classList.toggle(
                    'is-selected',
                    selected
                );

                option.setAttribute(
                    'aria-pressed',
                    String(selected)
                );
            });
    }

    function addPhotoOption(photo, url) {

        const option = button(
            '',
            's7-intro-option'
        );

        option.dataset.path =
            photo?.path || '';

        const image = create('img');

        image.src = url || '/logo.png';

        image.alt =
            photo?.filename || 'Logo do S7 Studio';

        image.loading = 'lazy';

        image.addEventListener(
            'error',
            () => {
                image.src = '/logo.png';
            },
            { once: true }
        );

        option.append(
            image,
            create(
                'span',
                '',
                photo?.filename || 'Usar apenas a logo'
            )
        );

        option.addEventListener('click', () => {

            if (saving) return;

            selectedPath = photo?.path || null;

            enabled.checked = true;

            syncSelection();
        });

        picker.append(option);
    }

    save.disabled = true;

    preview.disabled = true;

    setMessage('Carregando fotografias...');

    addPhotoOption(null, '/logo.png');

    try {

        const photos = await getAlbumPhotos(
            db,
            album
        );

        if (!dialog.open) return;

        if (
            selectedPath &&
            !photos.some(
                photo => photo.path === selectedPath
            )
        ) {
            selectedPath = null;
        }

        const batchSize = 100;

        for (
            let i = 0;
            i < photos.length;
            i += batchSize
        ) {

            const batch = photos.slice(
                i,
                i + batchSize
            );

            const urls = check(

                await db.storage
                    .from(BUCKET)
                    .createSignedUrls(
                        batch.map(photo => photo.path),
                        600
                    )

            ) || [];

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
        }

        syncSelection();

        setMessage(
            `${photos.length} fotografia(s) disponível(is).`
        );

        save.disabled = false;

        preview.disabled = false;

    } catch (error) {

        setMessage(
            error.message ||
            'Não foi possível carregar as fotografias.',
            true
        );
    }

    // ======================================
    // PRÉ-VISUALIZAÇÃO
    // ======================================

    preview.addEventListener('click', async () => {

        if (saving) return;

        // Suspende o diálogo modal para permitir
        // que a apresentação apareça sobre a página.

        dialog.hidden = true;

        const wasModal = dialog.matches(':modal');

        // A apresentação usa um diálogo próprio
        // quando a configuração está aberta.

        const previewDialog = create('dialog');

        previewDialog.style.cssText = `
            position:fixed;
            inset:0;
            width:100%;
            height:100%;
            max-width:none;
            max-height:none;
            margin:0;
            padding:0;
            border:0;
            background:#05070c;
        `;

        document.body.append(previewDialog);

        previewDialog.showModal();

        try {

            const task = showStudioIntro({

                db,

                album,

                preview: true,

                photoPath: selectedPath || '',

                phrase: phraseInput.value,

                seconds: durationSelect.value

            });

            const introRoot =
                document.querySelector('.s7-intro');

            if (introRoot) {
                previewDialog.append(introRoot);
            }

            previewDialog.inert = false;

            await task;

        } finally {

            previewDialog.close();
            previewDialog.remove();

            if (dialog.isConnected) {

                dialog.hidden = false;

                if (wasModal && !dialog.open) {
                    dialog.showModal();
                }
            }
        }
    });

    // ======================================
    // SALVAR CONFIGURAÇÕES
    // ======================================

    save.addEventListener('click', async () => {

        if (saving) return;

        saving = true;

        const controls = [
            ...dialog.querySelectorAll(
                'button, input, select'
            )
        ];

        const states = controls.map(el => ({
            el,
            disabled: el.disabled
        }));

        controls.forEach(el => {
            el.disabled = true;
        });

        save.textContent = 'Salvando...';

        setMessage('');

        try {

            const data = check(

                await db.rpc('studio_save_intro', {

                    p_album_id: album.id,

                    p_photo_path: selectedPath,

                    p_phrase: phraseInput.value.trim()
                        || DEFAULT_PHRASE,

                    p_enabled: enabled.checked,

                    p_duration: duration(
                        durationSelect.value
                    )

                })

            );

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

            saving = false;

            dialog.close();

            status(
                'Apresentação salva com sucesso.',
                'success'
            );

            await onSaved(album);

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

            states.forEach(({ el, disabled }) => {
                el.disabled = disabled;
            });
        }
    });
}
