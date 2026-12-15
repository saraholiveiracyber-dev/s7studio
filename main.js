import { createClient } from '@supabase/supabase-js';
import { renderStudioGallery } from './gallery.js';
import './gallery.css';
import './media.css';

const db = createClient('https://miflbeqglqrgrnuqfemh.supabase.co', 'sb_publishable_n9Oc7ELRtisX1GdUODMChg_DnnSkv1h');
const CLIENT_SUFFIX = '@clientes.s7studio.example.com';
const BUCKET = 'studio-private';
const MAX_FILE_SIZE = 50 * 1024 * 1024;
const TYPES = {jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp',mp4:'video/mp4',mov:'video/quicktime',webm:'video/webm'};
let current = null, admin = false, albums = [], clients = [], processing = false, sessionVersion = 0, statusTimer;
const $ = id => document.getElementById(id);
function check(r) { if (r.error) throw r.error; return r.data; }
function friendlyError(e) {
    const m = String(e?.message || e || '');
    if (/invalid login credentials/i.test(m)) return 'Usuário ou senha incorretos.';
    if (/permission denied|row-level security/i.test(m)) return 'Você não possui permissão para esta operação.';
    if (/failed to fetch|networkerror|network request failed/i.test(m)) return 'Falha de conexão. Tente novamente.';
    if (/jwt expired|session expired/i.test(m)) return 'Sua sessão expirou. Acesse novamente.';
    if (/user already registered|duplicate key/i.test(m)) return 'Já existe um cadastro com essas informações.';
    if (/object not found/i.test(m)) return 'Arquivo indisponível.';
    if (/mime type|mime_type/i.test(m)) return 'Formato não autorizado no Storage.';
    if (/maximum allowed size|payload too large/i.test(m)) return 'Arquivo acima do limite do Storage.';
    return m || 'Não foi possível concluir a operação.';
}
function status(message = '', type = 'info') {
    clearTimeout(statusTimer);
    const el = $('status');
    let text = String(message || '').trim();
    const normalized = text.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
    if (type !== 'error' && /^(zip pronto|arquivo zip pronto|download iniciado|download concluido|download realizado|download finalizado|zip gerado|zip concluido|arquivo pronto para download|bem-vindo ao s7 studio)/.test(normalized)) text = '';
    if (type === 'error') text = friendlyError(text);
    else if (/^(preparando zip|gerando zip|compactando)/.test(normalized)) text = 'Preparando seus arquivos... ' + (text.match(/\d+%/)?.[0] || '');
    el.textContent = text;
    if (!text) { delete el.dataset.type; return; }
    el.dataset.type = type;
    if (type !== 'info') statusTimer = setTimeout(() => {el.textContent=''; delete el.dataset.type;}, type === 'error' ? 8000 : 3500);
}
const normalizeUsername = value => String(value || '').trim().toLowerCase();
const displayUsername = email => String(email || '').replace(/@clientes\.s7studio\.example\.com$/, '');
function resetSelect(select, placeholder) { const o = new Option(placeholder, '', true, true); o.disabled = true; select.replaceChildren(o); }
function bind(id, handler, loadingText) {
    const form = $(id);
    form.addEventListener('submit', async event => {
        event.preventDefault(); if (processing) return;
        const button = form.querySelector('button[type="submit"]');
        const original = button.textContent;
        const data = new FormData(form);
        const controls = [...form.elements].filter(el => !el.disabled);
        processing = true; controls.forEach(el => el.disabled = true);
        button.textContent = loadingText; $('logout').disabled = true;
        form.setAttribute('aria-busy','true'); status();
        try { await handler(data, button); }
        catch(e) { console.error(e); status(friendlyError(e),'error'); }
        finally { processing = false; controls.forEach(el => el.disabled = false); button.textContent = original; $('logout').disabled = false; form.removeAttribute('aria-busy'); }
    });
}
function requireAdmin() { if (!current || !admin) throw Error('Acesso administrativo não autorizado.'); }
function clearSessionView() {
    current = null; admin = false; albums = []; clients = [];
    $('admin').hidden = $('gallery').hidden = $('logout').hidden = true;
    document.querySelectorAll('dialog[open]').forEach(d => d.close());
    $('albumList').s7RenderToken = Symbol(); $('albumList').replaceChildren();
    resetSelect($('clients'),'Selecione um cliente'); resetSelect($('albums'),'Selecione uma coleção');
    ['clientForm','albumForm','uploadForm'].forEach(id => $(id).reset()); status();
}
async function refresh() {
    const version = ++sessionVersion; clearSessionView(); $('login').hidden = true;
    const {session} = check(await db.auth.getSession());
    if (version !== sessionVersion) return;
    if (!session) { $('login').hidden = false; return; }
    const {user} = check(await db.auth.getUser());
    if (version !== sessionVersion) return;
    current = user;
    if (!user) { $('login').hidden = false; return; }
    const allowed = check(await db.rpc('is_studio_admin'));
    if (version !== sessionVersion) return;
    admin = allowed === true; $('logout').hidden = false; $('admin').hidden = !admin; $('gallery').hidden = false;
    $('galleryTitle').textContent = admin ? 'Coleções cadastradas' : 'Minhas coleções';
    await load();
}
async function load() {
    if (!current) return;
    const version = sessionVersion;
    let query = db.from('studio_albums').select('*').order('created_at',{ascending:false});
    if (!admin) query = query.eq('client_id',current.id);
    const data = check(await query) || [];
    if (version !== sessionVersion) return;
    albums = data;
    if (admin) {
        const rows = check(await db.from('studio_clients').select('*').order('name')) || [];
        if (version !== sessionVersion) return;
        clients = rows; loadAdminSelects();
    }
    await renderStudioGallery({db,albums,clients,admin,list:$('albumList'),status:(m,t)=>{if(version===sessionVersion && current) status(m,t);}});
}
function loadAdminSelects() {
    const c = $('clients'), a = $('albums'), cv = c.value, av = a.value;
    resetSelect(c,'Selecione um cliente'); resetSelect(a,'Selecione uma coleção');
    clients.forEach(x=>c.add(new Option(`${x.name} — ${displayUsername(x.email)}`,x.id)));
    albums.forEach(x=>a.add(new Option(`${x.title} — ${clients.find(y=>y.id===x.client_id)?.name || 'Cliente'}`,x.id)));
    if(clients.some(x=>x.id===cv)) c.value=cv;
    if(albums.some(x=>x.id===av)) a.value=av;
}
async function reloadAfterChange(message) {
    const version = sessionVersion;
    try { await load(); } catch(e) { console.error(e); message += ' Atualize a página para visualizar as alterações.'; }
    if(version===sessionVersion && current) status(message,'success');
}
bind('loginForm',async form=>{
    const username = normalizeUsername(form.get('username')), password = String(form.get('password')||'');
    if(!username || !password) throw Error('Informe usuário e senha.');
    check(await db.auth.signInWithPassword({email:username.includes('@')?username:username+CLIENT_SUFFIX,password}));
    $('loginForm').reset(); await refresh();
},'Acessando...');
$('logout').addEventListener('click',async()=>{
    if(processing) return; processing=true; $('logout').disabled=true;
    try { check(await db.auth.signOut()); ++sessionVersion; clearSessionView(); location.reload(); }
    catch(e){status(friendlyError(e),'error');}
    finally{processing=false; $('logout').disabled=false;}
});
bind('clientForm',async form=>{
    requireAdmin();
    const name=String(form.get('name')||'').trim(), username=normalizeUsername(form.get('username')), password=String(form.get('password')||'');
    if(!name || name.length>120) throw Error('Informe um nome válido.');
    if(!/^[a-z0-9._-]{3,40}$/.test(username)) throw Error('Usuário inválido: use de 3 a 40 caracteres.');
    if(password.length<6 || new TextEncoder().encode(password).length>72) throw Error('Informe uma senha exclusiva de 6 a 72 bytes.');
    if(clients.some(c=>displayUsername(c.email).toLowerCase()===username)) throw Error('Este usuário já está cadastrado.');
    const result=await db.functions.invoke('studio-create-client',{body:{name,username,password}});
    if(result.error){let message=result.error.message; try{const body=await result.error.context.json(); message=body.error||body.message||message;}catch{} throw Error(message);}
    if(result.data?.error) throw Error(result.data.error);
    $('clientForm').reset(); await reloadAfterChange('Cliente cadastrado com sucesso.');
    if(clients.some(c=>c.id===result.data?.id)) $('clients').value=result.data.id;
},'Cadastrando...');
bind('albumForm',async form=>{
    requireAdmin(); const clientId=form.get('client'), title=String(form.get('title')||'').trim();
    if(!clients.some(c=>c.id===clientId)) throw Error('Selecione um cliente válido.');
    if(!title || title.length>150) throw Error('Informe um nome válido para a coleção.');
    const album=check(await db.from('studio_albums').insert({client_id:clientId,title}).select().single());
    $('albumForm').reset(); await reloadAfterChange('Coleção criada com sucesso.');
    if(albums.some(a=>a.id===album.id)) $('albums').value=album.id;
},'Criando coleção...');
bind('uploadForm',async(form,button)=>{
    requireAdmin(); const version=sessionVersion;
    const album=albums.find(a=>a.id===form.get('album'));
    if(!album) throw Error('Selecione uma coleção válida.');
    const files=form.getAll('photos').filter(f=>f instanceof File && f.name);
    if(!files.length) throw Error('Selecione pelo menos um arquivo.');
    const validated=files.map(file=>{
        const ext=file.name.split('.').pop().toLowerCase(), type=TYPES[ext];
        if(!type || (file.type && file.type!=='application/octet-stream' && file.type!==type)) throw Error(`Formato não permitido: ${file.name}`);
        if(!file.size || file.size>MAX_FILE_SIZE) throw Error(`Arquivo vazio ou acima de 50 MB: ${file.name}`);
        return {file,type,ext};
    });
    let uploaded=0;
    const bucket=db.storage.from(BUCKET);
    try {
        for(const {file,type,ext} of validated){
            if(version!==sessionVersion) throw Error('Sessão encerrada.');
            button.textContent=`Enviando ${uploaded+1}/${files.length}...`;
            status(`Enviando mídias · ${uploaded+1} de ${files.length}`);
            const path=`${album.client_id}/${album.id}/${crypto.randomUUID()}.${ext}`;
            check(await bucket.upload(path,file,{contentType:type,upsert:false}));
            const result=await db.from('studio_photos').insert({album_id:album.id,path,filename:file.name});
            if(result.error){const cleanup=await bucket.remove([path]); if(cleanup.error) console.error('Falha na limpeza:',cleanup.error); throw result.error;}
            uploaded++;
        }
    } catch(e){
        const input=$('photos'); input.value=''; input.dispatchEvent(new Event('change',{bubbles:true}));
        if(version===sessionVersion) try{await load();}catch(err){console.error(err);}
        throw Error(`${uploaded} de ${files.length} arquivos enviados. ${friendlyError(e)} Selecione apenas os restantes.`);
    }
    $('uploadForm').reset(); button.textContent='Atualizando galeria...';
    await reloadAfterChange(`${uploaded} arquivo(s) disponibilizado(s) com sucesso.`);
    if(albums.some(a=>a.id===album.id)) $('albums').value=album.id;
},'Preparando envio...');
db.auth.onAuthStateChange(event=>{if(event==='SIGNED_OUT'){++sessionVersion;clearSessionView();$('login').hidden=false;}});
refresh().catch(e=>{console.error(e);$('admin').hidden=true;$('gallery').hidden=true;$('login').hidden=!!current;$('logout').hidden=!current;status(friendlyError(e),'error');});
