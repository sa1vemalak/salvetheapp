// Teste do aviso no celular quando alguém pede para testar o app (rápido, sem internet; precisa de `cd server/functions && npm ci`):
// 1. servidor (avisos.js): chaves feitas uma vez e guardadas; só aceita endereço de serviço de aviso de verdade (Apple,
//    Google, Mozilla, Microsoft); só o dono liga/tira/testa (função painel); pedido novo manda o aviso cifrado (o
//    aparelho consegue abrir) só para aparelhos de quem ainda é admin; aparelho que sumiu (410) é apagado.
// 2. sw.js num Chromium de verdade: o aviso que chega vira notificação com o nome e abre o painel na aba certa.
// 3. painel de admin › Pedidos de teste › "Aviso no celular": iPhone fora do app instalado, aviso bloqueado, ativar,
//    aviso de teste, desligar e tirar outro aparelho; celular e iPad sem rolagem para o lado.
//   node testes/avisos.js            (FOTOS=pasta para salvar os prints)
const path = require('path'), fs = require('fs'), http = require('http'), crypto = require('crypto');
const FN = path.join(__dirname, '..', 'server', 'functions');
const req = m => require(require.resolve(m, { paths: [FN] }));
const admin = req('firebase-admin'), webpush = req('web-push'), ece = req('http_ece');
const falhas = []; let ok = 0;
const confere = (nome, cond, extra = '') => { if (cond) { ok++; console.log('  ok   ' + nome); } else { falhas.push(nome); console.log('  FALHOU ' + nome + (extra ? ' -> ' + extra : '')); } };
const FOTOS = process.env.FOTOS; if (FOTOS) fs.mkdirSync(FOTOS, { recursive: true });

// a tiny fake of the Firestore admin API (the docs of a collection carry .ref, like the real one)
function fakeDb(dados) {
  const docRef = p => ({ id: p.split('/').pop(), get: async () => snap(p), set: async (v, o) => { dados[p] = { ...(o && o.merge ? dados[p] || {} : {}), ...v }; },
    create: async v => { if (p in dados) throw new Error('ALREADY_EXISTS'); dados[p] = { ...v }; },
    delete: async () => { delete dados[p]; }, collection: c => colRef(p + '/' + c) });
  const snap = p => ({ id: p.split('/').pop(), exists: p in dados, data: () => dados[p], ref: docRef(p) });
  const colRef = p => ({ doc: id => docRef(p + '/' + id),
    get: async () => ({ docs: Object.keys(dados).filter(k => k.startsWith(p + '/') && k.slice(p.length + 1).split('/').length === 1).map(snap) }) });
  return { collection: c => colRef(c), collectionGroup: () => ({ get: async () => ({ docs: [] }) }) };
}
Object.defineProperty(admin, 'auth', { configurable: true, value: () => ({
  verifyIdToken: async t => { if (t === 'tk-dono') return { uid: 'dono' }; if (t === 'tk-ana') return { uid: 'ana' }; throw new Error('token'); } }) });
Object.defineProperty(admin, 'firestore', { configurable: true, value: Object.assign(() => null, { FieldValue: {} }) });

// a made-up phone: its own keys, like a browser makes them (so we can open what the server sends)
function aparelho(host = 'fcm.googleapis.com') {
  const ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys();
  const auth = crypto.randomBytes(16);
  return { ecdh, auth, json: { endpoint: `https://${host}/fcm/send/${crypto.randomBytes(12).toString('hex')}`, keys: { p256dh: ecdh.getPublicKey().toString('base64url'), auth: auth.toString('base64url') } } };
}
const idDe = e => crypto.createHash('sha256').update(e).digest('hex').slice(0, 32);

// what web-push would send: recorded here; the test decides the answer of the push service
const enviados = []; let respostaDoServico = () => null;
webpush.sendNotification = async (sub, corpo, opc) => {
  enviados.push({ sub, corpo, opc });
  const st = respostaDoServico(sub);
  if (st) { const e = new Error('push ' + st); e.statusCode = st; throw e; }
  return { statusCode: 201 };
};
const avisos = require(path.join(FN, 'avisos.js'));
const painel = require(path.join(FN, 'painel.js'));

async function servidor() {
  console.log('Servidor: avisos.js');
  const dados = { 'admins/dono': {} };
  const db = fakeDb(dados);
  const chamaP = async (token, body) => { let st = 200, js = null;
    const res = { status(c) { st = c; return this; }, json(j) { js = j; return this; }, end() { return this; } };
    await painel.handler(db)({ method: 'POST', headers: token ? { authorization: 'Bearer ' + token } : {}, body }, res); return { st, js }; };

  confere('outra conta não liga, não vê e não testa o aviso', (await chamaP('tk-ana', { acao: 'avisos', fazer: 'estado' })).st === 403 &&
    (await chamaP('tk-ana', { acao: 'avisos', fazer: 'ligar', inscricao: aparelho().json })).st === 403 && (await chamaP(null, { acao: 'avisos', fazer: 'testar' })).st === 401 &&
    !Object.keys(dados).some(k => k.startsWith('avisosAdmin/')));
  const e1 = await chamaP('tk-dono', { acao: 'avisos', fazer: 'estado' });
  const chave = dados['sistema/avisos'];
  confere('estado: devolve a chave pública e nenhum aparelho', e1.st === 200 && e1.js.publica === chave.publica && e1.js.aparelhos.length === 0 && !('privada' in e1.js), JSON.stringify(e1.js));
  confere('as chaves do aviso são feitas uma vez e guardadas em sistema/avisos', /^[A-Za-z0-9_-]{87}$/.test(chave.publica) && /^[A-Za-z0-9_-]{43}$/.test(chave.privada));
  { const d2 = { 'admins/dono': {} }, db2 = fakeDb(d2); avisos._zera();
    const [a, b2] = await Promise.all([avisos.chaves(db2), (avisos._zera(), avisos.chaves(db2))]);
    confere('duas funções fazendo as chaves ao mesmo tempo: fica um par só', a.publica === b2.publica && d2['sistema/avisos'].publica === a.publica, a.publica + ' / ' + b2.publica); }
  avisos._zera();
  confere('depois de reiniciar a função, usa as mesmas chaves', (await chamaP('tk-dono', { acao: 'avisos', fazer: 'estado' })).js.publica === chave.publica && dados['sistema/avisos'].privada === chave.privada);

  const ruins = [
    ['endereço http', { ...aparelho().json, endpoint: 'http://fcm.googleapis.com/fcm/send/x' }],
    ['endereço de outro site', aparelho('meu-servidor.com').json],
    ['site que só termina parecido', aparelho('evilfcm.googleapis.com.ataque.com').json],
    ['porta estranha', { ...aparelho().json, endpoint: 'https://fcm.googleapis.com:8443/fcm/send/x' }],
    ['sem chaves', { endpoint: aparelho().json.endpoint }],
    ['chave com letras estranhas', { ...aparelho().json, keys: { p256dh: '<script>'.repeat(11), auth: 'x'.repeat(22) } }],
    ['nada', null]];
  for (const [nome, sub] of ruins) confere(`recusa inscrição: ${nome}`, (await chamaP('tk-dono', { acao: 'avisos', fazer: 'ligar', inscricao: sub })).st === 400);
  confere('nada guardado com inscrição ruim', !Object.keys(dados).some(k => k.startsWith('avisosAdmin/')));

  const iphone = aparelho('web.push.apple.com'), android = aparelho('fcm.googleapis.com');
  const l1 = await chamaP('tk-dono', { acao: 'avisos', fazer: 'ligar', inscricao: iphone.json, aparelho: 'iPhone<b>' });
  const k1 = 'avisosAdmin/' + idDe(iphone.json.endpoint);
  confere('ligar: guarda o aparelho do dono com id do endereço', l1.st === 200 && l1.js.id === idDe(iphone.json.endpoint) && dados[k1] && dados[k1].uid === 'dono' &&
    dados[k1].endpoint === iphone.json.endpoint && dados[k1].keys.auth === iphone.json.keys.auth, JSON.stringify(l1.js));
  confere('o nome do aparelho é limpo', dados[k1].aparelho === 'iPhoneb');
  await chamaP('tk-dono', { acao: 'avisos', fazer: 'ligar', inscricao: iphone.json, aparelho: 'iPhone' });
  confere('ligar de novo o mesmo aparelho não repete', Object.keys(dados).filter(k => k.startsWith('avisosAdmin/')).length === 1);
  await chamaP('tk-dono', { acao: 'avisos', fazer: 'ligar', inscricao: android.json, aparelho: 'Android' });
  // a device of someone who was admin and no longer is
  const velho = aparelho(); dados['avisosAdmin/' + idDe(velho.json.endpoint)] = { uid: 'ex', ...velho.json, aparelho: 'Android', em: 1 };
  const e2 = (await chamaP('tk-dono', { acao: 'avisos', fazer: 'estado' })).js;
  confere('estado: lista só os aparelhos do dono', e2.aparelhos.length === 2 && e2.aparelhos.every(a => ['iPhone', 'Android'].includes(a.aparelho)) && !JSON.stringify(e2).includes('endpoint'));

  enviados.length = 0;
  const t = await chamaP('tk-dono', { acao: 'avisos', fazer: 'testar' });
  confere('aviso de teste vai para os 2 aparelhos do dono (não para o ex-admin)', t.st === 200 && t.js.enviados === 2 && enviados.length === 2 && !enviados.some(x => x.sub.endpoint === velho.json.endpoint), JSON.stringify(t.js));
  confere('com as chaves guardadas, vale 3 dias e é urgente', enviados.every(x => x.opc.vapidDetails.publicKey === chave.publica && x.opc.vapidDetails.privateKey === chave.privada &&
    /^https:\/\//.test(x.opc.vapidDetails.subject) && x.opc.TTL === 3 * 86400 && x.opc.urgency === 'high'));

  console.log('Servidor: pedido novo');
  enviados.length = 0;
  const pedido = { nome: 'Zé Carlos', email: 'ze@banda.com', cidade: 'Santos', banda: 'Banda do Zé', status: 'novo' };
  const r = await avisos.novoPedido(db, pedido, 'a'.repeat(32));
  const msg = JSON.parse(enviados[0].corpo);
  confere('pedido novo: aviso para os aparelhos do dono', r.enviados === 2 && enviados.length === 2, JSON.stringify(r));
  confere('o aviso diz quem pediu, de onde e a banda, e abre a aba Pedidos de teste', msg.titulo === 'Novo pedido para testar o app' && msg.corpo === 'Zé Carlos · Santos · banda Banda do Zé. Toque para aprovar.' &&
    msg.link === '/admin.html#beta' && msg.tag === 'beta-' + 'a'.repeat(32), JSON.stringify(msg));
  confere('o e-mail e o WhatsApp não vão no aviso', !/ze@banda|whatsapp/i.test(enviados[0].corpo));
  confere('sem cidade e banda: só o nome', avisos.textoPedido({ nome: 'Bia' }).corpo === 'Bia. Toque para aprovar.');

  // the real encryption: what web-push builds, the phone opens with its own key
  const det = webpush.generateRequestDetails(android.json, enviados[0].corpo, { vapidDetails: { subject: 'https://salvetheapp.web.app', publicKey: chave.publica, privateKey: chave.privada }, TTL: 60 });
  const aberto = ece.decrypt(det.body, { version: 'aes128gcm', privateKey: android.ecdh, authSecret: android.auth }).toString();
  confere('o texto vai cifrado e só o aparelho abre', !det.body.toString('latin1').includes('Zé') && JSON.parse(aberto).corpo.startsWith('Zé Carlos'));
  confere('o pedido vai com a assinatura do app (VAPID) para o serviço de aviso', /^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=/.test(det.headers.Authorization) && det.endpoint === android.json.endpoint);

  enviados.length = 0; respostaDoServico = sub => sub.endpoint === iphone.json.endpoint ? 410 : null;
  const r2 = await avisos.novoPedido(db, pedido, 'b'.repeat(32));
  confere('aparelho que desligou o aviso (410) é apagado; o outro recebe', r2.enviados === 1 && r2.apagados === 1 && !dados[k1] && dados['avisosAdmin/' + idDe(android.json.endpoint)], JSON.stringify(r2));
  respostaDoServico = () => 500;
  const r3 = await avisos.novoPedido(db, pedido, 'c'.repeat(32));
  confere('erro passageiro do serviço (500): não apaga o aparelho', r3.enviados === 0 && r3.apagados === 0 && dados['avisosAdmin/' + idDe(android.json.endpoint)]);
  respostaDoServico = () => null;
  confere('desligar só o aparelho do dono: o do ex-admin fica', (await chamaP('tk-dono', { acao: 'avisos', fazer: 'desligar', id: idDe(velho.json.endpoint) })).st === 200 && dados['avisosAdmin/' + idDe(velho.json.endpoint)]);
  confere('desligar pelo endereço deste aparelho', (await chamaP('tk-dono', { acao: 'avisos', fazer: 'desligar', inscricao: { endpoint: android.json.endpoint } })).st === 200 && !dados['avisosAdmin/' + idDe(android.json.endpoint)]);
  confere('aviso de teste sem aparelho ligado: explica', /Ativar aviso neste aparelho/.test((await chamaP('tk-dono', { acao: 'avisos', fazer: 'testar' })).js.erro));
  confere('id estranho é recusado', (await chamaP('tk-dono', { acao: 'avisos', fazer: 'desligar', id: '../admins/dono' })).st === 400 && dados['admins/dono']);
  delete dados['avisosAdmin/' + idDe(velho.json.endpoint)];
  enviados.length = 0;
  confere('sem nenhum aparelho: pedido novo não manda nada nem quebra', (await avisos.novoPedido(db, pedido, 'd'.repeat(32))).aparelhos === 0 && !enviados.length);

  console.log('Regras e publicação');
  const idx = fs.readFileSync(path.join(FN, 'index.js'), 'utf8');
  confere('função avisoBeta: roda quando chega um pedido novo em pedidosBeta, no Brasil', /exports\.avisoBeta = onDocumentCreated\(\{ document: 'pedidosBeta\/\{id\}', region: 'southamerica-east1'/.test(idx));
  const regras = fs.readFileSync(path.join(__dirname, '..', 'firebase', 'firestore.rules'), 'utf8');
  confere('regras: nenhuma regra abre avisosAdmin nem sistema/avisos (só o servidor)', !/match \/avisosAdmin/.test(regras) && !/match \/sistema\/(avisos|\{)/.test(regras) && !/match \/\{document=\*\*\}/.test(regras));
  const pkg = JSON.parse(fs.readFileSync(path.join(FN, 'package.json'), 'utf8'));
  confere('web-push com versão fixa', pkg.dependencies['web-push'] === '3.6.7');
}

async function telas() {
  const { chromium, devices } = require('playwright');
  const APP = path.join(__dirname, '..', 'app');
  const TIPOS = { '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
  const REL = { geradoEm: Date.now(), vistoEm: 0, pessoas: [], bandas: [], caio: [], aberturas: [], sugestoes: [], grupos: {},
    resumo: { pessoas: 0, novas7: 0, novasNaoVistas: 0, ativosHoje: 0, ativos7: 0, ativos30: 0, bandas: 0, bandasNoLimite: 0, gastoMes: 0, mes: '2026-12', caio14: 0, sugestoesAbertas: 0, bugsNaFila: 0, prsParaJuntar: 0, betaNovos: 1 },
    config: { cadastroAberto: false, limiteReais: 20, dolar: 6 },
    beta: [{ id: 'a'.repeat(32), nome: 'Zé Carlos', email: 'ze@banda.com', whatsapp: '(11) 91234-5678', cidade: 'Santos', banda: 'Banda do Zé', papel: 'lider', status: 'novo', criadoEm: Date.now() - 3600e3, vezes: 1 }] };
  let AVTESTE = '{}';
  const srv = http.createServer((rq, res) => {
    const f = path.join(APP, decodeURIComponent(rq.url.split('?')[0]).replace(/\/$/, '/index.html'));
    if (!f.startsWith(APP) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
    let b = fs.readFileSync(f);
    if (f.endsWith('admin.html')) b = String(b).replace('<script src="admin.js">', `<script>window.__testAvisos = ${AVTESTE}; if (window.__avisoExtras) window.__avisoExtras(window.__testAvisos); window.__testAdmin = { relatorio: ${JSON.stringify(REL)}, chamadas: [],
      async chamar(m, c) { this.chamadas.push([m, c]); if (c && c.acao === 'avisos') { const r = await window.__painel(c); if (r && r.code) { const e = new Error(r.erro); e.status = r.code; throw e; } return r; } return { ok: true }; } };</script><script src="admin.js">`);
    res.writeHead(200, { 'Content-Type': TIPOS[path.extname(f)] || 'application/octet-stream' }); res.end(b);
  });
  await new Promise(r => srv.listen(0, r));
  const url = `http://localhost:${srv.address().port}/`;
  const b = await chromium.launch(), erros = [];
  const semRolagem = p => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);

  console.log('sw.js: o aviso vira notificação');
  {
    // the new headless Chromium (channel 'chromium') shows notifications; the old one always says "denied"
    const b2 = await chromium.launch({ channel: 'chromium' }).catch(() => null);
    if (!b2) console.log('  (este Chromium não mostra notificações; pulei esta parte)');
    if (b2) {
    const ctx = await b2.newContext(); await ctx.grantPermissions(['notifications']);
    const p = await ctx.newPage(); p.on('pageerror', e => erros.push('sw: ' + e.stack));
    await p.goto(url + 'beta.html');
    await p.evaluate(async () => { await navigator.serviceWorker.register('sw.js', { scope: './' }); await navigator.serviceWorker.ready; });
    const cdp = await ctx.newCDPSession(p);
    await cdp.send('ServiceWorker.enable');
    const regId = await new Promise(res => { cdp.on('ServiceWorker.workerRegistrationUpdated', ev => { const r = ev.registrations.find(x => !x.isDeleted); if (r) res(r.registrationId); }); });
    const deliver = data => cdp.send('ServiceWorker.deliverPushMessage', { origin: url.slice(0, -1), registrationId: regId, data });
    await deliver(JSON.stringify(avisos.textoPedido({ nome: 'Zé Carlos', cidade: 'Santos', banda: 'Banda do Zé' })));
    await p.waitForTimeout(400);
    const notas = await p.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).map(n => ({ t: n.title, b: n.body, d: n.data })));
    confere('a notificação mostra o título e quem pediu', notas.length === 1 && notas[0].t === 'Novo pedido para testar o app' && /^Zé Carlos · Santos/.test(notas[0].b), JSON.stringify(notas));
    confere('tocar abre o painel na aba Pedidos de teste', notas[0] && notas[0].d.link === '/admin.html#beta');
    await deliver(JSON.stringify({ titulo: 'x', corpo: 'y', link: 'https://golpe.com/' }));
    await p.waitForTimeout(300);
    const n2 = await p.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).map(n => n.data.link));
    confere('link de fora do site nunca é aberto (vira o painel)', n2.every(l => l === '/admin.html#beta'), JSON.stringify(n2));
    const sw = fs.readFileSync(path.join(APP, 'sw.js'), 'utf8');
    confere('link de fora do site: nenhuma notificação aponta para fora', n2.length === 2);
    confere('sw.js não mexe no carregamento do app (sem fetch e sem cache)', !/addEventListener\(\s*'fetch'/.test(sw) && !/caches\./.test(sw));
    await b2.close();
    }
  }

  const casos = [
    ['iPhone fora do app instalado', devices['iPhone 13'], { ios: true, instalado: false, temPush: false }],
    ['iPhone com aviso bloqueado', devices['iPhone 13'], { ios: true, instalado: true, temPush: true, permissao: 'denied' }],
    ['navegador sem aviso', { viewport: { width: 1180, height: 820 } }, { ios: false, temPush: false }],
  ];
  for (const [nome, opc, av] of casos) {
    AVTESTE = JSON.stringify(av);
    const ctx = await b.newContext(opc); const p = await ctx.newPage(); p.on('pageerror', e => erros.push(nome + ': ' + e.stack));
    const db = fakeDb({ 'admins/dono': {} }); await p.exposeFunction('__painel', c => painel.acao(db, 'dono', c));
    await p.goto(url + 'admin.html#beta'); await p.waitForSelector('#aviso button, #aviso a.btn, #aviso p:not(.muted)');
    const tx = await p.textContent('#aviso');
    if (nome.startsWith('iPhone fora')) confere(`${nome}: explica instalar na tela de início e leva para lá`, /só funciona com o app instalado na tela de início/.test(tx) && /Instalar o app/.test(tx) && (await p.getAttribute('#aviso a.btn', 'href')) === './');
    if (nome.endsWith('bloqueado')) confere(`${nome}: ensina liberar em Ajustes`, /Ajustes › Notificações › salvetheapp/.test(tx) && /Já liberei/.test(tx));
    if (nome === 'navegador sem aviso') confere(`${nome}: diz para usar o Chrome no Android ou o app no iPhone`, /Este navegador não recebe avisos/.test(tx) && /Chrome/.test(tx));
    confere(`${nome}: sem rolagem para o lado`, await semRolagem(p));
    if (FOTOS && nome.startsWith('iPhone fora')) await p.screenshot({ path: path.join(FOTOS, 'celular-1-instalar-primeiro.png'), fullPage: true });
    await ctx.close();
  }

  for (const [nome, opc] of [['celular', devices['Pixel 7']], ['iPad', { viewport: { width: 1180, height: 820 }, deviceScaleFactor: 2 }]]) {
    console.log(`Painel › Aviso no celular (${nome})`);
    const ap = aparelho(), outro = aparelho('web.push.apple.com');
    AVTESTE = JSON.stringify({ ios: false, instalado: true, temPush: true, permissao: 'default', inscricao: undefined });
    const dados = { 'admins/dono': {} }, db = fakeDb(dados);
    await painel.acao(db, 'dono', { acao: 'avisos', fazer: 'ligar', inscricao: outro.json, aparelho: 'iPhone' });
    const ctx = await b.newContext(opc); const p = await ctx.newPage(); p.on('pageerror', e => erros.push('admin ' + nome + ': ' + e.stack));
    await p.exposeFunction('__painel', c => painel.acao(db, 'dono', c));
    await p.exposeFunction('__inscricao', () => ap.json);
    const velha = aparelho(); await p.exposeFunction('__velha', () => velha.json);
    // a fake push manager: the browser part we cannot run here (it talks to Google's push service)
    await p.addInitScript(() => { window.__avisoExtras = av => {
      let sub = null; window.__pediu = 0; window.__tirou = [];
      const fazSub = j => ({ endpoint: j.endpoint, toJSON: () => j, unsubscribe: async () => { window.__tirou.push(j.endpoint); sub = null; return true; } });
      window.__poeVelha = async () => { sub = fazSub(await window.__velha()); };
      av.pedePermissao = async () => { window.__pediu++; av.permissao = 'granted'; return 'granted'; };
      av.registro = { pushManager: { getSubscription: async () => sub, subscribe: async o => { window.__chaveUsada = Array.from(o.applicationServerKey).length; sub = fazSub(await window.__inscricao()); return sub; } } };
      Object.defineProperty(av, 'inscricao', { get: () => sub });
    }; });
    enviados.length = 0;
    await p.goto(url + 'admin.html#beta'); await p.waitForSelector('#aviso [data-estado]');
    // the browser still keeps an old address that the server already threw away (it died / other keys)
    await p.evaluate(() => window.__poeVelha()); await p.click('[data-k="resumo"]'); await p.click('[data-k="beta"]'); await p.waitForSelector('#aviso [data-estado]');
    confere(`${nome}: aparece na aba Pedidos de teste, desligado, com o botão Ativar`, (await p.getAttribute('#aviso .aviso', 'data-estado')) === 'desligado' && await p.isVisible('#aviso button:has-text("Ativar aviso neste aparelho")'));
    confere(`${nome}: mostra o outro aparelho que já recebe`, /Recebe o aviso: 1 aparelho/.test(await p.textContent('#aviso')) && /iPhone · ligado em/.test(await p.textContent('#aviso')));
    confere(`${nome}: botões com pelo menos 44 px e sem rolagem para o lado`, await p.evaluate(() => [...document.querySelectorAll('#aviso .btn')].every(e => e.getBoundingClientRect().height >= 44)) && await semRolagem(p),
      await p.evaluate(() => [...document.querySelectorAll('#aviso .btn')].map(e => e.getBoundingClientRect().height).join(',')));
    if (FOTOS) await p.screenshot({ path: path.join(FOTOS, `${nome}-2-desligado.png`), fullPage: true });
    await p.click('#aviso button:has-text("Ativar aviso neste aparelho")');
    await p.waitForSelector('#aviso [data-estado="ligado"]');
    const id = idDe(ap.json.endpoint);
    confere(`${nome}: Ativar pede permissão, usa a chave do servidor e guarda este aparelho`, (await p.evaluate(() => window.__pediu)) === 1 && (await p.evaluate(() => window.__chaveUsada)) === 65 &&
      dados['avisosAdmin/' + id] && dados['avisosAdmin/' + id].uid === 'dono' && dados['avisosAdmin/' + id].aparelho === (nome === 'celular' ? 'Android' : 'computador'), JSON.stringify(dados['avisosAdmin/' + id] || {}));
    await p.waitForTimeout(150);
    confere(`${nome}: o endereço velho que o servidor não tem é trocado por um novo`, (await p.evaluate(() => window.__tirou)).includes(velha.json.endpoint) && !dados['avisosAdmin/' + idDe(velha.json.endpoint)]);
    confere(`${nome}: logo depois de ativar já manda um aviso de teste para os aparelhos`, enviados.length === 2 && JSON.parse(enviados[0].corpo).titulo === 'Aviso de teste');
    confere(`${nome}: fica "Ligado neste aparelho" com teste e desligar`, /Ligado neste aparelho/.test(await p.textContent('#aviso')) && await p.isVisible('#aviso button:has-text("Mandar um aviso de teste")') && await p.isVisible('#aviso button:has-text("Desligar neste aparelho")'));
    if (FOTOS) await p.screenshot({ path: path.join(FOTOS, `${nome}-3-ligado.png`), fullPage: true });
    enviados.length = 0; await p.click('#aviso button:has-text("Mandar um aviso de teste")'); await p.waitForTimeout(150);
    confere(`${nome}: aviso de teste de novo`, enviados.length === 2 && /Aviso de teste enviado/.test(await p.textContent('#toast')));
    await p.click(`#aviso [data-aparelho="${idDe(outro.json.endpoint)}"] button`); await p.waitForTimeout(150);
    confere(`${nome}: Tirar outro aparelho da lista`, !dados['avisosAdmin/' + idDe(outro.json.endpoint)] && /Recebe o aviso: 1 aparelho/.test(await p.textContent('#aviso')));
    await p.click('#aviso button:has-text("Desligar neste aparelho")'); await p.waitForSelector('#aviso [data-estado="desligado"]');
    confere(`${nome}: Desligar tira este aparelho do servidor e daqui`, !dados['avisosAdmin/' + id] && !/Recebe/.test(await p.textContent('#aviso')));
    respostaDoServico = sub => sub.endpoint === ap.json.endpoint ? 410 : null;
    await p.click('#aviso button:has-text("Ativar aviso neste aparelho")'); await p.waitForTimeout(300);
    confere(`${nome}: se o aviso de teste não chega, não diz "Pronto" e volta para desligado`, /Não consegui entregar o aviso neste aparelho/.test(await p.textContent('#toast')) &&
      (await p.getAttribute('#aviso .aviso', 'data-estado')) === 'desligado' && !dados['avisosAdmin/' + id]);
    respostaDoServico = () => null;
    // the panel's list of beta requests still works under the card
    confere(`${nome}: a lista de pedidos continua embaixo`, /Zé Carlos/.test(await p.textContent('main')) && await p.isVisible(`[data-id="${'a'.repeat(32)}"] [data-decisao="aprovar"]`));
    await ctx.close();
  }
  confere('sem erros de JavaScript', !erros.length, erros.join('\n'));
  await b.close(); srv.close();
}

(async () => {
  await servidor();
  await telas();
  console.log(falhas.length ? `\n${falhas.length} falharam, ${ok} ok` : `\nTudo certo (${ok})`);
  process.exit(falhas.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
