// Teste da página de pedido de acesso ao teste (rápido, sem internet; precisa de `cd server/functions && npm ci`):
// 1. servidor: a função pedidoBeta confere os dados, barra robôs (campo escondido, rápido demais, muitos pedidos do
//    mesmo endereço), não repete a mesma pessoa e grava em pedidosBeta/{id}; só o dono lê (regras); no painel, aprovar
//    cria um código de acesso de 1 banda, recusar/voltar desligam o código, apagar some com os dados.
// 2. página beta.html (salvetheapp-3cceb.web.app/beta) no celular e no iPad: formulário, avisos de erro, ?de=video, tela de pronto.
// 3. painel de admin: aba "Pedidos de teste" com aprovar, a mensagem pronta (copiar, WhatsApp, e-mail) e o número na aba.
//   node testes/beta.js            (FOTOS=pasta para salvar os prints)
const path = require('path'), fs = require('fs'), http = require('http');
const FN = path.join(__dirname, '..', 'server', 'functions');
const admin = require(require.resolve('firebase-admin', { paths: [FN] }));
const falhas = []; let ok = 0;
const confere = (nome, cond, extra = '') => { if (cond) { ok++; console.log('  ok   ' + nome); } else { falhas.push(nome); console.log('  FALHOU ' + nome + (extra ? ' -> ' + extra : '')); } };
const FOTOS = process.env.FOTOS; if (FOTOS) fs.mkdirSync(FOTOS, { recursive: true });

// a tiny fake of the Firestore admin API
function fakeDb(dados) {
  const snap = p => ({ id: p.split('/').pop(), exists: p in dados, data: () => dados[p] });
  const docRef = p => ({ id: p.split('/').pop(), get: async () => snap(p), set: async (v, o) => { dados[p] = { ...(o && o.merge ? dados[p] || {} : {}), ...v }; },
    delete: async () => { delete dados[p]; }, collection: c => colRef(p + '/' + c) });
  const colRef = p => ({ doc: id => docRef(p + '/' + id),
    get: async () => ({ docs: Object.keys(dados).filter(k => k.startsWith(p + '/') && k.slice(p.length + 1).split('/').length === 1).map(snap) }) });
  return { collection: c => colRef(c), collectionGroup: () => ({ get: async () => ({ docs: [] }) }) };
}
Object.defineProperty(admin, 'auth', { configurable: true, value: () => ({
  verifyIdToken: async t => { if (t === 'tk-dono') return { uid: 'dono' }; if (t === 'tk-ana') return { uid: 'ana' }; throw new Error('token'); },
  listUsers: async () => ({ users: [{ uid: 'dono', displayName: 'Malak', email: 'dono@x.com', metadata: { creationTime: new Date().toUTCString() }, providerData: [] },
    { uid: 'z1', displayName: 'Zé', email: 'ze@banda.com', metadata: { creationTime: new Date().toUTCString() }, providerData: [] }] }),
}) });
Object.defineProperty(admin, 'firestore', { configurable: true, value: Object.assign(() => null, { FieldValue: {} }) });
const beta = require(path.join(FN, 'beta.js'));
const painel = require(path.join(FN, 'painel.js'));

const certo = { nome: '  Zé   Carlos ', email: 'Ze@Banda.com ', whatsapp: '(11) 91234-5678', cidade: 'Santos', banda: 'Banda do Zé', papel: 'lider', instrumento: 'trompete',
  tamanho: '5-8', conheceu: 'video', mensagem: 'Tocamos samba.', aceite: true, site: '', de: 'video', t: 9000 };

async function servidor() {
  console.log('Servidor: pedidoBeta');
  const dados = { 'admins/dono': {}, 'config/app': { cadastroAberto: false } };
  const db = fakeDb(dados);
  const chama = async (body, ip = '1.2.3.4', metodo = 'POST') => { let st = 200, js = null;
    const res = { status(c) { st = c; return this; }, json(j) { js = j; return this; } };
    await beta.handler(db)({ method: metodo, headers: { 'x-forwarded-for': 'falso-' + Math.random() + ', ' + ip }, body }, res); return { st, js }; };
  const pedidos = () => Object.keys(dados).filter(k => k.startsWith('pedidosBeta/'));

  confere('GET é recusado', (await chama(null, '9.9.9.9', 'GET')).st === 405);
  confere('sem nome: recusado com aviso', (await chama({ ...certo, nome: ' ' })).js.erro === 'Escreva o seu nome.');
  confere('e-mail errado: recusado', /e-mail/.test((await chama({ ...certo, email: 'ze@banda' })).js.erro));
  confere('WhatsApp com letras: recusado', /WhatsApp/.test((await chama({ ...certo, whatsapp: 'liga pra mim' })).js.erro));
  confere('sem concordar com os dados: recusado', /concorda/.test((await chama({ ...certo, aceite: 'sim' })).js.erro));
  confere('nada gravado com erro', pedidos().length === 0);
  const r = await chama(certo, '5.5.5.5');
  confere('pedido certo: 200 ok', r.st === 200 && r.js.ok, JSON.stringify(r.js));
  const [k] = pedidos(), p = dados[k];
  confere('grava em pedidosBeta com id do e-mail (não o e-mail no caminho)', pedidos().length === 1 && /^pedidosBeta\/[a-f0-9]{32}$/.test(k) && !k.includes('@'));
  confere('nome limpo, e-mail em minúsculas, status novo', p.nome === 'Zé Carlos' && p.email === 'ze@banda.com' && p.status === 'novo' && p.vezes === 1 && p.de === 'video', JSON.stringify(p));
  confere('guarda banda, papel, tamanho, como conheceu e mensagem', p.banda === 'Banda do Zé' && p.papel === 'lider' && p.tamanho === '5-8' && p.conheceu === 'video' && p.mensagem === 'Tocamos samba.');
  confere('não guarda o campo escondido, o tempo nem o "aceite"', !('site' in p) && !('t' in p) && !('aceite' in p));
  await chama({ ...certo, email: 'ZE@banda.com', banda: 'Banda Nova', whatsapp: '11 90000-0000' }, '5.5.5.6');
  confere('a mesma pessoa pedindo de novo cai no mesmo pedido, sem trocar as respostas da 1ª vez', pedidos().length === 1 && dados[k].vezes === 2 &&
    dados[k].banda === 'Banda do Zé' && dados[k].whatsapp === '(11) 91234-5678' && dados[k].ultimaResposta.banda === 'Banda Nova', JSON.stringify(dados[k]));
  confere('papel e escolhas fora da lista viram vazio', (await chama({ ...certo, email: 'x@y.com', papel: 'hacker', tamanho: '1000', de: '<script>' }, '7.7.7.7')).st === 200 &&
    Object.values(dados).some(d => d.email === 'x@y.com' && d.papel === '' && d.tamanho === '' && d.de === ''));
  const antes = pedidos().length;
  confere('robô que preenche o campo escondido: parece ok, nada gravado', (await chama({ ...certo, email: 'robo@x.com', site: 'http://spam' }, '8.8.8.8')).js.ok && pedidos().length === antes);
  confere('preenchido rápido demais (robô): nada gravado', (await chama({ ...certo, email: 'robo2@x.com', t: 300 }, '8.8.8.8')).js.ok && pedidos().length === antes);
  confere('sem o tempo da página (robô): nada gravado', (await chama({ ...certo, email: 'robo3@x.com', t: undefined }, '8.8.8.8')).js.ok && (await chama({ ...certo, email: 'robo4@x.com', t: 0 }, '8.8.8.8')).js.ok && pedidos().length === antes);
  confere('o endereço real é o último do x-forwarded-for (o Google põe no fim)', beta.ipDe({ headers: { 'x-forwarded-for': '1.1.1.1, 2.2.2.2' } }) === '2.2.2.2' && beta.ipDe({ headers: {}, ip: '3.3.3.3' }) === '3.3.3.3');
  let ult; for (let i = 0; i < 7; i++) ult = await chama({ ...certo, email: `p${i}@x.com` }, '6.6.6.6');
  confere('mais de 6 pedidos do mesmo endereço no dia: 429, mesmo trocando o começo do x-forwarded-for', ult.st === 429 && pedidos().length === antes + 6, ult.st);
  const hoje = new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
  confere('o endereço de internet não fica guardado, só um HMAC com chave secreta', !JSON.stringify(dados).includes('6.6.6.6') && dados['sistemaBetaIps/' + hoje] &&
    Object.keys(dados['sistemaBetaIps/' + hoje]).every(h => /^[a-f0-9]{20}$/.test(h)) && /^[a-f0-9]{48}$/.test(dados['sistema/beta'].chave));
  const ontem = new Date(Date.now() - 3 * 3600e3 - 864e5).toISOString().slice(0, 10);
  delete dados['sistemaBetaIps/' + hoje]; dados['sistemaBetaIps/' + ontem] = { abc: 3 };
  await chama({ ...certo, email: 'novo-dia@x.com' }, '9.9.9.1');
  confere('os dias anteriores são apagados', !dados['sistemaBetaIps/' + ontem] && dados['sistemaBetaIps/' + hoje]);

  console.log('Painel: aprovar, recusar, apagar');
  const chamaP = async (metodo, token, body) => { let st = 200, js = null;
    const res = { status(c) { st = c; return this; }, json(j) { js = j; return this; }, end() { return this; } };
    await painel.handler(db)({ method: metodo, headers: token ? { authorization: 'Bearer ' + token } : {}, body }, res); return { st, js }; };
  const id = k.split('/')[1];
  confere('outra conta não vê nem aprova pedidos', (await chamaP('GET', 'tk-ana')).st === 403 && (await chamaP('POST', 'tk-ana', { acao: 'beta', id, decisao: 'aprovar' })).st === 403 && dados[k].status === 'novo');
  let rel = (await chamaP('GET', 'tk-dono')).js;
  const ze = rel.beta.find(x => x.id === id);
  confere('o relatório traz os pedidos e o número esperando', rel.beta.length === pedidos().length && rel.resumo.betaNovos === pedidos().length && ze.nome === 'Zé Carlos', JSON.stringify(rel.resumo));
  confere('mostra que a pessoa já tem conta (mesmo e-mail)', ze.temConta === true);
  const ap = await chamaP('POST', 'tk-dono', { acao: 'beta', id, decisao: 'aprovar' });
  const cod = ap.js.codigo;
  confere('aprovar devolve um código de 8 letras', ap.st === 200 && /^[A-HJ-NP-Z2-9]{8}$/.test(cod), JSON.stringify(ap.js));
  confere('o código vale para 1 banda, ativo, com o nome na nota', dados['codigos/' + cod] && dados['codigos/' + cod].ativo === true && dados['codigos/' + cod].limite === 1 &&
    dados['codigos/' + cod].usados === 0 && dados['codigos/' + cod].nota === 'Pedido de teste ' + id.slice(0, 8), JSON.stringify(dados['codigos/' + cod]));
  confere('o código não guarda nome nem banda (apagar o pedido apaga os dados)', !/Zé|Banda/.test(JSON.stringify(dados['codigos/' + cod])));
  confere('o código tem só os campos que as regras aceitam', Object.keys(dados['codigos/' + cod]).every(x => ['ativo', 'limite', 'usados', 'nota', 'criadoEm', 'ultimaBanda'].includes(x)));
  confere('pedido aprovado com código e quem decidiu', dados[k].status === 'aprovado' && dados[k].codigo === cod && dados[k].decididoPor === 'dono');
  confere('aprovar de novo devolve o mesmo código (não cria outro)', (await chamaP('POST', 'tk-dono', { acao: 'beta', id, decisao: 'aprovar' })).js.codigo === cod &&
    Object.keys(dados).filter(x => x.startsWith('codigos/')).length === 1);
  await chama({ ...certo, banda: 'Tentou mudar' }, '4.4.4.4');
  confere('pedir de novo depois de aprovado não muda a decisão', dados[k].status === 'aprovado' && dados[k].codigo === cod && dados[k].banda === 'Banda do Zé');
  confere('o painel mostra o que a pessoa escreveu da última vez', (await chamaP('GET', 'tk-dono')).js.beta.find(x => x.id === id).ultimaResposta.banda === 'Tentou mudar');
  dados['bands/b9'] = { name: 'Banda do Zé', owner: 'z1', createdAt: Date.now(), codigo: cod };
  rel = (await chamaP('GET', 'tk-dono')).js;
  confere('o painel mostra a banda criada com o código', rel.beta.find(x => x.id === id).bandaCriada === 'Banda do Zé');
  confere('recusar um aprovado desliga o código', (await chamaP('POST', 'tk-dono', { acao: 'beta', id, decisao: 'recusar' })).st === 200 && dados[k].status === 'recusado' && dados['codigos/' + cod].ativo === false);
  confere('voltar para esperando', (await chamaP('POST', 'tk-dono', { acao: 'beta', id, decisao: 'reabrir' })).st === 200 && dados[k].status === 'novo');
  confere('id estranho é recusado', (await chamaP('POST', 'tk-dono', { acao: 'beta', id: '../admins/dono', decisao: 'apagar' })).st === 400 && dados['admins/dono']);
  confere('decisão desconhecida é recusada', (await chamaP('POST', 'tk-dono', { acao: 'beta', id, decisao: 'promover' })).st === 400);
  confere('apagar some com os dados da pessoa', (await chamaP('POST', 'tk-dono', { acao: 'beta', id, decisao: 'apagar' })).st === 200 && !(k in dados));

  console.log('Regras e publicação');
  const regras = fs.readFileSync(path.join(__dirname, '..', 'firebase', 'firestore.rules'), 'utf8');
  confere('regras: pedidosBeta só o dono lê, ninguém escreve pelo app', /match \/pedidosBeta\/\{id\} \{ allow read: if isAdmin\(\); allow write: if false; \}/.test(regras));
  const idx = fs.readFileSync(path.join(FN, 'index.js'), 'utf8');
  confere('função pedidoBeta publicada no Brasil, só aceita o site do app', /exports\.pedidoBeta = onRequest\(\{ region: 'southamerica-east1'[^)]*cors: ORIGINS/.test(idx));
  confere('salvetheapp-3cceb.web.app/beta abre a página', /'rewrites': \[\{'glob': '\/beta', 'path': '\/beta\.html'\}\]/.test(fs.readFileSync(path.join(__dirname, '..', 'ferramentas', 'deploy.py'), 'utf8')));
  const shim = fs.readFileSync(path.join(__dirname, '..', 'app-src', 'shim.js'), 'utf8');
  confere('o ícone do painel na tela inicial também conta os pedidos esperando', /collection\(fs, 'pedidosBeta'\), where\('status', '==', 'novo'\)/.test(shim));
}

async function telas() {
  const { chromium, devices } = require('playwright');
  const APP = path.join(__dirname, '..', 'app');
  const TIPOS = { '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png' };
  const REL = { geradoEm: Date.now(), vistoEm: 0, pessoas: [], bandas: [], caio: [], aberturas: [], sugestoes: [], grupos: {},
    resumo: { pessoas: 0, novas7: 0, novasNaoVistas: 0, ativosHoje: 0, ativos7: 0, ativos30: 0, bandas: 0, bandasNoLimite: 0, gastoMes: 0, mes: '2026-12', caio14: 0, sugestoesAbertas: 0, bugsNaFila: 0, prsParaJuntar: 0, betaNovos: 2 },
    config: { cadastroAberto: false, limiteReais: 20, dolar: 6 },
    beta: [
      { id: 'a'.repeat(32), nome: 'Zé Carlos', ultimaResposta: null, email: 'ze@banda.com', whatsapp: '(11) 91234-5678', cidade: 'Santos', banda: 'Banda do Zé', papel: 'lider', instrumento: 'trompete', tamanho: '5-8', conheceu: 'video', mensagem: 'Tocamos samba e pagode, 3 sopros.', de: 'video', status: 'novo', criadoEm: Date.now() - 3600e3, vezes: 1 },
      { id: 'b'.repeat(32), nome: 'Bia Lima', email: 'bia@gmail.com', whatsapp: '', cidade: 'Recife', banda: 'Frevo Novo', papel: 'arranjador', instrumento: 'sax', tamanho: '9+', conheceu: 'instagram', mensagem: '', de: '', status: 'novo', criadoEm: Date.now() - 2 * 3600e3, vezes: 2, temConta: true },
      { id: 'd'.repeat(32), nome: '=HYPERLINK("http://x","clique")', email: 'spam@x.com', status: 'recusado', criadoEm: Date.now() - 3 * 86400e3, vezes: 1 },
      { id: 'c'.repeat(32), nome: 'Teo', email: 'teo@x.com', whatsapp: '81 99999-0000', status: 'aprovado', codigo: 'K7QX2M9P', bandaCriada: 'Metais do Sul', criadoEm: Date.now() - 86400e3, vezes: 1 },
    ] };
  let recebido = null;
  const srv = http.createServer((req, res) => {
    const f = path.join(APP, decodeURIComponent(req.url.split('?')[0]).replace(/\/$/, '/index.html'));
    if (!f.startsWith(APP) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
    let b = fs.readFileSync(f);
    if (f.endsWith('admin.html')) b = String(b).replace('<script src="admin.js">', `<script>window.__testAdmin = { relatorio: ${JSON.stringify(REL)}, chamadas: [], chamar(m, c) { this.chamadas.push([m, c]); return c && c.decisao === 'aprovar' ? { ok: true, codigo: 'QW3E4R5T' } : { ok: true }; } };</script><script src="admin.js">`);
    res.writeHead(200, { 'Content-Type': TIPOS[path.extname(f)] || 'application/octet-stream' }); res.end(b);
  });
  await new Promise(r => srv.listen(0, r));
  const url = `http://localhost:${srv.address().port}/`;
  const b = await chromium.launch(), erros = [];
  const semRolagem = p => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);

  for (const [nome, opc] of [['celular', devices['iPhone 13']], ['iPad', { viewport: { width: 1180, height: 820 }, deviceScaleFactor: 2 }]]) {
    console.log(`Página beta.html (${nome})`);
    const ctx = await b.newContext(opc); const p = await ctx.newPage(); p.on('pageerror', e => erros.push(nome + ': ' + e.stack));
    await p.addInitScript(() => { window.__testBeta = c => { window.__enviado = c; return { status: 200, json: { ok: true } }; }; });
    await p.goto(url + 'beta.html?de=video');
    confere(`${nome}: título e chamada`, (await p.textContent('h1')) === 'O app que salva músicos.' && /Peça o seu acesso/.test(await p.textContent('#ftit')));
    confere(`${nome}: ?de=video já marca "Pelo vídeo"`, (await p.inputValue('#conheceu')) === 'video');
    confere(`${nome}: sem rolagem para o lado`, await semRolagem(p));
    confere(`${nome}: fundo preto do visual Noite`, (await p.evaluate(() => getComputedStyle(document.body).backgroundColor)) === 'rgb(6, 6, 7)');
    confere(`${nome}: campos com pelo menos 44 px para o dedo`, await p.evaluate(() => [...document.querySelectorAll('input[type=text],input[type=email],input[type=tel],select,button.enviar')].every(e => e.getBoundingClientRect().height >= 44)));
    confere(`${nome}: campos de texto com 16 px (o iPhone não dá zoom)`, await p.evaluate(() => [...document.querySelectorAll('input,select,textarea')].filter(e => e.type !== 'checkbox' && e.type !== 'radio' && e.id !== 'site').every(e => parseFloat(getComputedStyle(e).fontSize) >= 16)));
    if (FOTOS) await p.screenshot({ path: path.join(FOTOS, `${nome}-1-pagina.png`), fullPage: true });
    await p.click('#enviar');
    confere(`${nome}: sem nome avisa e marca o campo`, /Escreva o seu nome/.test(await p.textContent('#erro')) && (await p.getAttribute('#nome', 'aria-invalid')) === 'true' && !(await p.evaluate(() => window.__enviado)));
    await p.fill('#nome', 'Zé Carlos'); await p.fill('#email', 'ze@banda'); await p.click('#enviar');
    confere(`${nome}: e-mail errado avisa`, /e-mail/.test(await p.textContent('#erro')));
    await p.fill('#email', 'ze@banda.com'); await p.fill('#whatsapp', '(11) 91234-5678'); await p.fill('#cidade', 'Santos');
    await p.click('text=Dono ou líder da banda'); await p.fill('#banda', 'Banda do Zé'); await p.fill('#instrumento', 'trompete');
    await p.selectOption('#tamanho', '5-8'); await p.fill('#mensagem', 'Tocamos samba.');
    await p.click('#enviar');
    confere(`${nome}: sem concordar avisa`, /concorda/.test(await p.textContent('#erro')) && !(await p.evaluate(() => window.__enviado)));
    if (FOTOS) await p.screenshot({ path: path.join(FOTOS, `${nome}-2-preenchido.png`), fullPage: true });
    await p.click('.aceite'); await p.click('#enviar');
    await p.waitForSelector('.pronto');
    const env = await p.evaluate(() => window.__enviado);
    confere(`${nome}: manda tudo certo para o servidor`, env && env.nome === 'Zé Carlos' && env.email === 'ze@banda.com' && env.papel === 'lider' && env.tamanho === '5-8' && env.conheceu === 'video' && env.de === 'video' && env.aceite === true && env.site === '' && env.t > 0, JSON.stringify(env));
    confere(`${nome}: tela de pronto com o nome e os próximos passos`, /Pedido recebido, Zé!/.test(await p.textContent('.pronto h2')) && /Criar banda/.test(await p.textContent('.pronto')));
    await p.waitForTimeout(800);
    if (FOTOS) await p.screenshot({ path: path.join(FOTOS, `${nome}-3-pronto.png`), fullPage: false });
    await ctx.close();
    // the server says no (e.g. too many requests): the message shows and the button comes back
    const c2 = await b.newContext(opc); const p2 = await c2.newPage(); p2.on('pageerror', e => erros.push(nome + ' erro: ' + e.stack));
    await p2.addInitScript(() => { window.__testBeta = () => ({ status: 429, json: { erro: 'Muitos pedidos daqui hoje. Tente amanhã.' } }); });
    await p2.goto(url + 'beta.html'); await p2.fill('#nome', 'Ana'); await p2.fill('#email', 'ana@x.com'); await p2.click('.aceite'); await p2.click('#enviar');
    await p2.waitForTimeout(100);
    confere(`${nome}: erro do servidor aparece e o botão volta`, /Muitos pedidos/.test(await p2.textContent('#erro')) && !(await p2.isDisabled('#enviar')) && !(await p2.$('.pronto')));
    await c2.close();
  }

  for (const [nome, opc] of [['iPad', { viewport: { width: 1180, height: 820 }, deviceScaleFactor: 2 }], ['celular', devices['iPhone 13']]]) {
    console.log(`Painel: Pedidos de teste (${nome})`);
    const ctx = await b.newContext({ ...opc, acceptDownloads: true }); const p = await ctx.newPage(); p.on('pageerror', e => erros.push('admin ' + nome + ': ' + e.stack));
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
    await p.goto(url + 'admin.html'); await p.waitForSelector('.nums');
    confere(`${nome}: resumo mostra os pedidos esperando`, /2\s*pedidos de teste esperando/.test(await p.textContent('.nums')));
    confere(`${nome}: a aba mostra o número`, /Pedidos de teste\s*2/.test(await p.textContent('[data-k="beta"]')));
    await p.click('[data-k="beta"]');
    const main = await p.textContent('main');
    confere(`${nome}: lista com contato, banda, como conheceu e a mensagem`, /Zé Carlos/.test(main) && /WhatsApp \(11\) 91234-5678/.test(main) && /dono ou líder da banda/.test(main) && /conheceu pelo vídeo/.test(main) && /Tocamos samba/.test(main));
    confere(`${nome}: mostra quem já tem conta e quem pediu mais de uma vez`, /já tem conta no app/.test(main) && /pediu 2 vezes/.test(main));
    confere(`${nome}: o link da página para divulgar`, /salvetheapp-3cceb\.web\.app\/beta/.test(main));
    confere(`${nome}: aprovado mostra o código e a banda criada`, /K7QX2M9P/.test(main) && /já criou a banda Metais do Sul/.test(main));
    confere(`${nome}: sem rolagem para o lado`, await semRolagem(p));
    if (FOTOS) await p.screenshot({ path: path.join(FOTOS, `${nome}-4-painel-pedidos.png`), fullPage: true });
    await p.click(`[data-id="${'a'.repeat(32)}"] [data-decisao="aprovar"]`); await p.waitForTimeout(150);
    const ch = await p.evaluate(() => window.__testAdmin.chamadas.filter(c => c[1] && c[1].acao === 'beta'));
    confere(`${nome}: aprovar chama o servidor`, ch.length === 1 && ch[0][1].decisao === 'aprovar' && ch[0][1].id === 'a'.repeat(32));
    const zeRow = `[data-id="${'a'.repeat(32)}"]`;
    confere(`${nome}: depois de aprovar mostra o código novo e o número cai`, /QW3E4R5T/.test(await p.textContent(zeRow)) && /Pedidos de teste\s*1/.test(await p.textContent('[data-k="beta"]')));
    const wa = await p.getAttribute(`${zeRow} a:has-text("Mandar no WhatsApp")`, 'href');
    confere(`${nome}: WhatsApp com DDI 55 e a mensagem com o código`, /^https:\/\/wa\.me\/5511912345678\?text=/.test(wa) && decodeURIComponent(wa).includes('ponha o código QW3E4R5T') && decodeURIComponent(wa).includes('https://salvetheapp-3cceb.web.app'), wa);
    const mail = await p.getAttribute(`${zeRow} a:has-text("Mandar por e-mail")`, 'href');
    confere(`${nome}: e-mail pronto para a pessoa`, /^mailto:ze%40banda\.com\?subject=/.test(mail) && decodeURIComponent(mail).includes('QW3E4R5T'), mail);
    if (nome === 'iPad') {
      await p.click(`${zeRow} button:has-text("Copiar mensagem")`); await p.waitForTimeout(100);
      const txt = await p.evaluate(() => navigator.clipboard.readText()).catch(() => '');
      confere('copiar a mensagem: oi, passo a passo e o código', /^Oi, Zé! Seu acesso ao teste do salvetheapp foi aprovado\./.test(txt) && /3\. Escreva o nome da banda, ponha o código QW3E4R5T em "Código de acesso" e toque em "Criar banda"/.test(txt) && /"Link para músico" e "Link para editor"/.test(txt), txt);
    }
    if (FOTOS) await p.screenshot({ path: path.join(FOTOS, `${nome}-5-aprovado.png`), fullPage: true });
    if (nome === 'iPad') {
      await p.click('[data-k="relatorios"]');
      const [dl] = await Promise.all([p.waitForEvent('download'), p.click('[data-rel="beta"]')]);
      const csv = fs.readFileSync(await dl.path(), 'utf8');
      confere('planilha dos pedidos: texto com = não vira fórmula', /'=HYPERLINK/.test(csv) && /Zé Carlos/.test(csv), csv.slice(0, 300));
      await p.click('[data-k="beta"]');
    }
    await p.click(`[data-id="${'b'.repeat(32)}"] [data-decisao="recusar"]`); await p.waitForTimeout(150);
    confere(`${nome}: recusar tira da lista de esperando`, /Nenhum pedido esperando/.test(await p.textContent('main')) && !/\d/.test(await p.textContent('[data-k="beta"]')));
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
