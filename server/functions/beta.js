/* salvetheapp · pedidos de acesso ao teste (beta). Página pública beta.html (salvetheapp-3cceb.web.app/beta): qualquer
   pessoa, sem conta, pede para testar o app. O pedido chega aqui (função pedidoBeta), é conferido e fica em
   pedidosBeta/{id}, que SÓ o dono do app lê (regras: isAdmin; ninguém escreve pelo app). O dono aprova ou recusa no
   painel de admin (painel.js, ação 'beta'): aprovar cria um código de acesso de 1 banda e devolve a mensagem pronta.

   pedidosBeta/{id} = { nome, email, whatsapp, cidade, banda, papel, instrumento, tamanho, conheceu, mensagem, de,
                        status: 'novo' | 'aprovado' | 'recusado', criadoEm, atualizadoEm, vezes, codigo?, decididoEm?, decididoPor? }
   O id vem do e-mail (sha256), então a mesma pessoa pedindo de novo atualiza o mesmo pedido em vez de repetir.
   Proteção contra robôs: campo escondido (site), tempo mínimo para preencher e até 6 pedidos por dia por endereço de
   internet. O endereço nunca é guardado: só um HMAC com a chave secreta de sistema/beta (feita aqui na primeira vez),
   num documento por dia (sistemaBetaIps/{dia} = { hash: n }); os dias anteriores são apagados.
   A mesma pessoa pedindo de novo não troca as respostas da primeira vez (alguém com o e-mail dela poderia trocar):
   a resposta nova fica em ultimaResposta. */
'use strict';
const crypto = require('crypto');

const PAPEIS = ['lider', 'musico', 'arranjador', 'professor', 'outro'];
const TAMANHOS = ['1', '2-4', '5-8', '9+'];
const CONHECEU = ['video', 'instagram', 'amigo', 'banda', 'outro'];
const POR_DIA = 6;
const sha = s => crypto.createHash('sha256').update(String(s)).digest('hex');
const diaBR = (t = Date.now()) => new Date(t - 3 * 3600e3).toISOString().slice(0, 10);
const limpa = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, n);
const umaLinha = (v, n) => limpa(v, n).replace(/\s+/g, ' ');
const EMAIL = /^[^\s@<>()",;:]{1,64}@[^\s@<>()",;:]+\.[^\s@<>()",;:]{2,}$/;

// checks what came from the page; returns { erro } or { pedido }
function confere(b) {
  b = b && typeof b === 'object' ? b : {};
  const nome = umaLinha(b.nome, 120), email = umaLinha(b.email, 254).toLowerCase();
  if (nome.length < 2) return { erro: 'Escreva o seu nome.' };
  if (!EMAIL.test(email) || email.length > 254) return { erro: 'Confira o seu e-mail.' };
  const whatsapp = umaLinha(b.whatsapp, 40);
  if (whatsapp && (!/^[\d\s()+.-]+$/.test(whatsapp) || whatsapp.replace(/\D/g, '').length < 8)) return { erro: 'Confira o número do WhatsApp (só números, com DDD).' };
  if (b.aceite !== true) return { erro: 'Marque que concorda com o uso dos dados para avaliar o pedido.' };
  const um = (v, lista) => lista.includes(String(v)) ? String(v) : '';
  return { pedido: {
    nome, email, whatsapp,
    cidade: umaLinha(b.cidade, 80), banda: umaLinha(b.banda, 80), instrumento: umaLinha(b.instrumento, 120),
    papel: um(b.papel, PAPEIS), tamanho: um(b.tamanho, TAMANHOS), conheceu: um(b.conheceu, CONHECEU),
    mensagem: limpa(b.mensagem, 1000), de: /^[\w-]{1,40}$/.test(String(b.de || '')) ? String(b.de) : '',
  } };
}

// a robot: filled the hidden field, or sent the form too fast (or without the time the page measures)
const robo = b => !b || !!limpa(b.site, 200) || !(Number(b.t) >= 2500);

// the secret key of the IP hash (made the first time; no rule lets the app read sistema/beta)
let CHAVE = null;
async function chave(db) {
  if (CHAVE) return CHAVE;
  const ref = db.collection('sistema').doc('beta'), d = await ref.get();
  if (d.exists && (d.data() || {}).chave) return (CHAVE = d.data().chave);
  const k = crypto.randomBytes(24).toString('hex');
  await ref.set({ chave: k, criadaEm: Date.now() }, { merge: true });
  return (CHAVE = k);
}
// counts one request from this internet address today; false when it already sent POR_DIA
async function contaIp(db, ip) {
  const h = crypto.createHmac('sha256', await chave(db)).update(String(ip || '?')).digest('hex').slice(0, 20);
  const col = db.collection('sistemaBetaIps'), dia = diaBR(), ref = col.doc(dia), d = await ref.get();
  if (!d.exists) for (let i = 1; i <= 3; i++) await col.doc(diaBR(Date.now() - i * 864e5)).delete().catch(() => {});   // the days before go away
  const n = d.exists ? Number((d.data() || {})[h]) || 0 : 0;
  if (n >= POR_DIA) return false;
  await ref.set({ [h]: n + 1 }, { merge: true });
  return true;
}
// the real address: Google adds it at the END of x-forwarded-for (the start is whatever the caller sent)
const ipDe = req => { const xs = String(req.headers['x-forwarded-for'] || '').split(',').map(x => x.trim()).filter(Boolean); return xs[xs.length - 1] || req.ip || ''; };

// saves (or updates) the request. Returns { code, erro } or { ok }
async function guarda(db, b, ip) {
  if (robo(b)) return { ok: true };   // a robot: looks fine to it, nothing is saved
  const c = confere(b);
  if (c.erro) return { code: 400, erro: c.erro };
  if (!(await contaIp(db, ip))) return { code: 429, erro: 'Muitos pedidos desta internet hoje. Tente amanhã.' };

  const ref = db.collection('pedidosBeta').doc(sha('email:' + c.pedido.email).slice(0, 32));
  const antes = await ref.get(), agora = Date.now();
  if (antes.exists) {
    const a = antes.data() || {};
    // already decided: keep the decision; only an open request gets the new answers
    await ref.set({ ultimaResposta: { ...c.pedido, em: agora }, atualizadoEm: agora, vezes: (Number(a.vezes) || 1) + 1 }, { merge: true });
  } else {
    await ref.set({ ...c.pedido, status: 'novo', criadoEm: agora, atualizadoEm: agora, vezes: 1 });
  }
  return { ok: true };
}

function handler(db) {
  return async (req, res) => {
    if (req.method !== 'POST') return res.status(405).json({ erro: 'use POST' });
    try {
      const r = await guarda(db, req.body, ipDe(req));
      return res.status(r.code || 200).json(r.erro ? { erro: r.erro } : { ok: true });
    } catch (e) { console.error('pedidoBeta:', e); return res.status(500).json({ erro: 'Não consegui guardar agora. Tente de novo em alguns minutos.' }); }
  };
}

/* ---- for the admin panel ---- */
const ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const novoCodigo = () => Array.from(crypto.randomBytes(8), x => ABC[x % ABC.length]).join('');

// the request list (newest first) for the report
async function lista(db) {
  const s = await db.collection('pedidosBeta').get().catch(() => ({ docs: [] }));
  return s.docs.map(d => { const x = d.data() || {};
    return { id: d.id, nome: x.nome || '', email: x.email || '', whatsapp: x.whatsapp || '', cidade: x.cidade || '', banda: x.banda || '',
      papel: x.papel || '', instrumento: x.instrumento || '', tamanho: x.tamanho || '', conheceu: x.conheceu || '', mensagem: x.mensagem || '', de: x.de || '',
      status: x.status || 'novo', criadoEm: Number(x.criadoEm) || 0, atualizadoEm: Number(x.atualizadoEm) || 0, vezes: Number(x.vezes) || 1,
      codigo: x.codigo || '', decididoEm: Number(x.decididoEm) || 0,
      ultimaResposta: x.ultimaResposta ? { nome: x.ultimaResposta.nome || '', whatsapp: x.ultimaResposta.whatsapp || '', banda: x.ultimaResposta.banda || '', mensagem: x.ultimaResposta.mensagem || '' } : null }; })
    .sort((a, b) => b.criadoEm - a.criadoEm).slice(0, 500);
}

// approve / refuse / reopen / delete. Approving makes a 1-band access code (or returns the one it already has).
async function decide(db, uid, b) {
  const id = String(b.id || ''), d = String(b.decisao || '');
  if (!/^[a-f0-9]{32}$/.test(id)) return { code: 400, erro: 'pedido não encontrado' };
  const ref = db.collection('pedidosBeta').doc(id), s = await ref.get();
  if (!s.exists) return { code: 400, erro: 'pedido não encontrado' };
  const p = s.data() || {}, agora = Date.now();
  if (d === 'aprovar') {
    if (p.status === 'aprovado' && p.codigo) return { ok: true, codigo: p.codigo };
    let c = novoCodigo();
    for (let i = 0; i < 5 && (await db.collection('codigos').doc(c).get()).exists; i++) c = novoCodigo();
    const nota = 'Pedido de teste ' + id.slice(0, 8);   // no name here: deleting the request deletes the person's data
    await db.collection('codigos').doc(c).set({ ativo: true, limite: 1, usados: 0, nota, criadoEm: agora });
    await ref.set({ status: 'aprovado', codigo: c, decididoEm: agora, decididoPor: uid }, { merge: true });
    return { ok: true, codigo: c };
  }
  // refusing or reopening an approved request turns its code off (a band already created with it stays)
  const desligaCodigo = async () => { if (!p.codigo) return; const cr = db.collection('codigos').doc(String(p.codigo));
    if ((await cr.get()).exists) await cr.set({ ativo: false }, { merge: true }); };
  if (d === 'recusar') { await desligaCodigo(); await ref.set({ status: 'recusado', codigo: '', decididoEm: agora, decididoPor: uid }, { merge: true }); return { ok: true }; }
  if (d === 'reabrir') { await desligaCodigo(); await ref.set({ status: 'novo', codigo: '', decididoEm: agora, decididoPor: uid }, { merge: true }); return { ok: true }; }
  if (d === 'apagar') { await ref.delete(); return { ok: true }; }
  return { code: 400, erro: 'decisão desconhecida' };
}

module.exports = { handler, ipDe, guarda, confere, lista, decide, PAPEIS, TAMANHOS, CONHECEU };
