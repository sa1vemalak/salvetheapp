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

   avisosAdmin/{id} = { uid, endpoint, keys: { p256dh, auth }, aparelho, em, ultimoEnvio? }   (id = sha256 do endpoint)

   Aviso para qualquer pessoa (não só o dono do app), com as mesmas chaves e o mesmo sw.js:
   - na tela da banda › "Avisos no celular" a pessoa toca em "Ativar avisos neste aparelho"; a função avisosConta confere quem
     é (login do Firebase) e guarda o aparelho em avisosConta/{id} = { uid, endpoint, keys, aparelho, em } (só o servidor lê);
   - quando o dono do app libera uma banda do limite dos robôs (painel › Bandas e custo), liberouBanda() avisa o dono da banda:
     a notificação no celular (se ele ligou) e o aviso dentro do app, em users/{uid}/avisos/{id} (só a própria pessoa lê),
     que aparece na próxima vez que ele abrir o app, mesmo sem ter ligado a notificação. */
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
    if (!/^[a-f0-9]{32}$/.test(id)) return { code: 400, erro: 'Não achei este aparelho. Atualize a tela e tente de novo.' };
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

/* ---- for anyone signed in (function avisosConta): their own devices only ---- */
const MAX_APARELHOS = 10;
async function conta(db, uid, b) {
  const fazer = String(b.fazer || 'estado'), col = db.collection('avisosConta');
  const meus = async () => (await col.where('uid', '==', uid).get()).docs.map(d => ({ id: d.id, ...(d.data() || {}) }));
  if (fazer === 'estado') {
    const { publica } = await chaves(db);
    return { ok: true, publica, aparelhos: (await meus()).map(x => ({ id: x.id, aparelho: x.aparelho || 'aparelho', em: Number(x.em) || 0 })) };
  }
  if (fazer === 'ligar') {
    const c = confere(b.inscricao);
    if (c.erro) return { code: 400, erro: c.erro };
    const id = sha(c.inscricao.endpoint).slice(0, 32), d = await col.doc(id).get();
    if (d.exists && (d.data() || {}).uid !== uid) await col.doc(id).delete();   // the same phone, now with another account: it moves to this one
    const lista = (await meus()).filter(x => x.id !== id).sort((a, b) => (a.em || 0) - (b.em || 0));
    // at most 10 devices per person: the oldest one leaves
    await Promise.all(lista.slice(0, Math.max(0, lista.length - (MAX_APARELHOS - 1))).map(x => col.doc(x.id).delete()));
    await col.doc(id).set({ uid, ...c.inscricao, aparelho: nomeAparelho(b.aparelho), em: Date.now() });
    return { ok: true, id };
  }
  if (fazer === 'desligar') {
    const id = b.id ? String(b.id) : sha(String((b.inscricao && b.inscricao.endpoint) || '')).slice(0, 32);
    if (!/^[a-f0-9]{32}$/.test(id)) return { code: 400, erro: 'Não achei este aparelho. Atualize a tela e tente de novo.' };
    const d = await col.doc(id).get();
    if (d.exists && (d.data() || {}).uid === uid) await col.doc(id).delete();
    return { ok: true };
  }
  if (fazer === 'testar') {
    const r = await mandarConta(db, uid, { titulo: 'Aviso de teste', corpo: 'Está funcionando. As novidades da sua banda chegam assim.', link: '/', tag: 'teste' });
    if (!r.aparelhos) return { code: 400, erro: 'Nenhum aparelho ligado. Toque em "Ativar avisos neste aparelho" primeiro.' };
    return { ok: true, ...r };
  }
  return { code: 400, erro: 'Não entendi o pedido. Atualize o app e tente de novo.' };
}

/* ---- sending ---- */
const envelope = (msg, padrao) => JSON.stringify({ titulo: String(msg.titulo || '').slice(0, 80), corpo: String(msg.corpo || '').slice(0, 240),
  link: /^\/[\w./#?=&-]*$/.test(msg.link || '') ? msg.link : padrao, tag: String(msg.tag || '').slice(0, 64) });
async function entrega(k, d, corpo) {
  const x = d.data() || {};
  try {
    await webpush.sendNotification({ endpoint: x.endpoint, keys: x.keys }, corpo, {
      vapidDetails: { subject: ASSUNTO, publicKey: k.publica, privateKey: k.privada }, TTL: 3 * 86400, urgency: 'high', timeout: 10000 });
    await d.ref.set({ ultimoEnvio: Date.now() }, { merge: true }).catch(() => {});
    return 'ok';
  } catch (e) {
    if (e && (e.statusCode === 404 || e.statusCode === 410)) { await d.ref.delete().catch(() => {}); return 'apagado'; }   // alerts turned off or app removed
    console.error('aviso:', (e && (e.statusCode + ' ' + (e.body || e.message))) || e);
    return 'erro';
  }
}
// sends to every device this person turned on (avisosConta). Returns { aparelhos, enviados, apagados }
async function mandarConta(db, uid, msg) {
  const docs = uid ? (await db.collection('avisosConta').where('uid', '==', uid).get()).docs : [];
  if (!docs.length) return { aparelhos: 0, enviados: 0, apagados: 0 };
  const k = await chaves(db), corpo = envelope(msg, '/');
  const r = await Promise.all(docs.map(d => entrega(k, d, corpo)));
  return { aparelhos: docs.length, enviados: r.filter(x => x === 'ok').length, apagados: r.filter(x => x === 'apagado').length };
}

/* the app owner freed a band from the robots' monthly limit (painel.js, acao 'semLimite'): tell the band's owner.
   The alert inside the app always goes (users/{dono}/avisos); the phone notification only if they turned it on. */
const textoLiberou = nome => { nome = String(nome || '').trim().slice(0, 60);
  return { titulo: 'Uso ilimitado liberado', corpo: `${nome ? `A banda "${nome}"` : 'Sua banda'} agora pode usar os robôs Caio, Malak e Mestrinho sem o limite de R$ 20 por mês.` }; };
async function liberouBanda(db, bandaId) {
  const b = await db.collection('bands').doc(bandaId).get();
  const band = b.exists ? b.data() || {} : {}, dono = String(band.owner || '');
  if (!dono) return { dono: false };
  const t = textoLiberou(band.name);
  await db.collection('users').doc(dono).collection('avisos').doc('semLimite-' + bandaId)
    .set({ tipo: 'semLimite', banda: bandaId, nomeBanda: String(band.name || '').slice(0, 80), titulo: t.titulo, texto: t.corpo, em: Date.now(), visto: false });
  const r = await mandarConta(db, dono, { ...t, link: '/?aviso=semLimite', tag: 'semLimite-' + bandaId.slice(0, 40) }).catch(e => { console.error('aviso liberou:', e); return { aparelhos: 0, enviados: 0, apagados: 0 }; });
  return { dono: true, ...r };
}

/* ---- a notice from the app owner to everyone (painel.js, acao 'comunicado'), e.g. "o sistema caiu mas já voltou" ----
   comunicados/{id} = { titulo, texto, quem: 'instalado' | 'todos', em, por }: the app reads the last 30 days (rule: anyone
   reads, only the server writes) and shows each one once per device; 'instalado' = only where the app was opened by the
   icon on the home screen. Devices that turned the alerts on (avisosConta) also get it as a phone notification. */
const limpa = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, max);
async function mandarTodos(db, msg) {
  const docs = (await db.collection('avisosConta').get()).docs;
  if (!docs.length) return { aparelhos: 0, enviados: 0, apagados: 0 };
  const k = await chaves(db), corpo = envelope(msg, '/');
  const r = [];
  for (let i = 0; i < docs.length; i += 50) r.push(...await Promise.all(docs.slice(i, i + 50).map(d => entrega(k, d, corpo))));   // 50 at a time
  return { aparelhos: docs.length, enviados: r.filter(x => x === 'ok').length, apagados: r.filter(x => x === 'apagado').length };
}
async function comunicado(db, uid, b) {
  const fazer = String(b.fazer || 'lista'), col = db.collection('comunicados');
  if (fazer === 'lista') {
    const l = (await col.get()).docs.map(d => ({ id: d.id, ...(d.data() || {}) })).sort((a, c) => (c.em || 0) - (a.em || 0)).slice(0, 20);
    return { ok: true, comunicados: l.map(x => ({ id: x.id, titulo: x.titulo || '', texto: x.texto || '', quem: x.quem || 'todos', em: Number(x.em) || 0, enviados: Number(x.enviados) || 0 })) };
  }
  if (fazer === 'enviar') {
    const titulo = limpa(b.titulo, 80), texto = limpa(b.texto, 300), quem = b.quem === 'todos' ? 'todos' : 'instalado';
    if (titulo.length < 3 || texto.length < 3) return { code: 400, erro: 'Escreva o título e a mensagem.' };
    const id = Date.now().toString(36) + crypto.randomBytes(4).toString('hex');
    await col.doc(id).set({ titulo, texto, quem, em: Date.now() });   // public doc: who sent it is not saved here
    const r = await mandarTodos(db, { titulo, corpo: texto, link: '/', tag: 'comunicado-' + id }).catch(e => { console.error('comunicado:', e); return { aparelhos: 0, enviados: 0, apagados: 0 }; });
    await col.doc(id).set({ enviados: r.enviados }, { merge: true }).catch(() => {});
    return { ok: true, id, ...r };
  }
  if (fazer === 'apagar') {
    const id = String(b.id || '');
    if (!/^[a-z0-9]{6,40}$/.test(id)) return { code: 400, erro: 'Não achei este aviso. Toque em Atualizar e tente de novo.' };
    await col.doc(id).delete(); return { ok: true };
  }
  return { code: 400, erro: 'Não entendi o pedido. Toque em Atualizar e tente de novo.' };
}

// sends to every device of a current admin (or only this uid's). Returns { aparelhos, enviados, apagados }
async function mandar(db, msg, soUid) {
  const docs = (await db.collection('avisosAdmin').get()).docs;
  if (!docs.length) return { aparelhos: 0, enviados: 0, apagados: 0 };
  const k = await chaves(db), admins = new Map();
  const eAdmin = async uid => { if (!admins.has(uid)) admins.set(uid, !!uid && (await db.collection('admins').doc(uid).get()).exists); return admins.get(uid); };
  const corpo = envelope(msg, '/admin.html#beta');
  let aparelhos = 0, enviados = 0, apagados = 0;
  await Promise.all(docs.map(async d => {
    const x = d.data() || {};
    if (soUid && x.uid !== soUid) return;
    if (!(await eAdmin(x.uid))) return;   // someone who is no longer admin gets nothing
    aparelhos++;
    const r = await entrega(k, d, corpo);
    if (r === 'ok') enviados++; else if (r === 'apagado') apagados++;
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

module.exports = { chaves, confere, painel, conta, comunicado, mandar, mandarConta, mandarTodos, liberouBanda, textoLiberou, textoPedido, novoPedido, SERVICOS, _zera: () => { CHAVES = null; } };
