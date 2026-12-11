// Teste dos avisos para quem usa o app (rápido, sem internet; precisa de `cd server/functions && npm ci`):
// 1. servidor: liberar uma banda do limite no painel avisa o dono da banda (aviso dentro do app em users/{dono}/avisos e
//    notificação nos aparelhos que ele ligou), só quando muda de "com limite" para "sem limite"; a tela da banda já mostra
//    "sem limite"; a função avisosConta liga/tira/testa só os aparelhos da própria pessoa; "Avisar todos" (comunicado)
//    grava o aviso e manda para todos os aparelhos ligados; só o admin manda.
// 2. app (index.html): o aviso aparece uma vez ao abrir (Boa notícia / Aviso do salvetheapp), "só quem instalou" só aparece
//    aberto pelo ícone, nada abre com o Ensaio ligado, Ok marca como visto; o ⋯ da banda tem "Avisos no celular" para o dono.
// 3. painel de admin › Avisar todos: texto pronto da queda, escolher quem recebe, mandar, lista e apagar.
// 4. sw.js: tocar num aviso do app traz o app aberto para a frente sem recarregar.
//   node testes/aviso_ilimitado.js            (FOTOS=pasta para salvar os prints)
const path = require('path'), fs = require('fs'), http = require('http'), crypto = require('crypto');
const FN = path.join(__dirname, '..', 'server', 'functions'), APP = path.join(__dirname, '..', 'app');
const req = m => require(require.resolve(m, { paths: [FN] }));
const admin = req('firebase-admin'), webpush = req('web-push');
const falhas = []; let ok = 0;
const confere = (nome, cond, extra = '') => { if (cond) { ok++; console.log('  ok   ' + nome); } else { falhas.push(nome); console.log('  FALHOU ' + nome + (extra ? ' -> ' + extra : '')); } };
const FOTOS = process.env.FOTOS; if (FOTOS) fs.mkdirSync(FOTOS, { recursive: true });

// a tiny fake of the Firestore admin API, with where('campo', '==', valor)
function fakeDb(dados) {
  const docRef = p => ({ id: p.split('/').pop(), get: async () => snap(p), set: async (v, o) => { dados[p] = { ...(o && o.merge ? dados[p] || {} : {}), ...v }; },
    create: async v => { if (p in dados) throw new Error('ALREADY_EXISTS'); dados[p] = { ...v }; },
    delete: async () => { delete dados[p]; }, collection: c => colRef(p + '/' + c) });
  const snap = p => ({ id: p.split('/').pop(), exists: p in dados, data: () => dados[p], ref: docRef(p) });
  const filhos = p => Object.keys(dados).filter(k => k.startsWith(p + '/') && k.slice(p.length + 1).split('/').length === 1);
  const colRef = (p, f = []) => ({ doc: id => docRef(p + '/' + id),
    where: (campo, op, v) => colRef(p, [...f, [campo, v]]),
    get: async () => ({ docs: filhos(p).filter(k => f.every(([c, v]) => (dados[k] || {})[c] === v)).map(snap) }) });
  return { collection: c => colRef(c), collectionGroup: () => ({ get: async () => ({ docs: [] }) }) };
}
Object.defineProperty(admin, 'auth', { configurable: true, value: () => ({
  verifyIdToken: async t => { const m = /^tk-(\w+)$/.exec(t); if (m) return { uid: m[1] }; throw new Error('token'); },
  listUsers: async () => ({ users: [] }), getUser: async uid => ({ uid }) }) });
const FV = { arrayUnion: (...x) => ({ uniao: x }), arrayRemove: (...x) => ({ tira: x }) };
Object.defineProperty(admin, 'firestore', { configurable: true, value: Object.assign(() => null, { FieldValue: FV }) });

function aparelho(host = 'fcm.googleapis.com') {
  const ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys();
  return { endpoint: `https://${host}/fcm/send/${crypto.randomBytes(12).toString('hex')}`, keys: { p256dh: ecdh.getPublicKey().toString('base64url'), auth: crypto.randomBytes(16).toString('base64url') } };
}
const idDe = e => crypto.createHash('sha256').update(e).digest('hex').slice(0, 32);
const enviados = []; let respostaDoServico = () => null;
webpush.sendNotification = async (sub, corpo) => {
  enviados.push({ sub, corpo: JSON.parse(corpo) });
  const st = respostaDoServico(sub); if (st) { const e = new Error('push ' + st); e.statusCode = st; throw e; }
  return { statusCode: 201 };
};
const avisos = require(path.join(FN, 'avisos.js'));
const painel = require(path.join(FN, 'painel.js'));
const res = () => { const r = { st: 200, js: null, status(c) { r.st = c; return r; }, json(j) { r.js = j; return r; }, end() { return r; } }; return r; };

async function servidor() {
  console.log('Servidor');
  // the semLimite array in the fake: apply arrayUnion/arrayRemove for real
  const dados = { 'admins/malak': {}, 'bands/ana-1': { name: 'Banda da Ana', owner: 'ana' }, 'bands/ze-1': { name: 'Zé e Cia', owner: 'ze' }, 'sistema/gasto': { semLimite: [] } };
  const db0 = fakeDb(dados), db = { ...db0, collection: c => { const r = db0.collection(c); if (c !== 'sistema') return r;
    return { ...r, doc: id => { const d = r.doc(id); return { ...d, set: async (v, o) => {
      const atual = (dados['sistema/' + id] || {}).semLimite || [];
      if (v.semLimite && v.semLimite.uniao) v = { ...v, semLimite: [...new Set([...atual, ...v.semLimite.uniao])] };
      if (v.semLimite && v.semLimite.tira) v = { ...v, semLimite: atual.filter(x => !v.semLimite.tira.includes(x)) };
      return d.set(v, o); } }; } }; } };
  const P = async (tk, body) => { const r = res(); await painel.handler(db)({ method: 'POST', headers: tk ? { authorization: 'Bearer ' + tk } : {}, body }, r); return r; };
  const C = async (tk, body) => { const r = res(); try { const u = await admin.auth().verifyIdToken(String(tk)); const x = await avisos.conta(db, u.uid, body); r.status(x.code || 200).json(x); } catch { r.status(401).json({}); } return r; };

  // the band owner turns the phone alert on (function avisosConta)
  const tel = aparelho('web.push.apple.com'), tel2 = aparelho();
  const e1 = await C('tk-ana', { fazer: 'estado' });
  confere('avisosConta: estado dá a chave pública e a lista vazia', e1.st === 200 && e1.js.publica && e1.js.aparelhos.length === 0);
  confere('avisosConta: endereço que não é de serviço de aviso é recusado', (await C('tk-ana', { fazer: 'ligar', inscricao: { ...tel, endpoint: 'https://malicioso.com/x' } })).st === 400);
  confere('avisosConta: liga o aparelho da Ana', (await C('tk-ana', { fazer: 'ligar', inscricao: tel, aparelho: 'iPhone' })).st === 200 && dados['avisosConta/' + idDe(tel.endpoint)].uid === 'ana');
  await C('tk-ze', { fazer: 'ligar', inscricao: tel2, aparelho: 'Android' });
  confere('avisosConta: cada um vê só os seus aparelhos', (await C('tk-ze', { fazer: 'estado' })).js.aparelhos.length === 1 && (await C('tk-ana', { fazer: 'estado' })).js.aparelhos[0].aparelho === 'iPhone');
  confere('avisosConta: o Zé não desliga o aparelho da Ana', (await C('tk-ze', { fazer: 'desligar', id: idDe(tel.endpoint) })).st === 200 && !!dados['avisosConta/' + idDe(tel.endpoint)]);
  confere('avisosConta: sem login não entra', (await C('lixo', { fazer: 'estado' })).st === 401);
  enviados.length = 0;
  const t = await C('tk-ana', { fazer: 'testar' });
  confere('avisosConta: aviso de teste só para o aparelho da Ana', t.js.enviados === 1 && enviados.length === 1 && enviados[0].sub.endpoint === tel.endpoint && enviados[0].corpo.link === '/');
  const m = aparelho(); for (let i = 0; i < 11; i++) { const a = aparelho(); dados['avisosConta/x' + i] = { uid: 'lu', ...a, em: i }; }
  await C('tk-lu', { fazer: 'ligar', inscricao: m });
  confere('avisosConta: no máximo 10 aparelhos por pessoa (sai o mais antigo)', Object.keys(dados).filter(k => k.startsWith('avisosConta/') && dados[k].uid === 'lu').length === 10 && !dados['avisosConta/x0']);
  Object.keys(dados).filter(k => k.startsWith('avisosConta/') && dados[k].uid === 'lu').forEach(k => delete dados[k]);

  // the app owner frees the band
  enviados.length = 0;
  confere('liberar banda: só o admin', (await P('tk-ana', { acao: 'semLimite', banda: 'ana-1', valor: true })).st === 403 && !dados['users/ana/avisos/semLimite-ana-1']);
  const r1 = await P('tk-malak', { acao: 'semLimite', banda: 'ana-1', valor: true });
  const av = dados['users/ana/avisos/semLimite-ana-1'] || {};
  confere('liberar banda: grava o aviso dentro do app para a dona da banda', r1.st === 200 && av.visto === false && av.tipo === 'semLimite' && /A banda "Banda da Ana" agora pode usar os robôs Caio, Malak e Mestrinho sem o limite/.test(av.texto), JSON.stringify(av));
  confere('liberar banda: notificação só no aparelho da dona', enviados.length === 1 && enviados[0].sub.endpoint === tel.endpoint && enviados[0].corpo.titulo === 'Uso ilimitado liberado' && enviados[0].corpo.link === '/?aviso=semLimite', JSON.stringify(enviados.map(e => e.corpo)));
  confere('liberar banda: o painel conta quantos celulares receberam', r1.js.aviso && r1.js.aviso.enviados === 1);
  const mes = new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 7);
  confere('liberar banda: a tela da banda já mostra "sem limite"', dados[`bands/ana-1/uso/${mes}`] && dados[`bands/ana-1/uso/${mes}`].semLimite === true);
  confere('liberar banda: entra na lista de bandas sem limite', dados['sistema/gasto'].semLimite.includes('ana-1'));
  enviados.length = 0; av.visto = true;
  await P('tk-malak', { acao: 'semLimite', banda: 'ana-1', valor: true });
  confere('liberar de novo a mesma banda não avisa outra vez', enviados.length === 0 && dados['users/ana/avisos/semLimite-ana-1'].visto === true);
  await P('tk-malak', { acao: 'semLimite', banda: 'ana-1', valor: false });
  confere('voltar o limite não avisa e a tela da banda volta a mostrar o limite', enviados.length === 0 && dados[`bands/ana-1/uso/${mes}`].semLimite === false && !dados['sistema/gasto'].semLimite.includes('ana-1'));
  await P('tk-malak', { acao: 'semLimite', banda: 'ana-1', valor: true });
  confere('liberar depois de voltar o limite avisa de novo', enviados.length === 1 && dados['users/ana/avisos/semLimite-ana-1'].visto === false);
  enviados.length = 0;
  const r2 = await P('tk-malak', { acao: 'semLimite', banda: 'ze-1', valor: true });
  confere('o Zé, dono da outra banda, recebe no aparelho dele', r2.st === 200 && enviados.length === 1 && enviados[0].sub.endpoint === tel2.endpoint && dados['users/ze/avisos/semLimite-ze-1']);
  dados['bands/bia-1'] = { name: '', owner: 'bia' }; enviados.length = 0;
  const r3 = await P('tk-malak', { acao: 'semLimite', banda: 'bia-1', valor: true });
  confere('dono sem aparelho ligado: só o aviso dentro do app (e texto sem nome)', r3.st === 200 && enviados.length === 0 && r3.js.aviso.aparelhos === 0 &&
    /^Sua banda agora pode usar/.test((dados['users/bia/avisos/semLimite-bia-1'] || {}).texto || ''));
  enviados.length = 0; respostaDoServico = s => s.endpoint === tel2.endpoint ? 410 : null;
  await P('tk-malak', { acao: 'semLimite', banda: 'ze-1', valor: false }); await P('tk-malak', { acao: 'semLimite', banda: 'ze-1', valor: true });
  confere('aparelho que desligou o aviso (410) é apagado', !dados['avisosConta/' + idDe(tel2.endpoint)]);
  respostaDoServico = () => null;
  confere('banda que não existe é recusada', (await P('tk-malak', { acao: 'semLimite', banda: 'nao-existe', valor: true })).st === 400);

  // Avisar todos (two people with a phone on: Ana and Bia)
  const tel3 = aparelho(); await C('tk-bia', { fazer: 'ligar', inscricao: tel3, aparelho: 'Android' });
  enviados.length = 0;
  confere('Avisar todos: só o admin', (await P('tk-ana', { acao: 'comunicado', fazer: 'enviar', titulo: 'Oi', texto: 'teste' })).st === 403);
  confere('Avisar todos: sem texto é recusado', (await P('tk-malak', { acao: 'comunicado', fazer: 'enviar', titulo: '', texto: '' })).st === 400);
  const c1 = await P('tk-malak', { acao: 'comunicado', fazer: 'enviar', titulo: 'O app já voltou', texto: 'O salvetheapp ficou fora do ar, mas já voltou.', quem: 'instalado' });
  const cid = c1.js.id, cd = dados['comunicados/' + cid] || {};
  confere('Avisar todos: grava o aviso (título, texto, só quem instalou), sem dizer quem mandou', c1.st === 200 && cd.titulo === 'O app já voltou' && cd.quem === 'instalado' && !('por' in cd), JSON.stringify(cd));
  confere('Avisar todos: manda para todos os aparelhos ligados', enviados.length === 2 && c1.js.enviados === 2 && new Set(enviados.map(e => e.sub.endpoint)).size === 2 &&
    enviados.every(e => e.corpo.titulo === 'O app já voltou') && cd.enviados === 2, JSON.stringify(enviados.map(e => e.sub.endpoint)));
  const l = await P('tk-malak', { acao: 'comunicado', fazer: 'lista' });
  confere('Avisar todos: lista os avisos mandados', l.js.comunicados.length === 1 && l.js.comunicados[0].id === cid);
  const c2 = await P('tk-malak', { acao: 'comunicado', fazer: 'enviar', titulo: 'x'.repeat(200), texto: 'y'.repeat(900), quem: 'hack' }), d2 = dados['comunicados/' + c2.js.id] || {};
  confere('Avisar todos: quem é estranho vira "instalado" e o texto é cortado', c2.st === 200 && d2.titulo.length === 80 && d2.texto.length === 300 && d2.quem === 'instalado');
  confere('Avisar todos: apagar', (await P('tk-malak', { acao: 'comunicado', fazer: 'apagar', id: cid })).st === 200 && !dados['comunicados/' + cid]);
  confere('Avisar todos: id estranho é recusado', (await P('tk-malak', { acao: 'comunicado', fazer: 'apagar', id: '../admins/malak' })).st === 400);

  // the Firestore rules: comunicados read by anyone, written only by the server; avisosConta has no rule
  const regras = fs.readFileSync(path.join(__dirname, '..', 'firebase', 'firestore.rules'), 'utf8');
  confere('regras: comunicados só o servidor escreve', /match \/comunicados\/\{id\} \{ allow read: if true; allow write: if false; \}/.test(regras));
  confere('regras: avisosConta sem regra (só o servidor)', !/match \/avisosConta/.test(regras));
}

async function navegador() {
  const { chromium, devices } = require('playwright');
  let fake = '';
  const srv = http.createServer((q, r) => {
    const f = path.join(APP, decodeURIComponent(q.url.split('?')[0].split('#')[0]).replace(/\/$/, '/index.html'));
    if (!f.startsWith(APP) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); }
    let b = fs.readFileSync(f);
    if (f.endsWith('index.html')) b = String(b).replace('<script src="aviso-conta.js">', `<script>${fake}</script><script src="aviso-conta.js">`)
      .replace('boot();\n})();', 'window.__t = { S, Novidades, Avisos, Player };\nboot();\n})();');
    if (f.endsWith('admin.html')) b = String(b).replace('<script src="admin.js">', `<script>${fake}</script><script src="admin.js">`);
    r.writeHead(200, { 'Content-Type': f.endsWith('.html') ? 'text/html' : f.endsWith('.js') ? 'text/javascript' : 'application/octet-stream' }); r.end(b);
  });
  await new Promise(ok => srv.listen(0, ok));
  const base = `http://localhost:${srv.address().port}/`;
  const b = await chromium.launch(), erros = [];
  const pagina = async (disp, f, url = '') => {
    fake = f; const ctx = await b.newContext({ ...disp });
    const p = await ctx.newPage(); p.on('pageerror', e => erros.push(e.message));
    await p.goto(base + url); await p.waitForTimeout(400); return p;
  };
  // the app with made-up news: one for the band owner and two notices to everyone
  const FAKE = (instalado, ensaio) => `window.__testAvisosConta = { instalado: ${instalado}, temPush: true, permissao: 'default', ios: true,
      chamar: async c => (window.__chamadas = (window.__chamadas || []).concat([c]), c.fazer === 'estado' ? { ok: true, publica: 'BAAA', aparelhos: [] } : { ok: true }) };
    ${ensaio ? "localStorage.setItem('estante:ensaio', 'true');" : ''}
    window.__vistos = [];
    addEventListener('DOMContentLoaded', () => { const S0 = window.SALVE; window.SALVE = Object.assign(S0 || {}, {
      novidades: async () => window.__t && window.__t.S.uid ? [{ id: 'semLimite-ana-1', tipo: 'semLimite', titulo: 'Uso ilimitado liberado', texto: 'A banda "Banda da Ana" agora pode usar os robôs Caio, Malak e Mestrinho sem o limite de R$ 20 por mês.' }] : [],
      comunicados: async () => [{ id: 'c1', titulo: 'O app já voltou', texto: 'O salvetheapp ficou fora do ar por um tempo, mas já voltou.', quem: 'instalado', em: Date.now() },
        { id: 'c2', titulo: 'Novidade para todos', texto: 'Texto para todos.', quem: 'todos', em: Date.now() }],
      novidadeVista: async id => { window.__vistos.push(id); }, token: async () => 'tk' }); });`;
  for (const [nome, disp] of [['iPhone', devices['iPhone 13']], ['iPad', devices['iPad (gen 7) landscape'] || devices['iPad Pro 11 landscape']]]) {
    console.log('App: ' + nome);
    const p = await pagina(disp, FAKE(true, false));
    await p.evaluate(() => { window.__t.S.uid = 'ana'; return window.__t.Novidades.ver(); });
    await p.waitForSelector('.modal.novidade');
    const t1 = await p.$eval('.modal.novidade', e => e.innerText);
    confere(nome + ': primeiro a boa notícia da banda', /Boa notícia/i.test(t1) && /Uso ilimitado liberado/.test(t1) && /Banda da Ana/.test(t1), t1);
    await p.waitForSelector('.modal.novidade .avconta [data-estado], .modal.novidade .avconta .btn', { timeout: 3000 }).catch(() => {});
    const t1b = await p.$eval('.modal.novidade', e => e.innerText);
    confere(nome + ': oferece ligar os avisos no celular', /Ativar avisos neste aparelho/.test(t1b), t1b);
    await p.waitForTimeout(500);
    const ok1 = await p.$eval('#nOk', e => { const r = e.getBoundingClientRect(); return r.height >= 44 && r.right <= innerWidth && r.bottom <= innerHeight; });
    confere(nome + ': botão Ok grande e dentro da tela', ok1);
    const larg = await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
    confere(nome + ': sem rolagem para o lado', larg);
    if (FOTOS) await p.screenshot({ path: path.join(FOTOS, `${nome}-1-boa-noticia.png`) });
    await p.click('#nOk'); await p.waitForTimeout(200);
    confere(nome + ': Ok marca a boa notícia como vista', (await p.evaluate(() => window.__vistos)).includes('semLimite-ana-1'));
    const t2 = await p.$eval('.modal.novidade', e => e.innerText).catch(() => '');
    confere(nome + ': depois vem o aviso para quem instalou', /Aviso do salvetheapp/i.test(t2) && /O app já voltou/.test(t2), t2);
    if (FOTOS) await p.screenshot({ path: path.join(FOTOS, `${nome}-2-app-voltou.png`) });
    await p.click('#nOk'); await p.waitForTimeout(150); await p.click('#nOk'); await p.waitForTimeout(150);
    confere(nome + ': três avisos, um de cada vez, e some tudo', !(await p.$('.modal.novidade')));
    const vistosLs = await p.evaluate(() => JSON.parse(localStorage.getItem('estante:comunicadosVistos') || '[]'));
    confere(nome + ': os avisos para todos ficam vistos neste aparelho', vistosLs.includes('c1') && vistosLs.includes('c2'));
    await p.evaluate(() => window.__t.Novidades.ver()); await p.waitForTimeout(300);
    const t3 = await p.$eval('.modal.novidade', e => e.innerText).catch(() => '');
    confere(nome + ': o aviso para todos não volta a aparecer', !/O app já voltou/.test(t3));
    await p.context().close();
  }
  console.log('App: aberto pelo navegador (sem ícone) e com o Ensaio ligado');
  let p = await pagina(devices['iPhone 13'], FAKE(false, false));
  await p.evaluate(() => { window.__t.S.uid = 'ana'; return window.__t.Novidades.ver(); });
  await p.waitForSelector('.modal.novidade'); await p.click('#nOk'); await p.waitForTimeout(150);
  const tn = await p.$eval('.modal.novidade', e => e.innerText).catch(() => '');
  confere('aberto sem ícone: "só quem instalou" não aparece, o aviso para todos sim', !/O app já voltou/.test(tn) && /Novidade para todos/.test(tn), tn);
  await p.context().close();
  p = await pagina(devices['iPhone 13'], FAKE(true, true));
  await p.evaluate(() => { window.__t.S.uid = 'ana'; return window.__t.Novidades.ver(); }); await p.waitForTimeout(400);
  confere('com o Ensaio ligado nada abre por cima da partitura', !(await p.$('.modal.novidade')));
  await p.context().close();
  p = await pagina(devices['iPhone 13'], FAKE(true, false));
  await p.evaluate(() => { window.__playing = () => true; window.__t.S.uid = 'ana'; return window.__t.Novidades.ver(); }); await p.waitForTimeout(400);
  confere('seguindo a DAW nada abre por cima da partitura', !(await p.$('.modal.novidade')));
  await p.context().close();
  p = await pagina(devices['iPhone 13'], FAKE(true, false));
  await p.evaluate(() => { window.__t.Player.tocando = () => true; window.__t.S.uid = 'ana'; return window.__t.Novidades.ver(); }); await p.waitForTimeout(400);
  confere('com o player tocando nada abre por cima da partitura', !(await p.$('.modal.novidade')));
  await p.evaluate(() => { window.__t.Player.tocando = () => false; return window.__t.Novidades.ver(); }); await p.waitForSelector('.modal.novidade', { timeout: 3000 }).catch(() => {});
  confere('quando a música para, o aviso aparece', !!(await p.$('.modal.novidade')));
  await p.context().close();
  console.log('App: aberto pelo ícone e parado na tela de entrar (sem login)');
  p = await pagina(devices['iPhone 13'], FAKE(true, false));
  await p.waitForSelector('.modal.novidade', { timeout: 6000 }).catch(() => {});
  const tg = await p.$eval('.modal.novidade', e => e.innerText).catch(() => '');
  confere('na tela de entrar o aviso "o app já voltou" aparece sozinho, por cima', /O app já voltou/.test(tg) && !!(await p.$('.gate')), tg);
  await p.mouse.click(10, 10); await p.waitForTimeout(200);
  confere('tocar fora não fecha (só o Ok)', !!(await p.$('.modal.novidade')));
  if (FOTOS) await p.screenshot({ path: path.join(FOTOS, 'iPhone-0-tela-de-entrar.png') });
  await p.context().close();

  console.log('App: Avisos no celular (aviso-conta.js)');
  p = await pagina(devices['iPhone 13'], FAKE(false, false));
  const caixa = async () => { await p.evaluate(() => { const d = document.createElement('div'); d.id = 'cx'; document.body.append(d); window.AvisoConta.card(d); }); await p.waitForTimeout(300); return p.$eval('#cx', e => e.innerText); };
  confere('iPhone fora do app instalado: explica que precisa instalar', /instalado na tela de início/.test(await caixa()));
  await p.context().close();
  p = await pagina(devices['Pixel 5'], FAKE(true, false).replace("ios: true", "ios: false").replace("permissao: 'default'", "permissao: 'denied'"));
  confere('Android com aviso bloqueado: diz onde liberar', /bloqueados/.test(await caixa()));
  await p.context().close();
  p = await pagina(devices['Pixel 5'], FAKE(true, false).replace("ios: true", "ios: false").replace("permissao: 'default'", "permissao: 'granted', inscricao: { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', toJSON() { return this; } }")
    .replace("aparelhos: [] }", "aparelhos: [{ id: 'ID', aparelho: 'Android' }] }"));
  await p.evaluate(async () => { const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('https://fcm.googleapis.com/fcm/send/abc'));
    const id = Array.from(new Uint8Array(h), x => x.toString(16).padStart(2, '0')).join('').slice(0, 32);
    const T = window.__testAvisosConta, c0 = T.chamar; T.chamar = async c => c.fazer === 'estado' ? { ok: true, publica: 'BAAA', aparelhos: [{ id, aparelho: 'Android' }] } : c0(c); });
  const lig = await caixa();
  confere('Android já ligado: mostra ligado, teste e desligar', /Ligado neste aparelho/.test(lig) && /Desligar neste aparelho/.test(lig), lig);
  await p.context().close();

  console.log("Banda (⋯): Avisos no celular só para o dono");
  const ib = fs.readFileSync(path.join(APP, 'index.html'), 'utf8');
  confere('o ⋯ da banda tem "Avisos no celular" só para o dono', /c\.role === 'dono' && window\.AvisoConta && \{ t: 'Avisos no celular'/.test(ib) && /Folha\.abre\('Avisos no celular', b, \{ voltar: menuBanda \}\); AvisoConta\.card\(b\)/.test(ib));

  console.log('Painel de admin › Avisar todos');
  for (const [nome, disp] of [['iPhone', devices['iPhone 13']], ['iPad', devices['iPad (gen 7) landscape'] || devices['iPad Pro 11 landscape']]]) {
    const pa = await pagina(disp, `window.__testAdmin = { semConfirmar: true, chamadas: [], lista: [],
      relatorio: { geradoEm: Date.now(), resumo: {}, pessoas: [], bandas: [], caio: {}, sugestoes: [], grupos: {}, beta: [], config: { limiteReais: 20 } },
      async chamar(m, c) { this.chamadas.push(c); if (c && c.acao === 'comunicado') { if (c.fazer === 'lista') return { comunicados: this.lista };
        if (c.fazer === 'enviar') { this.lista.unshift({ id: 'n' + this.lista.length, titulo: c.titulo, texto: c.texto, quem: c.quem, em: Date.now() }); return { ok: true, id: 'n', enviados: 2 }; }
        if (c.fazer === 'apagar') { this.lista = this.lista.filter(x => x.id !== c.id); return { ok: true }; } } return { ok: true }; } };`, 'admin.html#avisar');
    await pa.waitForSelector('#cEnviar');
    const tt = await pa.$eval('#cTitulo', e => e.value), tx = await pa.$eval('#cTexto', e => e.value);
    confere(nome + ': já vem com o texto da queda pronto', tt === 'O app já voltou' && /fora do ar/.test(tx) && /já voltou/.test(tx));
    confere(nome + ': "só quem instalou o ícone" vem marcado', await pa.$eval('input[name=cQuem][value=instalado]', e => e.checked));
    confere(nome + ': sem rolagem para o lado', await pa.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (FOTOS) await pa.screenshot({ path: path.join(FOTOS, `${nome}-3-avisar-todos.png`), fullPage: true });
    await pa.click('#cEnviar'); await pa.waitForTimeout(300);
    const ch = await pa.evaluate(() => window.__testAdmin.chamadas.find(c => c && c.fazer === 'enviar'));
    confere(nome + ': Mandar chama o servidor com título, texto e quem', ch && ch.titulo === 'O app já voltou' && ch.quem === 'instalado');
    const lista = await pa.$$eval('.item[data-id]', xs => xs.map(x => x.innerText).join(' | '));
    confere(nome + ': o aviso aparece na lista de mandados', /O app já voltou/.test(lista) && /só quem instalou/.test(lista), lista);
    if (FOTOS) await pa.screenshot({ path: path.join(FOTOS, `${nome}-4-avisar-mandado.png`), fullPage: true });
    await pa.click('.item[data-id] .btn'); await pa.waitForTimeout(200);
    confere(nome + ': Apagar tira da lista', !(await pa.$('.item[data-id]')));
    await pa.context().close();
  }

  console.log('sw.js: tocar no aviso do app traz o app para a frente sem recarregar');
  const sw = fs.readFileSync(path.join(APP, 'sw.js'), 'utf8');
  confere('aviso do app: foca a janela do app (sem navigate) ou abre uma nova', /if \(!u\.pathname\.startsWith\('\/admin'\)\)/.test(sw) && /app\.focus\(\)/.test(sw));
  confere('sw.js continua sem fetch e sem cache', !/addEventListener\(\s*'fetch'/.test(sw) && !/caches\./.test(sw));

  confere('sem erros de JavaScript', !erros.filter(e => !/firebase|Firestore|network|fetch|Failed to/i.test(e)).length, erros.join(' | '));
  await b.close(); srv.close();
}

(async () => {
  await servidor();
  await navegador();
  console.log(falhas.length ? `\n${falhas.length} falharam, ${ok} ok` : `\nTudo certo (${ok})`);
  process.exit(falhas.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
