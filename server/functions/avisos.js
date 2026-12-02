/* salvetheapp · aviso no celular do dono do app (notificação, "web push"). Quando alguém pede acesso ao teste pela
   página pública beta.html, chega uma notificação no celular do dono, como a de qualquer app, e tocar nela abre o
   painel de admin na aba "Pedidos de teste".

   Como funciona (sem conta nova, sem chave para copiar):
   - as chaves do aviso (VAPID) são feitas aqui na primeira vez e ficam em sistema/avisos, que nenhuma regra deixa o app ler;
   - no painel de admin › Pedidos de teste, o dono toca em "Ativar aviso neste aparelho": o aparelho dá o endereço de
     entrega dele (a "inscrição") e a função painel guarda em avisosAdmin/{id} (só o servidor lê e escreve);
   - pedidosBeta/{id} novo (index.js, avisoBeta) -> manda o aviso para cada aparelho de quem ainda é admin;
     um aparelho que o serviço diz que não existe mais (404/410) é apagado.
   No iPhone/iPad o aviso só funciona com o app instalado na tela de início (iOS 16.4 ou mais novo); no Android, no Chrome.
   O texto do aviso vai cifrado até o aparelho (só ele lê); o serviço de entrega (Apple, Google, Mozilla) só vê o envelope.

   avisosAdmin/{id} = { uid, endpoint, keys: { p256dh, auth }, aparelho, em, ultimoEnvio? }   (id = sha256 do endpoint) */
'use strict';
const crypto = require('crypto');
const webpush = require('web-push');

const ASSUNTO = 'https://salvetheapp.web.app';   // who sends (VAPID "subject"); a site, so no e-mail goes out
const sha = s => crypto.createHash('sha256').update(String(s)).digest('hex');
// the push services of the browsers: the server only ever sends to these (never to an address someone made up)
const SERVICOS = /(^|\.)(fcm\.googleapis\.com|push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com|push\.api\.chromecast\.com)$/;
const B64URL = /^[A-Za-z0-9_-]+={0,2}$/;

let CHAVES = null;
async function chaves(db) {
  if (CHAVES) return CHAVES;
  const ref = db.collection('sistema').doc('avisos'), d = await ref.get();
  const x = d.exists ? d.data() || {} : {};
  if (x.publica && x.privada) return (CHAVES = { publica: x.publica, privada: x.privada });
  const k = webpush.generateVAPIDKeys();
  // create() fails if another call made the keys at the same moment: then use the ones it saved (never two pairs)
  try { await ref.create({ publica: k.publicKey, privada: k.privateKey, criadaEm: Date.now() }); }
  catch { const y = (await ref.get()).data() || {}; if (y.publica && y.privada) return (CHAVES = { publica: y.publica, privada: y.privada }); throw new Error('chaves do aviso'); }
  return (CHAVES = { publica: k.publicKey, privada: k.privateKey });
}

// checks the subscription the browser gave (PushSubscription.toJSON()); returns { erro } or { inscricao }
function confere(s) {
  s = s && typeof s === 'object' ? s : {};
  let u;
  try { u = new URL(String(s.endpoint || '')); } catch { return { erro: 'Este aparelho não deu um endereço de aviso.' }; }
  if (u.protocol !== 'https:' || u.port || u.username || u.password || !SERVICOS.test(u.hostname) || u.href.length > 1000)
    return { erro: 'Este aparelho não usa um serviço de aviso conhecido.' };
  const k = s.keys && typeof s.keys === 'object' ? s.keys : {};
  const p256dh = String(k.p256dh || ''), auth = String(k.auth || '');
  if (!B64URL.test(p256dh) || p256dh.length < 80 || p256dh.length > 100 || !B64URL.test(auth) || auth.length < 16 || auth.length > 32)
    return { erro: 'Este aparelho deu uma chave de aviso estranha.' };
  return { inscricao: { endpoint: u.href, keys: { p256dh, auth } } };
}
const nomeAparelho = v => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, 60) || 'aparelho';

/* ---- for the admin panel (painel.js, acao 'avisos'); the panel already checked that uid is an admin ---- */
async function painel(db, uid, b) {
  const fazer = String(b.fazer || 'estado'), col = db.collection('avisosAdmin');
  const meus = async () => (await col.get()).docs.map(d => ({ id: d.id, ...(d.data() || {}) })).filter(x => x.uid === uid);
  if (fazer === 'estado') {
    const { publica } = await chaves(db);
    return { ok: true, publica, aparelhos: (await meus()).map(x => ({ id: x.id, aparelho: x.aparelho || 'aparelho', em: Number(x.em) || 0, ultimoEnvio: Number(x.ultimoEnvio) || 0 })) };
  }
  if (fazer === 'ligar') {
    const c = confere(b.inscricao);
    if (c.erro) return { code: 400, erro: c.erro };
    const id = sha(c.inscricao.endpoint).slice(0, 32);
    await col.doc(id).set({ uid, ...c.inscricao, aparelho: nomeAparelho(b.aparelho), em: Date.now() });
    return { ok: true, id };
  }
  if (fazer === 'desligar') {
    // this device (by its address) or one from the list (by id); only the admin's own
    const id = b.id ? String(b.id) : sha(String((b.inscricao && b.inscricao.endpoint) || '')).slice(0, 32);
    if (!/^[a-f0-9]{32}$/.test(id)) return { code: 400, erro: 'aparelho não encontrado' };
    const d = await col.doc(id).get();
    if (d.exists && (d.data() || {}).uid === uid) await col.doc(id).delete();
    return { ok: true };
  }
  if (fazer === 'testar') {
    const r = await mandar(db, { titulo: 'Aviso de teste', corpo: 'Está funcionando. Quando alguém pedir para testar o app, o aviso chega assim.', link: '/admin.html#beta', tag: 'teste' }, uid);
    if (!r.aparelhos) return { code: 400, erro: 'Nenhum aparelho ligado. Toque em "Ativar aviso neste aparelho" primeiro.' };
    return { ok: true, ...r };
  }
  return { code: 400, erro: 'pedido desconhecido' };
}

/* ---- sending ---- */
// sends to every device of a current admin (or only this uid's). Returns { aparelhos, enviados, apagados }
async function mandar(db, msg, soUid) {
  const docs = (await db.collection('avisosAdmin').get()).docs;
  if (!docs.length) return { aparelhos: 0, enviados: 0, apagados: 0 };
  const k = await chaves(db), admins = new Map();
  const eAdmin = async uid => { if (!admins.has(uid)) admins.set(uid, !!uid && (await db.collection('admins').doc(uid).get()).exists); return admins.get(uid); };
  const corpo = JSON.stringify({ titulo: String(msg.titulo || '').slice(0, 80), corpo: String(msg.corpo || '').slice(0, 240),
    link: /^\/[\w./#?=&-]*$/.test(msg.link || '') ? msg.link : '/admin.html#beta', tag: String(msg.tag || '').slice(0, 64) });
  let aparelhos = 0, enviados = 0, apagados = 0;
  await Promise.all(docs.map(async d => {
    const x = d.data() || {};
    if (soUid && x.uid !== soUid) return;
    if (!(await eAdmin(x.uid))) return;   // someone who is no longer admin gets nothing
    aparelhos++;
    try {
      await webpush.sendNotification({ endpoint: x.endpoint, keys: x.keys }, corpo, {
        vapidDetails: { subject: ASSUNTO, publicKey: k.publica, privateKey: k.privada }, TTL: 3 * 86400, urgency: 'high', timeout: 10000 });
      enviados++;
      await d.ref.set({ ultimoEnvio: Date.now() }, { merge: true }).catch(() => {});
    } catch (e) {
      if (e && (e.statusCode === 404 || e.statusCode === 410)) { apagados++; await d.ref.delete().catch(() => {}); }   // the device turned the alerts off or the app was removed
      else console.error('aviso:', (e && (e.statusCode + ' ' + (e.body || e.message))) || e);
    }
  }));
  return { aparelhos, enviados, apagados };
}

// what the alert says for a new beta request: who, from where and which band (only the owner's phone reads it)
function textoPedido(p) {
  p = p || {};
  const nome = String(p.nome || 'Alguém').slice(0, 60);
  const resto = [p.cidade, p.banda && 'banda ' + p.banda].filter(Boolean).map(x => String(x).slice(0, 60)).join(' · ');
  return { titulo: 'Novo pedido para testar o app', corpo: nome + (resto ? ' · ' + resto : '') + '. Toque para aprovar.', link: '/admin.html#beta' };
}
const novoPedido = (db, p, id) => mandar(db, { ...textoPedido(p), tag: 'beta-' + String(id || '').slice(0, 32) });

module.exports = { chaves, confere, painel, mandar, textoPedido, novoPedido, SERVICOS, _zera: () => { CHAVES = null; } };
