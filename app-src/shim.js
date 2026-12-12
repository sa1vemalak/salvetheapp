/* salvetheapp on Firebase.
   Every band has its own private space: bands/{band}/(songs, layout, ann, versions, shows/{show}/logic).
   The app keeps talking to the same small window.claude API (db / user); this file maps its collections onto the
   band and show that are open, and shows the entry screens (login, create a band, accept an invite, pick a show). */
import { initializeApp } from 'firebase/app';
import { getFirestore, initializeFirestore, persistentLocalCache, persistentMultipleTabManager, collection, doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, onSnapshot, query, where, writeBatch, increment, deleteField, FieldPath } from 'firebase/firestore';
import { getStorage, ref as sref, uploadBytesResumable, getDownloadURL } from 'firebase/storage';
import { getAuth, onAuthStateChanged, GoogleAuthProvider, signInWithPopup, signInWithRedirect, signOut, sendSignInLinkToEmail, isSignInWithEmailLink, signInWithEmailLink, signInWithCustomToken, createUserWithEmailAndPassword, signInWithEmailAndPassword, sendPasswordResetEmail, sendEmailVerification, updateProfile } from 'firebase/auth';

const app = initializeApp({
  apiKey: 'AIzaSyDItCDsH2QN_DCVHfnK27qkQTVu0WJcf90',
  authDomain: 'salvetheapp-3cceb.firebaseapp.com',
  projectId: 'salvetheapp-3cceb',
  storageBucket: 'salvetheapp-3cceb.firebasestorage.app',
  messagingSenderId: '560061082405',
  appId: '1:560061082405:web:09f6f362ac4ff97fdc48cc',
});
let fs;
try { fs = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) }); }
catch { fs = getFirestore(app); }
const auth = getAuth(app);
const storage = getStorage(app);

// Firestore can't hold an array directly inside an array, so inner arrays are stored as { __a: [...] }.
const enc = v => Array.isArray(v) ? v.map(x => Array.isArray(x) ? { __a: enc(x) } : enc(x))
  : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, enc(x)])) : v;
const dec = v => Array.isArray(v) ? v.map(dec)
  : v && typeof v === 'object' ? (Object.keys(v).length === 1 && Array.isArray(v.__a) ? dec(v.__a) : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, dec(x)]))) : v;

/* ---------------- where the open band and show live ---------------- */
const CTX = { user: null, band: null, bandName: '', show: null, showName: '', role: null, order: [], estante: '', lider: false, ensaio: false };
const LS = 'salve:last';
const remember = () => { try { localStorage.setItem(LS, JSON.stringify({ band: CTX.band, show: CTX.show })); } catch {} };
const recall = () => { try { return JSON.parse(localStorage.getItem(LS) || 'null'); } catch { return null; } };

function mapPath(p) {
  const b = `bands/${CTX.band}`;
  if (p === 'songs' || p === 'layout' || p === 'ann' || p === 'versions') return `${b}/${p}`;
  if (p === 'logic') return `${b}/shows/${CTX.show}/logic`;
  if (p === 'regente') return `${b}/shows/${CTX.show}/regente`;
  const m = /^data\/users\/([^/]+)$/.exec(p);
  if (m) return `users/${m[1]}/ann-${CTX.band}`;   // each person's private notes, per band
  return `${b}/${p}`;
}
const wrapDoc = (s, extra) => ({ id: s.id, exists: s.exists(), data: () => s.exists() ? { ...dec(s.data()), ...(extra ? extra(s.id) : {}) } : undefined });
function coll(appPath, filters = []) {
  const path = mapPath(appPath);
  const ref = () => filters.length ? query(collection(fs, path), ...filters.map(([f, v]) => where(f, '==', v))) : collection(fs, path);
  // the song list is the open show's songs, in the show's order
  const isSongs = appPath === 'songs';
  const extra = isSongs ? id => ({ order: CTX.order.indexOf(id) + 1 }) : null;
  const keep = isSongs ? d => CTX.order.includes(d.id) : () => true;
  return {
    doc: id => {
      const d = doc(fs, path, id);
      return {
        get: () => getDoc(d).then(s => wrapDoc(s, extra)),
        set: v => setDoc(d, enc(isSongs ? stripOrder(v) : v)),
        update: v => updateDoc(d, enc(isSongs ? stripOrder(v) : v)),
        delete: () => deleteDoc(d),
      };
    },
    where: (f, op, v) => coll(appPath, [...filters, [f, v]]),
    onSnapshot: (cb, err) => {
      let last = null;
      const fire = snap => { if (!snap) return; last = snap; const docs = snap.docs.filter(keep).map(s => wrapDoc(s, extra));
        cb({ docs, metadata: { fromCache: snap.metadata.fromCache }, docChanges: () => snap.docChanges().filter(c => keep(c.doc)).map(c => ({ type: c.type, doc: wrapDoc(c.doc, extra) })) }); };
      const un = onSnapshot(ref(), { includeMetadataChanges: false }, fire, err);
      if (isSongs) showListeners.add(() => fire(last));
      return un;
    },
  };
}
const stripOrder = v => { const { order, ...rest } = v || {}; return rest; };
const showListeners = new Set();

/* ---------------- bands, shows, invites ---------------- */
const slug = t => (t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'item';
const code = () => Array.from(crypto.getRandomValues(new Uint8Array(9)), b => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('');

async function myBands() {
  const u = await getDoc(doc(fs, 'users', CTX.user.uid));
  const bands = (u.exists() && u.data().bands) || {};
  return Object.entries(bands).map(([id, v]) => ({ id, name: v.name || id, role: v.role }));
}
async function noteBand(id, name, role) {
  await setDoc(doc(fs, 'users', CTX.user.uid), { bands: { [id]: { name, role } }, email: CTX.user.email || '', name: CTX.user.displayName || '' }, { merge: true });
}
// a band the person was taken out of (or that was deleted) leaves their list of bands
async function forgetBand(id) {
  await updateDoc(doc(fs, 'users', CTX.user.uid), new FieldPath('bands', id), deleteField()).catch(() => {});
}
// signup is invite-only for now: a new band needs an access code, unless signup is open or the person is an app admin
async function signupState() {
  const [cfg, adm] = await Promise.all([getDoc(doc(fs, 'config', 'app')).catch(() => null), getDoc(doc(fs, 'admins', CTX.user.uid)).catch(() => null)]);
  return { open: !!(cfg && cfg.exists() && cfg.data().cadastroAberto), admin: !!(adm && adm.exists()) };
}
async function createBand(name, codigo) {
  const id = slug(name) + '-' + code().slice(0, 5);  // other bands can't be read, so never reuse a name as is
  const band = { name, owner: CTX.user.uid, createdAt: Date.now() };
  const st = await signupState();
  const b = writeBatch(fs);
  if (!st.open && !st.admin) {
    const c = String(codigo || '').trim().toUpperCase();
    if (!c) throw new Error('Digite o código de acesso.');
    const cd = await getDoc(doc(fs, 'codigos', c)).catch(() => null);
    if (!cd || !cd.exists()) throw new Error('Código de acesso não encontrado. Confira as letras.');
    const d = cd.data();
    if (!d.ativo) throw new Error('Este código de acesso foi desativado.');
    if (d.usados >= d.limite) throw new Error('Este código de acesso já foi usado o número máximo de vezes.');
    band.codigo = c;
    b.update(doc(fs, 'codigos', c), { usados: increment(1), ultimaBanda: id });
  }
  b.set(doc(fs, 'bands', id), band);
  await b.commit();
  await setDoc(doc(fs, 'bands', id, 'members', CTX.user.uid), { role: 'dono', name: CTX.user.displayName || '', email: CTX.user.email || '', joinedAt: Date.now() });
  await noteBand(id, name, 'dono');
  const show = await createShow(id, 'Meu primeiro show');
  return { id, show };
}
// app admin: access codes and the signup switch
async function listCodes() { const s = await getDocs(collection(fs, 'codigos')); return s.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (b.criadoEm || 0) - (a.criadoEm || 0)); }
async function newCode(limite, nota) {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let c = '';
  crypto.getRandomValues(new Uint8Array(8)).forEach(x => { c += abc[x % abc.length]; });
  await setDoc(doc(fs, 'codigos', c), { ativo: true, limite: Math.max(1, Math.min(10000, limite | 0 || 1)), usados: 0, nota: String(nota || '').slice(0, 200), criadoEm: Date.now() });
  return c;
}
const setCodeActive = (c, ativo) => updateDoc(doc(fs, 'codigos', c), { ativo });
const setSignupOpen = open => setDoc(doc(fs, 'config', 'app'), { cadastroAberto: !!open });
// admin panel icon on the home screen: is there someone who signed up after the owner last opened the panel?
async function novosCadastros() {
  const a = await getDoc(doc(fs, 'admins', CTX.user.uid)).catch(() => null);
  if (!a || !a.exists()) return null;
  const visto = Number(a.data().painelVistoEm) || 0;
  const [s, b] = await Promise.all([getDocs(query(collection(fs, 'cadastros'), where('em', '>', visto))).catch(() => null),
    getDocs(query(collection(fs, 'pedidosBeta'), where('status', '==', 'novo'))).catch(() => null)]);   // beta requests waiting
  return { admin: true, novos: (s ? s.docs.filter(d => d.id !== CTX.user.uid).length : 0) + (b ? b.size : 0) };
}
// news for this person from the app (server/functions/avisos.js writes users/{uid}/avisos/{id}; today: "uso ilimitado liberado").
// Only they read it; "Ok" marks it seen so it shows only once, on any device.
async function novidades() {
  if (!CTX.user) return [];
  const s = await getDocs(query(collection(fs, 'users', CTX.user.uid, 'avisos'), where('visto', '==', false))).catch(() => null);
  return s ? s.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (a.em || 0) - (b.em || 0)) : [];
}
// notices from the app owner to everyone (comunicados/{id}, written by the server; the last 30 days). Works signed out too.
async function comunicados() {
  const s = await getDocs(query(collection(fs, 'comunicados'), where('em', '>', Date.now() - 30 * 864e5))).catch(() => null);
  return s ? s.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (a.em || 0) - (b.em || 0)) : [];
}
const novidadeVista = id => updateDoc(doc(fs, 'users', CTX.user.uid, 'avisos', String(id)), { visto: true, vistoEm: Date.now() });
// the app team (admins + partners such as the band's arranger): suggestions, the AI arranger's rules and lessons
async function teamState() {
  const [adm, eq] = await Promise.all([getDoc(doc(fs, 'admins', CTX.user.uid)).catch(() => null), getDoc(doc(fs, 'equipe', CTX.user.uid)).catch(() => null)]);
  const admin = !!(adm && adm.exists()), partner = !!(eq && eq.exists());
  return { team: admin || partner, admin, papel: partner ? (eq.data().papel || '') : (admin ? 'admin' : '') };
}
const me = () => ({ uid: CTX.user.uid, nome: (CTX.user.displayName || CTX.user.email || '').slice(0, 80) });
const byNewest = k => (a, b) => (b[k] || 0) - (a[k] || 0);
const team = {
  watchSugestoes: cb => onSnapshot(collection(fs, 'sugestoes'), s => cb(s.docs.map(d => ({ id: d.id, ...d.data() })).sort(byNewest('criadoEm'))), () => cb(null)),
  addSugestao: texto => setDoc(doc(collection(fs, 'sugestoes')), { texto: String(texto).slice(0, 2000), ...me(), criadoEm: Date.now(), status: 'nova' }),
  setSugestao: (id, status, resposta) => updateDoc(doc(fs, 'sugestoes', id), { status, ...(resposta != null ? { resposta: String(resposta).slice(0, 2000) } : {}), atualizadoEm: Date.now() }),
  delSugestao: id => deleteDoc(doc(fs, 'sugestoes', id)),
  regras: () => getDoc(doc(fs, 'treino', 'regras')).then(d => d.exists() ? d.data() : null),
  async salvarRegras(texto) {  // keeps the text it replaces, so any edit can be undone
    const now = Date.now(), m = me();
    await setDoc(doc(fs, 'treino', 'regras', 'versoes', String(now)), { texto, uid: m.uid, nome: m.nome, em: now });
    await setDoc(doc(fs, 'treino', 'regras'), { texto, uid: m.uid, nome: m.nome, atualizadoEm: now });
  },
  versoes: () => getDocs(collection(fs, 'treino', 'regras', 'versoes')).then(s => s.docs.map(d => ({ id: d.id, ...d.data() })).sort(byNewest('em'))),
  watchLicoes: cb => onSnapshot(collection(fs, 'treino', 'regras', 'licoes'), s => cb(s.docs.map(d => ({ id: d.id, ...d.data() })).sort(byNewest('criadoEm'))), () => cb(null)),
  addLicao: (texto, musica) => setDoc(doc(collection(fs, 'treino', 'regras', 'licoes')), { texto: String(texto).slice(0, 1500), ...(musica ? { musica: String(musica).slice(0, 120) } : {}), ...me(), criadoEm: Date.now(), ativa: true }),
  setLicao: (id, ativa, texto) => updateDoc(doc(fs, 'treino', 'regras', 'licoes', id), { ativa: !!ativa, texto: String(texto).slice(0, 1500) }),
  delLicao: id => deleteDoc(doc(fs, 'treino', 'regras', 'licoes', id)),
};
/* "Sugerir melhoria / Relatar problema": anyone signed in, from any band. The optional screenshot goes first to the
   sender's own folder (sugestoes/{uid}/...), then the suggestion with where it was sent from. Only the app owner
   reads the list (equipe.html); the jury (function juri) gives its verdict on the server. */
async function sugerir({ tipo, texto, tela, aparelho, erros, foto }) {
  const u = CTX.user; if (!u) throw new Error('sem login');
  const ref = doc(collection(fs, 'sugestoes'));
  const d = { texto: String(texto || '').trim().slice(0, 2000), ...me(), criadoEm: Date.now(), status: 'nova', tipo: tipo === 'problema' ? 'problema' : 'melhoria' };
  if (CTX.band) { d.banda = String(CTX.band).slice(0, 120); if (CTX.bandName) d.bandaNome = String(CTX.bandName).slice(0, 80); if (CTX.role) d.papel = String(CTX.role).slice(0, 20); }
  if (tela) d.tela = String(tela).slice(0, 300);
  if (aparelho) d.aparelho = String(aparelho).slice(0, 300);
  if (erros) d.erros = String(erros).slice(0, 2000);
  if (foto) {
    const path = `sugestoes/${u.uid}/${ref.id}.jpg`;
    await uploadBytesResumable(sref(storage, path), foto, { contentType: foto.type || 'image/jpeg' });
    d.foto = path;
  }
  await setDoc(ref, d);
  return ref.id;
}
// files (scores and sources) go to the band's folder in Cloud Storage; only band members can open the links' folder by rules
function uploadFile(file, opts = {}) {
  if (!CTX.band) return Promise.reject(new Error('sem banda'));
  if (file.size > 200 * 1024 * 1024) return Promise.reject(Object.assign(new Error('grande demais'), { code: 'too_large' }));
  const safe = file.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w.\-]+/g, '_').slice(-80);
  const path = `bands/${CTX.band}/arquivos/${Date.now()}-${code().slice(0, 6)}-${safe}`;
  return new Promise((ok, bad) => {
    const task = uploadBytesResumable(sref(storage, path), file, { contentType: opts.type || file.type || 'application/octet-stream' });
    task.on('state_changed', snap => opts.onProgress && opts.onProgress(snap.bytesTransferred / Math.max(1, snap.totalBytes)), bad,
      async () => { try { ok({ url: await getDownloadURL(task.snapshot.ref), id: path }); } catch (e) { bad(e); } });
  });
}
async function createShow(band, name) {
  const id = slug(name) + '-' + code().slice(0, 4);
  await setDoc(doc(fs, 'bands', band, 'shows', id), { name, order: [], createdAt: Date.now() });
  await setDoc(doc(fs, 'bands', band, 'shows', id, 'logic', 'config'), enc({ markers: [[1, null, 'Intro']], beatsPerBar: 4, switchBars: {}, daw: 'logic' }));
  return id;
}
async function listShows(band) {
  const s = await getDocs(collection(fs, 'bands', band || CTX.band, 'shows'));
  return s.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
}
async function saveShow(id, data) { await updateDoc(doc(fs, 'bands', CTX.band, 'shows', id), data); }
async function deleteShow(id) { await deleteDoc(doc(fs, 'bands', CTX.band, 'shows', id)); }
async function library() {
  const s = await getDocs(collection(fs, 'bands', CTX.band, 'songs'));
  return s.docs.map(d => ({ id: d.id, title: d.data().title, tag: d.data().tag || '' })).sort((a, b) => a.title.localeCompare(b.title));
}
const INVITE_DAYS = 7;
// estante (optional): the desk the person will play ('violino 2'), so 60 musicians of an orchestra don't need the owner one by one
async function makeInvite(role, estante) {
  const c = code(), est = String(estante || '').slice(0, 60);
  await setDoc(doc(fs, 'bands', CTX.band, 'invites', c), { role, bandName: CTX.bandName, createdAt: Date.now(), by: CTX.user.uid, ...(est ? { estante: est } : {}) });
  return `${location.origin}/?convite=${CTX.band}.${c}`;
}
async function members() {
  const s = await getDocs(collection(fs, 'bands', CTX.band, 'members'));
  return s.docs.map(d => ({ uid: d.id, ...d.data() }));
}
async function setRole(uid, role) { await updateDoc(doc(fs, 'bands', CTX.band, 'members', uid), { role }); }
// each person's desk in the band ('violino 2', 'trompete', 'grade' for the conductor): the app opens that part in every song.
// The owner sets anyone's; each person may set their own (not a section leader: their desk is what they lead).
async function setEstante(uid, estante) {
  await updateDoc(doc(fs, 'bands', CTX.band, 'members', uid), { estante: String(estante || '').slice(0, 60) });
  if (uid === CTX.user?.uid) CTX.estante = String(estante || '').slice(0, 60);
}
// section leader (spalla, chefe de naipe): writes the "Banda toda" notes of their own desk's part. Only the owner marks it.
async function setLider(uid, lider) { await updateDoc(doc(fs, 'bands', CTX.band, 'members', uid), { lider: !!lider }); }
async function removeMember(uid) { await deleteDoc(doc(fs, 'bands', CTX.band, 'members', uid)); }
async function acceptInvite(band, c) {
  const inv = await getDoc(doc(fs, 'bands', band, 'invites', c));
  if (!inv.exists()) throw new Error('Convite inválido ou já apagado.');
  const { role, bandName, createdAt, estante } = inv.data();
  const me = doc(fs, 'bands', band, 'members', CTX.user.uid);
  const already = await getDoc(me).catch(() => null);
  // links are valid for 7 days (the rules check it too); someone already in the band just opens it
  if ((!already || !already.exists()) && !(Date.now() - (createdAt || 0) < INVITE_DAYS * 864e5))
    throw new Error(`Este convite venceu (vale ${INVITE_DAYS} dias). Peça um link novo para quem te convidou.`);
  // the code goes apart (joins/{uid}: only the person and the editors read it), never in the entry the whole band reads
  if (!already || !already.exists()) {
    const b = writeBatch(fs);
    b.set(doc(fs, 'bands', band, 'joins', CTX.user.uid), { invite: c, t: Date.now() });
    b.set(me, { role, name: CTX.user.displayName || '', email: CTX.user.email || '', joinedAt: Date.now(), ...(typeof estante === 'string' && estante ? { estante } : {}) });
    await b.commit();
  }
  const r = already && already.exists() ? already.data().role : role;
  await noteBand(band, bandName || band, r);
  return band;
}
// one count per day the person opens the app (users/{uid}.acessos['AAAA-MM-DD'], Brazil time): only they write it,
// only the admin panel's server reads it, to show how often each person uses the app
let acessoMarcado = '';
function marcarAcesso() {
  const dia = new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
  if (acessoMarcado === dia || !CTX.user) return; acessoMarcado = dia;
  setDoc(doc(fs, 'users', CTX.user.uid), { acessos: { [dia]: increment(1) }, ultimoAcesso: Date.now() }, { merge: true }).catch(() => {});
}
// the same person can be owner ('dono') of one band and only a musician in another: the role always comes from the
// band being opened (bands/{b}/members/{uid}), never from the person
async function open(band, show, listed) {
  // the band can only be read by its members, so "permission-denied" here means the person is no longer in it
  const fora = e => e && e.code === 'permission-denied';
  let b, m;
  try { m = await getDoc(doc(fs, 'bands', band, 'members', CTX.user.uid)); b = m.exists() ? await getDoc(doc(fs, 'bands', band)) : null; }
  catch (e) { if (!fora(e)) throw e; m = null; b = null; }
  if (!b || !b.exists() || !m || !m.exists()) {
    if (listed) forgetBand(band);   // not awaited: without internet the entry screen never waits for this
    const err = new Error(listed ? `Você não faz mais parte da banda "${listed.name || band}". Ela saiu da sua lista.` : 'Você não faz parte desta banda.');
    err.fora = band; throw err;
  }
  CTX.band = band; CTX.bandName = b.data().name; CTX.role = m.data().role;
  CTX.estante = typeof m.data().estante === 'string' ? m.data().estante : ''; CTX.lider = m.data().lider === true;
  // keep the list of bands ("Suas bandas") in step: the owner may have changed this person's role, or the band's name
  if (!listed || listed.role !== CTX.role || listed.name !== CTX.bandName) noteBand(band, CTX.bandName, CTX.role).catch(() => {});
  const shows = await listShows(band);
  const sh = shows.find(s => s.id === show) || shows[0];
  CTX.show = sh ? sh.id : null; CTX.showName = sh ? sh.name : ''; CTX.order = sh ? (sh.order || []) : []; CTX.ensaio = !!sh && sh.ensaio === true;
  remember();
  marcarAcesso();
  // the owner may change this person's role or part (or take them out) while the app is open: tell the page, which reopens
  // the band, so the buttons and the part match at once and not only on the next start
  const papel = (x, f) => window.dispatchEvent(new CustomEvent('salve:papel', { detail: { fora: !!f, role: x.role, estante: x.estante } }));
  onSnapshot(doc(fs, 'bands', band, 'members', CTX.user.uid), s => {
    if (!s.exists()) { if (!s.metadata.fromCache) papel({}, true); return; }
    const d = s.data(), est = typeof d.estante === 'string' ? d.estante : '';
    // this person's own change (choosing their part on this device) is not news: it is already on screen
    if (s.metadata.hasPendingWrites) { CTX.estante = est; CTX.lider = d.lider === true; return; }
    if (d.role !== CTX.role || est !== CTX.estante || (d.lider === true) !== CTX.lider) papel({ role: d.role, estante: est });
  }, e => { if (fora(e)) papel({}, true); });
  // keep the song list in step with the show (songs added, removed or reordered)
  if (CTX.show) onSnapshot(doc(fs, 'bands', band, 'shows', CTX.show), s => {
    if (!s.exists()) return;
    const d = s.data(); CTX.order = d.order || []; CTX.showName = d.name || ''; CTX.ensaio = d.ensaio === true;   // the owner's Ensaio for the whole band
    showListeners.forEach(f => f()); window.dispatchEvent(new CustomEvent('salve:show', { detail: { ...CTX } }));
  });
}

/* ---------------- entry screens ---------------- */
const h = (tag, attrs = {}, ...kids) => { const e = document.createElement(tag); Object.entries(attrs).forEach(([k, v]) => k === 'class' ? e.className = v : k.startsWith('on') ? e[k] = v : e.setAttribute(k, v)); kids.flat().forEach(k => e.append(k?.nodeType ? k : document.createTextNode(k ?? ''))); return e; };
let gateEl = null;
const svg = html => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstChild; };
const MAIL_ICO = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M3.5 6.5 12 13l8.5-6.5"/></svg>';
const G_LOGO = '<svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.6 13.3l7.9 6.1C12.4 13.7 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.4 5.7c4.3-4 6.9-9.9 6.9-17.1z"/><path fill="#FBBC05" d="M10.5 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.1C1 16.6 0 20.2 0 24s.9 7.4 2.6 10.7l7.9-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.7c-2.1 1.4-4.8 2.3-8.5 2.3-6.3 0-11.6-4.2-13.5-9.9l-7.9 6.1C6.6 42.6 14.6 48 24 48z"/></svg>';
// five staff lines with a few notes, the app's mark
const ART = '<svg class="gate-art" viewBox="0 0 600 266" aria-hidden="true"><defs><filter id="gsh" x="-10%" y="-10%" width="120%" height="130%"><feDropShadow dx="0" dy="10" stdDeviation="12" flood-color="#000" flood-opacity=".55"/></filter></defs><g transform="rotate(-2.5 300 130)"><rect x="18" y="26" width="564" height="196" rx="6" fill="#fff" filter="url(#gsh)"/><g stroke="#9a9aa2" stroke-width="1.1" fill="none"><path d="M40 62H560M40 71H560M40 80H560M40 89H560M40 98H560M40 142H560M40 151H560M40 160H560M40 169H560M40 178H560"/></g><g stroke="#1d1e22" stroke-width="1.4" fill="none"><path d="M40 62V98M170 62V98M300 62V98M430 62V98M560 62V98M56.8 75.5V102.5M95.2 89.0V62.0M112.8 71.0V98.0M151.2 98.0V71.0M197.2 93.5V66.5M225.2 93.5V66.5M242.8 75.5V102.5M281.2 98.0V71.0M327.2 84.5V57.5M355.2 98.0V71.0M383.2 93.5V66.5M400.8 71.0V98.0M446.8 71.0V98.0M485.2 93.5V66.5M513.2 84.5V57.5M541.2 93.5V66.5M40 142V178M170 142V178M300 142V178M430 142V178M560 142V178M56.8 151.0V178.0M95.2 178.0V151.0M123.2 173.5V146.5M151.2 164.5V137.5M327.2 178.0V151.0M344.8 151.0V178.0M383.2 178.0V151.0M411.2 164.5V137.5M457.2 178.0V151.0M485.2 169.0V142.0M502.8 160.0V187.0M530.8 151.0V178.0"/></g><g fill="#1d1e22"><ellipse cx="62" cy="75.5" rx="5.6" ry="4.1" transform="rotate(-20 62 75.5)"/><ellipse cx="90" cy="89.0" rx="5.6" ry="4.1" transform="rotate(-20 90 89.0)"/><ellipse cx="118" cy="71.0" rx="5.6" ry="4.1" transform="rotate(-20 118 71.0)"/><ellipse cx="146" cy="98.0" rx="5.6" ry="4.1" transform="rotate(-20 146 98.0)"/><ellipse cx="192" cy="93.5" rx="5.6" ry="4.1" transform="rotate(-20 192 93.5)"/><ellipse cx="220" cy="93.5" rx="5.6" ry="4.1" transform="rotate(-20 220 93.5)"/><ellipse cx="248" cy="75.5" rx="5.6" ry="4.1" transform="rotate(-20 248 75.5)"/><ellipse cx="276" cy="98.0" rx="5.6" ry="4.1" transform="rotate(-20 276 98.0)"/><ellipse cx="322" cy="84.5" rx="5.6" ry="4.1" transform="rotate(-20 322 84.5)"/><ellipse cx="350" cy="98.0" rx="5.6" ry="4.1" transform="rotate(-20 350 98.0)"/><ellipse cx="378" cy="93.5" rx="5.6" ry="4.1" transform="rotate(-20 378 93.5)"/><ellipse cx="406" cy="71.0" rx="5.6" ry="4.1" transform="rotate(-20 406 71.0)"/><ellipse cx="452" cy="71.0" rx="5.6" ry="4.1" transform="rotate(-20 452 71.0)"/><ellipse cx="480" cy="93.5" rx="5.6" ry="4.1" transform="rotate(-20 480 93.5)"/><ellipse cx="508" cy="84.5" rx="5.6" ry="4.1" transform="rotate(-20 508 84.5)"/><ellipse cx="536" cy="93.5" rx="5.6" ry="4.1" transform="rotate(-20 536 93.5)"/><ellipse cx="62" cy="151.0" rx="5.6" ry="4.1" transform="rotate(-20 62 151.0)"/><ellipse cx="90" cy="178.0" rx="5.6" ry="4.1" transform="rotate(-20 90 178.0)"/><ellipse cx="118" cy="173.5" rx="5.6" ry="4.1" transform="rotate(-20 118 173.5)"/><ellipse cx="146" cy="164.5" rx="5.6" ry="4.1" transform="rotate(-20 146 164.5)"/><ellipse cx="322" cy="178.0" rx="5.6" ry="4.1" transform="rotate(-20 322 178.0)"/><ellipse cx="350" cy="151.0" rx="5.6" ry="4.1" transform="rotate(-20 350 151.0)"/><ellipse cx="378" cy="178.0" rx="5.6" ry="4.1" transform="rotate(-20 378 178.0)"/><ellipse cx="406" cy="164.5" rx="5.6" ry="4.1" transform="rotate(-20 406 164.5)"/><ellipse cx="452" cy="178.0" rx="5.6" ry="4.1" transform="rotate(-20 452 178.0)"/><ellipse cx="480" cy="169.0" rx="5.6" ry="4.1" transform="rotate(-20 480 169.0)"/><ellipse cx="508" cy="160.0" rx="5.6" ry="4.1" transform="rotate(-20 508 160.0)"/><ellipse cx="536" cy="151.0" rx="5.6" ry="4.1" transform="rotate(-20 536 151.0)"/></g><rect x="205" y="155.5" width="60" height="9" rx="1.5" fill="#1d1e22"/><path d="M205 151V169M265 151V169" stroke="#1d1e22" stroke-width="1.6"/><text x="235" y="141" text-anchor="middle" font-family="IBM Plex Mono, monospace" font-size="22" font-weight="700" fill="#1d1e22">12</text><rect x="166" y="122" width="138" height="68" rx="10" fill="rgba(61,90,254,.10)" stroke="#3D5AFE" stroke-width="3"/><path d="M235 190V204" stroke="#3D5AFE" stroke-width="2"/><g transform="translate(52 202)"><rect width="366" height="46" rx="23" fill="#0E0E10" stroke="#3D5AFE" stroke-width="2"/><text x="183" y="30" text-anchor="middle" font-family="IBM Plex Mono, monospace" font-size="21" fill="#F3F3F4">pausa 5 de 12 · faltam 8</text></g></g></svg>';
function gate(...content) {
  if (!gateEl) { gateEl = h('div', { class: 'gate' }); document.body.append(gateEl); }
  gateEl.classList.remove('gate-inicio', 'gate-form');
  const hero = h('section', { class: 'gate-hero' },
    h('div', { class: 'gate-logo' }, h('span', { class: 'gate-s' }, 'S'), h('span', {}, 'salvetheapp')),
    h('div', { class: 'gate-copy' },
      h('p', { class: 'gate-kicker' }, 'Para bandas e músicos'),
      h('h2', {}, 'A banda inteira ', h('em', {}, 'na mesma página.')),
      h('ul', { class: 'gate-feats' },
        h('li', {}, h('b', {}, 'Partituras'), ' de cada músico, sempre na versão certa'),
        h('li', {}, h('b', {}, 'Player'), ' com contagem antes de cada entrada'),
        h('li', {}, h('b', {}, 'Sincroniza'), ' com a sua DAW, no Mac ou no Windows'))),
    svg(ART));
  gateEl.replaceChildren(h('div', { class: 'gate-in' }, hero, h('section', { class: 'gate-card' }, ...content)));
}
const closeGate = () => { gateEl?.remove(); gateEl = null; };
const msg = t => h('p', { class: 'gate-msg', role: 'status' }, t);

const AUTH_ERR = {
  'auth/invalid-credential': 'E-mail ou senha incorretos.', 'auth/wrong-password': 'E-mail ou senha incorretos.', 'auth/user-not-found': 'Não existe conta com esse e-mail. Toque em "Criar conta".',
  'auth/email-already-in-use': 'Já existe uma conta com esse e-mail. Toque em "Entrar" (ou "Esqueci a senha").', 'auth/weak-password': 'A senha precisa ter pelo menos 6 caracteres.',
  'auth/invalid-email': 'Confira o e-mail.', 'auth/too-many-requests': 'Muitas tentativas. Espere um pouco e tente de novo.', 'auth/network-request-failed': 'Sem internet. Confira a conexão.',
  'auth/popup-closed-by-user': 'A janela do Google foi fechada antes de terminar.', 'auth/missing-password': 'Digite a senha.',
};
const authMsg = e => AUTH_ERR[e?.code] || ('Não deu certo: ' + (e?.code || e?.message || e));
// Como a pessoa entrou da última vez ('google' ou 'email'), para marcar "Último usado".
const ultimoMetodo = () => { try { return localStorage.getItem('salve:metodo') || (localStorage.getItem('salve:email') ? 'email' : ''); } catch { return ''; } };
const marcarMetodo = m => { try { localStorage.setItem('salve:metodo', m); } catch {} };
function loginScreen(note, startMode) {
  return new Promise(() => {
    // 'inicio': só os botões (Google primeiro, e-mail vira botão); o formulário de e-mail abre ao tocar.
    let mode = startMode === 'criar' && !note ? 'criar' : 'inicio', emailMode = startMode || 'entrar';
    const draw = () => {
      const out = msg(note || ''); note = '';
      const ultimo = ultimoMetodo();
      const tag = m => ultimo === m ? h('span', { class: 'gate-ultimo' }, 'Último usado') : '';
      if (mode === 'inicio') {
        const google = h('button', { class: 'gate-google gate-metodo', type: 'button', onclick: () => { marcarMetodo('google'); fbAuth.signIn().catch(e => { out.textContent = authMsg(e); }); } }, svg(G_LOGO), h('span', {}, 'Continuar com Google'), tag('google'));
        const comEmail = h('button', { class: 'gate-email gate-metodo', type: 'button', onclick: () => { mode = emailMode; draw(); } }, svg(MAIL_ICO), h('span', {}, 'Continuar com e-mail'), tag('email'));
        gate(h('h1', {}, ultimo ? 'Bem-vindo de volta' : 'Entrar'),
          h('p', { class: 'gate-sub' }, 'Se ainda não tem conta, ela é criada aqui mesmo.'),
          out, google, comEmail,
          h('p', { class: 'gate-fine' }, 'Recebeu um convite de banda? Entre ou crie sua conta com qualquer e-mail: o convite é aceito logo em seguida.'));
        gateEl.classList.add('gate-inicio');
        return;
      }
      const name = h('input', { type: 'text', placeholder: 'Seu nome', autocomplete: 'name', 'aria-label': 'Seu nome' });
      const email = h('input', { type: 'email', placeholder: 'seu@email.com', autocomplete: 'email', 'aria-label': 'E-mail' });
      const pass = h('input', { type: 'password', placeholder: mode === 'criar' ? 'Crie uma senha (mín. 6)' : 'Senha', autocomplete: mode === 'criar' ? 'new-password' : 'current-password', 'aria-label': 'Senha' });
      try { email.value = localStorage.getItem('salve:email') || ''; } catch {}
      const busy = (btn, on) => { btn.disabled = on; btn.style.opacity = on ? .6 : 1; };
      const go = async () => {
        const e = email.value.trim(), pw = pass.value;
        if (!/.+@.+\..+/.test(e)) { out.textContent = 'Confira o e-mail.'; email.focus(); return; }
        try { localStorage.setItem('salve:email', e); } catch {}
        busy(main, true);
        try {
          if (mode === 'esqueci') { await sendPasswordResetEmail(auth, e); out.textContent = 'Pronto: mandamos um link para criar uma nova senha. Confira o e-mail (e a caixa de spam).'; }
          else if (mode === 'criar') {
            if (!name.value.trim()) { out.textContent = 'Digite seu nome (é o que a banda vai ver).'; name.focus(); return; }
            const c = await createUserWithEmailAndPassword(auth, e, pw);
            await updateProfile(c.user, { displayName: name.value.trim() });
            sendEmailVerification(c.user).catch(() => {});
            marcarMetodo('email'); location.reload();
          } else { await signInWithEmailAndPassword(auth, e, pw); marcarMetodo('email'); location.reload(); }
        } catch (x) { out.textContent = authMsg(x); }
        finally { busy(main, false); }
      };
      [name, email, pass].forEach(i => i.onkeydown = ev => { if (ev.key === 'Enter') go(); });
      const main = h('button', { class: 'gate-btn primary gate-full', type: 'button', onclick: go }, mode === 'criar' ? 'Criar conta' : mode === 'esqueci' ? 'Mandar link de nova senha' : 'Entrar');
      const tab = (m, t) => h('button', { class: 'gate-tab' + (mode === m ? ' on' : ''), type: 'button', 'aria-pressed': String(mode === m), onclick: () => { mode = emailMode = m; draw(); } }, t);
      gate(mode === 'esqueci' ? '' : h('button', { class: 'gate-link gate-voltar', type: 'button', onclick: () => { mode = 'inicio'; draw(); } }, '← Outras formas de entrar'),
        h('h1', {}, mode === 'criar' ? 'Criar conta' : mode === 'esqueci' ? 'Nova senha' : 'Entrar com e-mail'),
        mode === 'esqueci' ? h('p', { class: 'gate-sub' }, 'Digite o e-mail da sua conta e mandamos um link para criar uma nova senha.')
          : h('div', { class: 'gate-tabs', role: 'group' }, tab('entrar', 'Entrar'), tab('criar', 'Criar conta')),
        mode === 'criar' ? h('label', { class: 'gate-label' }, 'Nome') : '', mode === 'criar' ? name : '',
        h('label', { class: 'gate-label' }, 'E-mail'), email,
        mode !== 'esqueci' ? h('label', { class: 'gate-label' }, 'Senha') : '', mode !== 'esqueci' ? pass : '',
        main, out,
        mode === 'entrar' ? h('button', { class: 'gate-link', type: 'button', onclick: () => { mode = 'esqueci'; draw(); } }, 'Esqueci a senha') : '',
        mode === 'esqueci' ? h('button', { class: 'gate-link', type: 'button', onclick: () => { mode = 'entrar'; draw(); } }, '← Voltar para entrar') : '');
      gateEl.classList.add('gate-form');
      (mode === 'criar' ? name : email.value ? (mode === 'esqueci' ? email : pass) : email).focus?.();
    };
    draw();
  });
}
function pickScreen(bands, inviteError, st) {
  return new Promise(resolve => {
    const name = h('input', { type: 'text', placeholder: 'Nome da banda', 'aria-label': 'Nome da banda' });
    const needCode = !st.open && !st.admin;
    const codeIn = h('input', { type: 'text', placeholder: 'Código de acesso', 'aria-label': 'Código de acesso', autocapitalize: 'characters', autocomplete: 'off', spellcheck: 'false' });
    const err = h('p', { class: 'gate-msg gate-err', role: 'status' });
    const create = async () => {
      const n = name.value.trim(); if (!n) { name.focus(); return; }
      err.textContent = '';
      try { const r = await createBand(n, codeIn.value); resolve({ band: r.id, show: r.show }); }
      catch (e) { err.textContent = e.code === 'permission-denied' ? 'O código de acesso não foi aceito. Confira e tente de novo.' : (e.message || e.code); }
    };
    codeIn.onkeydown = ev => { if (ev.key === 'Enter') create(); };
    name.onkeydown = ev => { if (ev.key === 'Enter') create(); };
    const role = r => r === 'dono' ? 'dono' : r === 'editor' ? 'editor' : 'músico';
    const list = bands.map(b => h('button', { class: 'gate-item', type: 'button', onclick: () => resolve({ band: b.id }) },
      h('span', { class: 'gate-av', 'aria-hidden': 'true' }, (b.name || '?').trim().charAt(0).toUpperCase()),
      h('span', { class: 'gate-item-t' }, h('b', {}, b.name), h('small', {}, role(b.role))),
      h('span', { class: 'gate-go', 'aria-hidden': 'true' }, '→')));
    const who = CTX.user.displayName ? CTX.user.displayName.split(' ')[0] : '';
    gate(h('h1', {}, bands.length ? 'Suas bandas' : 'Bem-vindo' + (who ? ', ' + who : '')),
      h('p', { class: 'gate-sub' }, bands.length ? 'Escolha a banda para abrir.' : needCode ? 'Para criar uma banda você precisa de um código de acesso (o salvetheapp está em fase de convites). Para entrar numa banda que já existe, abra o link de convite que ela te mandou.' : 'Crie a sua banda para começar. Para entrar numa banda que já existe, abra o link de convite que ela te mandou.'),
      inviteError ? h('p', { class: 'gate-msg gate-err' }, inviteError) : '',
      bands.length ? h('div', { class: 'gate-list' }, ...list) : '',
      h('label', { class: 'gate-label' }, bands.length ? 'Ou crie outra banda' : 'Nome da banda'),
      needCode ? h('div', { class: 'gate-row' }, name) : h('div', { class: 'gate-row' }, name, h('button', { class: 'gate-btn primary', type: 'button', onclick: create }, 'Criar banda')),
      needCode ? h('div', { class: 'gate-row' }, codeIn, h('button', { class: 'gate-btn primary', type: 'button', onclick: create }, 'Criar banda')) : '',
      err,
      st.team ? h('p', { class: 'gate-sub' }, h('a', { href: 'equipe.html', class: 'gate-link' }, 'Equipe do app: sugestões, regras e lições do Mestrinho →')) : '',
      h('div', { class: 'gate-foot' }, h('span', {}, CTX.user.email || CTX.user.displayName || 'conta'), h('button', { class: 'gate-link', type: 'button', onclick: () => fbAuth.signOut() }, 'Sair')));
  });
}

let ready;
async function start() {
  // e-mail link coming back
  if (isSignInWithEmailLink(auth, location.href)) {
    let e = localStorage.getItem('salve:email') || prompt('Confirme seu e-mail para entrar:');
    if (e) { try { await signInWithEmailLink(auth, e, location.href); } catch {} }
    const u = new URL(location.href); ['apiKey', 'oobCode', 'mode', 'lang'].forEach(k => u.searchParams.delete(k)); history.replaceState(null, '', u);
  }
  if (window.__testToken) { try { await signInWithCustomToken(auth, window.__testToken); } catch (e) { console.error(e); } }
  const user = await new Promise(r => { const un = onAuthStateChanged(auth, x => { un(); r(x); }); });
  const inv = new URL(location.href).searchParams.get('convite');
  if (inv) try { sessionStorage.setItem('salve:convite', inv); } catch {}
  if (!user) { await loginScreen(inv ? 'Você recebeu um convite! Crie sua conta ou entre para aceitar.' : '', inv ? 'criar' : 'entrar'); return; }
  CTX.user = user;
  let invErr = '';
  const pending = inv || (() => { try { return sessionStorage.getItem('salve:convite'); } catch { return null; } })();
  let target = null;
  if (pending) {
    const [band, c] = pending.split('.');
    try { target = { band: await acceptInvite(band, c) }; } catch (e) { invErr = e.message || 'Convite inválido.'; }
    try { sessionStorage.removeItem('salve:convite'); } catch {}
    const u = new URL(location.href); u.searchParams.delete('convite'); history.replaceState(null, '', u);
  }
  let bands = await myBands();
  let forcePick = false; try { forcePick = !!sessionStorage.getItem('salve:pick'); sessionStorage.removeItem('salve:pick'); } catch {}
  if (!target && !forcePick) {
    const last = recall();
    if (last && bands.some(b => b.id === last.band)) target = last;
    else if (bands.length === 1 && !invErr) target = { band: bands[0].id };
  }
  while (true) {
    if (!target) {
      const st = await signupState().catch(() => ({ open: false, admin: false }));
      st.team = st.admin || (await teamState().catch(() => ({ team: false }))).team;
      target = await pickScreen(bands, invErr, st);
    }
    try { await open(target.band, target.show, bands.find(b => b.id === target.band)); break; }
    catch (e) { invErr = e.message; target = null; if (e.fora) bands = bands.filter(b => b.id !== e.fora); }
  }
  closeGate();
}

window.claude = {
  use: async name => {
    if (!ready) ready = start();
    await ready;
    if (name === 'db') return { collection: p => coll(p) };
    if (name === 'user') return { canEdit: async () => CTX.role === 'dono' || CTX.role === 'editor', id: async () => CTX.user?.uid || null };
    if (name === 'assets') return { upload: uploadFile };
    return null;
  },
};
window.fbAuth = {
  user: () => auth.currentUser,
  async signIn() {
    const p = new GoogleAuthProvider();
    try { await signInWithPopup(auth, p); location.reload(); }
    catch (e) { if (e && /popup/.test(e.code || '')) return signInWithRedirect(auth, p); throw e; }
  },
  async signOut() { try { localStorage.removeItem(LS); } catch {} await signOut(auth); location.href = location.pathname; },
};
window.SALVE = {
  ctx: () => ({ ...CTX }),
  token: () => auth.currentUser ? auth.currentUser.getIdToken() : Promise.resolve(null),
  listShows, createShow: name => createShow(CTX.band, name), saveShow, deleteShow, library,
  setEnsaioBanda: on => saveShow(CTX.show, { ensaio: !!on }),
  makeInvite, members, setRole, setEstante, setLider, removeMember, myBands,
  signupState, novosCadastros, novidades, novidadeVista, comunicados, listCodes, newCode, setCodeActive, setSignupOpen, upload: uploadFile, teamState, team, sugerir,
  switchTo: (band, show) => { CTX.band = band; CTX.show = show; remember(); location.reload(); },
  switchBand: () => { try { localStorage.removeItem(LS); sessionStorage.setItem('salve:pick', '1'); } catch {} location.reload(); },
};
