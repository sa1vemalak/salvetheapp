// Teste de ponta a ponta da interface nova com o app de VERDADE (fb.js) ligado aos emuladores do Firebase, sem tocar no projeto real:
// conta nova, banda, 3 músicas com PDF, e passa por todas as telas (abas, barra da música, ⋯, sino, convidar, shows, Você),
// salvando um print de cada tela em OUT (padrão /tmp/e2e) para olhar com calma. DEV=iphone ou DEV=ipad.
// Preparar (uma vez, em /tmp/emu):
//   npm i --no-save firebase-tools@13; copie firebase/*.rules; firebase.json com firestore 8089, auth 9099, storage 9199
//   npx firebase emulators:start --only firestore,auth,storage --project demo-salve
//   cadastro aberto: PATCH .../documents/config/app {cadastroAberto: true} com "Authorization: Bearer owner"
//   fb.js do emulador: app-src/shim.js com projectId 'demo-salve' + connect*Emulator, esbuild --bundle --format=iife -> /tmp/emu/fb.js
//   PDF de exemplo em /tmp/pagina.pdf (qualquer PDF de 1 página)
const { chromium, devices } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
const APP = '/home/claude/salvetheapp/app', OUT = process.env.OUT || '/tmp/e2e'; fs.mkdirSync(OUT, { recursive: true });
const T = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.pdf': 'application/pdf', '.mjs': 'text/javascript', '.css': 'text/css', '.webmanifest': 'application/json', '.wasm': 'application/wasm' };
const srv = http.createServer((q, r) => { let u = decodeURIComponent(q.url.split('?')[0]); const f = u === '/fb.js' ? '/tmp/emu/fb.js' : path.join(APP, u.replace(/\/$/, '/index.html')); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'Content-Type': T[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f)); });
const DEV = process.env.DEV || 'iphone';
(async () => {
  await new Promise(r => srv.listen(8795, r)); const url = `http://localhost:8795/`;
  const b = await chromium.launch();
  const opt = DEV === 'iphone' ? devices['iPhone 13'] : { viewport: { width: 1180, height: 820 }, hasTouch: true };
  const ctx = await b.newContext({ ...opt, deviceScaleFactor: 1 }); const p = await ctx.newPage(); const errs = [];
  p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error' && !/apis.google|Failed to load resource|net::ERR/.test(m.text())) errs.push('console: ' + m.text().slice(0, 200)); });
  p.on('dialog', d => { errs.push('dialog: ' + d.message()); d.accept(); });
  let n = 0; const s = async nome => { await p.waitForTimeout(700); await p.screenshot({ path: `${OUT}/${DEV}-${String(++n).padStart(2, '0')}-${nome}.png` }); };
  const step = async (nome, f) => { try { await f(); console.log('ok  ', nome); } catch (e) { console.log('FAIL', nome, e.message.split('\n')[0]); await s('FALHA-' + nome.replace(/\W+/g, '_')); } };
  const mail = `zz-${DEV}-${Date.now()}@example.com`;
  await step('login', async () => { await p.goto(url); await p.waitForSelector('.gate-tabs', { timeout: 20000 }); await s('login'); });
  await step('criar conta', async () => { await p.click('text=Criar conta'); await p.fill('input[autocomplete=name]', 'Lucas Malak'); await p.fill('input[type=email]', mail); await p.fill('input[type=password]', 'teste12345'); await p.click('.gate-btn.primary'); await p.waitForSelector('input[aria-label="Nome da banda"]', { timeout: 20000 }); await s('bem-vindo'); });
  await step('criar banda', async () => { await p.fill('input[aria-label="Nome da banda"]', 'Poesia Acústica'); await p.click('text=Criar banda'); await p.waitForSelector('.gate', { state: 'detached', timeout: 20000 }); await s('inicio-vazio'); });
  for (const t of ['Céu Azul', 'Teu Popô', 'Era uma Vez']) await step('enviar ' + t, async () => {
    const add = await p.$('.setfirst .btn:visible') || await p.$('#homeAdd:visible');
    if (!add) throw new Error('sem botão de adicionar');
    await add.click(); await p.waitForSelector('#newFiles');
    if (t === 'Céu Azul') await s('adicionar');
    await p.setInputFiles('#newFiles', [{ name: 'trompete.pdf', mimeType: 'application/pdf', buffer: fs.readFileSync('/tmp/pagina.pdf') }, { name: 'trombone.pdf', mimeType: 'application/pdf', buffer: fs.readFileSync('/tmp/pagina.pdf') }]);
    await p.fill('#newTitle', t);
    const ins = await p.$$('#fileList input'); if (ins[0]) await ins[0].fill('Trompete'); if (ins[1]) await ins[1].fill('Trombone');
    await p.click('#doAdd'); await p.waitForSelector('#doAdd', { state: 'detached', timeout: 60000 });
    await p.waitForSelector(`.songrow:has-text("${t}")`, { timeout: 15000 });
  });
  await step('inicio com músicas', async () => { await s('inicio-cheio'); });
  await step('abrir música', async () => { await p.click('.songrow:has-text("Céu Azul")'); await p.waitForSelector('canvas', { timeout: 30000 }); await s('musica'); });
  await step('próxima', async () => { await p.click('#nextBtn'); await s('proxima'); });
  await step('parte', async () => { await p.click('#parteBtn'); await s('parte'); await p.keyboard.press('Escape'); });
  await step('⋯ ferramentas', async () => { await p.click('#dockMais'); await s('ferramentas'); await p.keyboard.press('Escape'); });
  await step('ouvir', async () => { await p.click('#dockOuvir'); await s('ouvir'); await p.click('#dockOuvir'); });
  await step('anotar', async () => { await p.click('#dockAnotar'); await s('anotar'); await p.click('#dockAnotar'); });
  await step('caixa da música', async () => { await p.click('#song').catch(() => {}); await s('select'); await p.keyboard.press('Escape'); });
  await step('voltar', async () => { await p.click('#voltarBtn'); await s('aba-show'); });
  await step('⋯ da música na setlist', async () => { await p.click('#setlist li:nth-child(2) .songdots'); await s('mais-musica'); await p.keyboard.press('Escape'); });
  await step('sino', async () => { await p.click('#sinoBtn'); await s('sino'); await p.keyboard.press('Escape'); });
  await step('trocar show', async () => { await p.click('#trocarShowBtn'); await s('trocar-show'); await p.keyboard.press('Escape'); });
  await step('aba banda', async () => { await p.click('#tabbar [data-aba=banda]'); await p.waitForTimeout(1500); await s('aba-banda'); });
  await step('convidar', async () => { await p.click('#bConvidar'); await s('convidar'); await p.click('#bInvCopiar'); await s('convite-pronto'); await p.keyboard.press('Escape'); });
  await step('⋯ show', async () => { await p.click('#bShows .songdots'); await s('mais-show'); await p.click('.folha .mi:has-text("Músicas e ordem")'); await s('musicas-e-ordem'); await p.keyboard.press('Escape'); });
  await step('novo show', async () => { await p.click('#bNewShow'); await s('novo-show'); await p.keyboard.press('Escape'); });
  await step('⋯ banda', async () => { await p.click('#bMenu'); await s('mais-banda'); await p.keyboard.press('Escape'); });
  await step('trocar banda', async () => { await p.click('#bTrocar'); await s('trocar-banda'); await p.keyboard.press('Escape'); });
  await step('aba você', async () => { await p.click('#tabbar [data-aba=voce]'); await s('aba-voce'); });
  await step('volta show e abre', async () => { await p.click('#tabbar [data-aba=show]'); await p.click('.songrow:has-text("Era uma Vez")'); await s('musica-3'); });
  await step('recarregar', async () => { await p.reload(); await p.waitForTimeout(5000); await s('recarregado'); });
  console.log('ERROS', JSON.stringify(errs, null, 1));
  await b.close(); srv.close();
})();
