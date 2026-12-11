// Teste do Regente no palco (rápido, sem Firebase): o aparelho do dono comanda o show de todos.
// Confere: os trechos da música (letras de ensaio da partitura do app + os que o dono marca) viram botões na barra Regendo;
// o pedal Bluetooth/teclado pula de trecho em trecho, vira a página (sem trechos) ou anda um compasso (sem o mapa), e no fim
// leva todos para a próxima música; "Próxima música"; "+ Trecho" grava em songs/{id}.trechos; o músico vê o nome do trecho;
// a barra cabe no celular; e o modo local (sem internet): um iPad da rede rege e o outro segue, pelo servidor.js de verdade.
//   node testes/regente_palco.js            (FOTOS=pasta para salvar prints)
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os'), { spawn } = require('child_process');

const APP = path.join(__dirname, '..', 'app');
const TIPOS = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/json', '.wasm': 'application/wasm' };
const PDF_BRANCO = (() => {
  const objs = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>', '<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]>>'];
  let s = '%PDF-1.4\n'; const offs = [];
  objs.forEach((o, i) => { offs.push(s.length); s += `${i + 1} 0 obj${o}endobj\n`; });
  const x = s.length; s += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offs.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('');
  return Buffer.from(s + `trailer<</Size ${objs.length + 1}/Root 1 0 R>>\nstartxref\n${x}\n%%EOF\n`);
})();
// a score of the app with rehearsal letters A (bar 5) and B (bar 9)
const compasso = (n, marca) => `<measure number="${n}">${n === 1 ? '<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>' : ''}` +
  (marca ? `<direction placement="above"><direction-type><rehearsal enclosure="square">${marca}</rehearsal></direction-type></direction>` : '') +
  '<note><rest/><duration>4</duration><type>whole</type></note></measure>';
const XML = `<?xml version="1.0" encoding="UTF-8"?><score-partwise version="3.1"><part-list><score-part id="P1"><part-name>Trompete</part-name></score-part></part-list>` +
  `<part id="P1">${Array.from({ length: 16 }, (_, i) => compasso(i + 1, { 5: 'A', 9: 'B' }[i + 1])).join('')}</part></score-partwise>`;

const srv = http.createServer((req, res) => {
  const u = req.url.split('?')[0];
  if (/\.pdf$/.test(u)) { res.writeHead(200, { 'Content-Type': 'application/pdf' }); return res.end(PDF_BRANCO); }
  if (u === '/trechos.musicxml') { res.writeHead(200, { 'Content-Type': 'application/xml' }); return res.end(XML); }
  const f = path.join(APP, decodeURIComponent(u).replace(/\/$/, '/index.html'));
  if (!f.startsWith(APP) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  let b = fs.readFileSync(f);
  if (f.endsWith('index.html')) b = String(b).replace('boot();\n})();', 'window.__t = { S, setSongs, panes, Regente };\nboot();\n})();');
  res.writeHead(200, { 'Content-Type': TIPOS[path.extname(f)] || 'application/octet-stream' }); res.end(b);
});

const falhas = []; let ok = 0;
const confere = (nome, cond, extra = '') => { if (cond) { ok++; console.log('  ok   ' + nome); } else { falhas.push(nome); console.log('  FALHOU ' + nome + (extra ? ' -> ' + extra : '')); } };
const FOTOS = process.env.FOTOS;
if (FOTOS) fs.mkdirSync(FOTOS, { recursive: true });
const foto = async (p, nome) => { if (FOTOS) await p.screenshot({ path: path.join(FOTOS, nome + '.png') }); };

// three songs of a show: one with sections, one with the Malak's bar boxes (3 pages), one with nothing
async function banda(p, papel) {
  await p.evaluate(papel => {
    const { S, setSongs } = window.__t;
    localStorage.clear(); localStorage.setItem('seguirRegente', 'true');
    window.__updates = []; window.__sets = [];
    const caixas = Array.from({ length: 20 }, (_, i) => { const n = i + 1, pg = n <= 8 ? 1 : n <= 16 ? 2 : 3, k = (n - 1) % 8; return [n, n, pg, 0.1, 0.1 + k * 0.1, 0.9, 0.18 + k * 0.1]; });
    // "capa": a cover without bars (page 1), bars on pages 2 and 4 (page 3 is a drawing)
    const layout = { pagina: { parts: { trumpet: { src: '/x.pdf', boxes: caixas } } },
      capa: { parts: { trumpet: { src: '/x.pdf', boxes: [[1, 1, 2, .1, .1, .9, .2], [2, 2, 2, .1, .3, .9, .4], [3, 3, 4, .1, .1, .9, .2], [4, 4, 4, .1, .3, .9, .4]] } } } };
    const col = nome => ({ onSnapshot: cb => { if (nome === 'regente') window.__reg = cb; setTimeout(() => cb({ docs: [], docChanges: () => [], metadata: {} }), 0); return () => {}; },
      where() { return this; },
      doc: id => ({ get: async () => { const d = nome === 'layout' ? layout[id] : null; return { data: () => d, exists: !!d }; },
        set: async v => { window.__sets.push([nome, id, v]); }, update: async v => { window.__updates.push([nome, id, v]); } }) });
    window.SALVE = Object.assign(window.SALVE || {}, { ctx: () => ({ band: 'b', show: 's', role: papel.role, estante: papel.estante, user: { uid: 'u', displayName: 'Dono' }, order: [] }) });
    S.canWrite = papel.role !== 'musico'; S.uid = 'u'; S.db = { collection: col };
    const parte = [{ key: 'trumpet', name: 'Trompete', src: '/x.pdf' }];
    setSongs([
      { id: 'trechos', title: 'Música com trechos', order: 1, parts: parte, partitura: { xml: '/trechos.musicxml' }, trechos: [{ c: 9, nome: 'Refrão' }, { c: 1, nome: 'Intro' }] },
      { id: 'pagina', title: 'Música com páginas', order: 2, parts: parte, player: { mixes: { tudo: '/x.m4a' }, measures: [[1, 0]] } },
      { id: 'simples', title: 'Música sem mapa', order: 3, parts: parte },
      { id: 'capa', title: 'Música com capa', order: 4, parts: parte, trechos: [{ c: 2, nome: 'B' }] },
    ]);
    document.querySelectorAll('.gate, .novidade').forEach(g => g.remove());
    document.querySelector('#home').hidden = true; document.body.classList.remove('at-home');
    window.__t.Regente.init();
    // the real "what's new" window of the app (and its dark backdrop) opens by itself a bit later: not what this test looks at
    const tira = () => document.querySelectorAll('.novidade').forEach(n => { if (n.previousElementSibling?.classList.contains('scrim')) n.previousElementSibling.remove(); n.remove(); });
    new MutationObserver(tira).observe(document.body, { childList: true }); tira();
  }, papel);
  await p.addStyleTag({ content: '.novidade, .gate { display: none !important; }' });
  await p.waitForTimeout(500);
}
const abrir = async (p, id) => { await p.evaluate(id => { const s = document.querySelector('#song'); s.value = id; s.dispatchEvent(new Event('change')); }, id); await p.waitForTimeout(400); };
const enviados = p => p.evaluate(() => window.__sets.filter(x => x[0] === 'regente').map(x => x[2]));
const ultimo = async p => (await enviados(p)).slice(-1)[0] || null;
const tecla = async (p, k) => { await p.keyboard.press(k); await p.waitForTimeout(150); };
const musica = p => p.evaluate(() => window.salveApp.currentSong().id);

(async () => {
  await new Promise(r => srv.listen(0, r));
  const url = `http://localhost:${srv.address().port}/`;
  const b = await chromium.launch();
  const erros = [];
  let ctx = await b.newContext({ viewport: { width: 1180, height: 820 }, colorScheme: 'dark' });
  let p = await ctx.newPage(); p.on('pageerror', e => erros.push(e.message));
  await p.goto(url); await p.waitForFunction(() => window.__t && window.Partitura, null, { timeout: 15000 });
  await banda(p, { role: 'dono' });

  console.log('Trechos na barra Regendo');
  await p.evaluate(() => window.__t.Regente.setReger(true));
  await abrir(p, 'trechos');
  await p.waitForFunction(() => document.querySelectorAll('.regpill.reg .trechos [data-c]').length === 3, null, { timeout: 5000 }).catch(() => {});
  const chips = await p.$$eval('.regpill.reg .trechos [data-c]', bs => bs.map(b => b.textContent + ':' + b.dataset.c).join());
  confere('trechos = os do dono + as letras de ensaio da partitura, em ordem (o do dono vale no mesmo compasso)', chips === 'Intro:1,A:5,Refrão:9', chips);
  await p.click('.regpill.reg .trechos [data-c="5"]'); await p.waitForTimeout(150);
  let u = await ultimo(p);
  confere('tocar no trecho A manda o compasso 5 para todos', u && u.song === 'trechos' && u.bar === 5, JSON.stringify(u));
  confere('o trecho onde o regente está fica aceso', await p.$eval('.regpill.reg .trechos [aria-current="true"]', b => b.textContent) === 'A');
  await foto(p, 'ipad-1-regendo-trechos');
  await tecla(p, 'ArrowRight');
  u = await ultimo(p);
  confere('pedal (→) vai para o próximo trecho: Refrão, compasso 9', u.bar === 9 && u.song === 'trechos', JSON.stringify(u));
  await tecla(p, 'ArrowLeft');
  confere('pedal (←) volta para o trecho anterior (A, 5)', (await ultimo(p)).bar === 5);
  await tecla(p, 'PageDown'); await tecla(p, 'PageDown');
  confere('depois do último trecho (sem mapa) o pedal segue compasso a compasso (10)', (await ultimo(p)).bar === 10, JSON.stringify(await ultimo(p)));
  await p.evaluate(() => window.__t.Regente.mandar(16)); await p.waitForTimeout(150);
  await tecla(p, 'PageDown'); await p.waitForTimeout(200);
  confere('no último compasso (16, da partitura) o pedal não derruba a música: pede para apertar de novo', await musica(p) === 'trechos' && /Aperte de novo/.test(await p.textContent('.toast')));
  await tecla(p, 'PageDown'); await p.waitForTimeout(300);
  u = await ultimo(p);
  confere('…e no segundo toque leva todos para a próxima música', await musica(p) === 'pagina' && u.song === 'pagina' && u.bar === null, JSON.stringify(u));

  console.log('Sem trechos: o pedal vira a página');
  const nAntes = (await enviados(p)).length;
  await tecla(p, 'ArrowLeft');
  confere('no começo da música, voltar não manda nada', (await enviados(p)).length === nAntes);
  confere('sem trechos a barra diz como marcar', /toque em \+ Trecho para marcar/.test(await p.textContent('.regpill.reg .trechos')));
  await tecla(p, 'ArrowRight');
  confere('pedal vai para o 1º compasso da página 2 (9)', (await ultimo(p)).bar === 9, JSON.stringify(await ultimo(p)));
  await tecla(p, ' ');
  confere('espaço: página 3 (17)', (await ultimo(p)).bar === 17);
  await p.evaluate(() => window.__t.Regente.mandar(12)); await p.waitForTimeout(150);
  await tecla(p, 'ArrowUp');
  confere('no meio da página, voltar vai para o alto dela (12 → 9)', (await ultimo(p)).bar === 9, JSON.stringify(await ultimo(p)));
  await tecla(p, 'ArrowUp');
  confere('…e de novo, para a página anterior (1)', (await ultimo(p)).bar === 1);
  await tecla(p, 'ArrowDown'); await tecla(p, 'ArrowDown'); await tecla(p, 'ArrowDown'); await p.waitForTimeout(200);
  confere('na última página o pedal pede um segundo toque', await musica(p) === 'pagina' && (await ultimo(p)).bar === 17 && /Aperte de novo/.test(await p.textContent('.toast')));
  await tecla(p, 'ArrowDown'); await p.waitForTimeout(300);
  confere('depois da última página o pedal leva todos para a próxima música', await musica(p) === 'simples' && (await ultimo(p)).song === 'simples');

  console.log('Sem o mapa de compassos: um compasso por vez');
  await tecla(p, 'ArrowRight'); await tecla(p, 'ArrowRight');
  confere('pedal anda um compasso (1, 2)', (await enviados(p)).slice(-2).map(x => x.bar).join() === '1,2');
  await tecla(p, 'ArrowLeft');
  confere('← volta um (1)', (await ultimo(p)).bar === 1);
  await abrir(p, 'capa');
  let n = (await enviados(p)).length;
  await p.click('.regpill.reg .prox'); await p.waitForTimeout(200);
  confere('"Próxima música" na última música não manda nada e avisa', (await enviados(p)).length === n && /última música/.test(await p.textContent('.toast')));

  console.log('Pedal só quando deve');
  n = (await enviados(p)).length;
  await p.selectOption('#song', 'trechos'); await p.waitForTimeout(400);
  confere('escolher a música na lista tira o foco dela (o pedal não troca a música da lista)', await p.evaluate(() => document.activeElement?.id !== 'song'));
  await tecla(p, 'ArrowRight');
  confere('…e o pedal já funciona depois de escolher', (await ultimo(p)).bar === 1 && await musica(p) === 'trechos', JSON.stringify(await ultimo(p)));
  await p.selectOption('#song', 'simples'); await p.waitForTimeout(400);

  await p.evaluate(() => { const i = document.createElement('input'); i.id = 'outro'; document.body.append(i); });
  await p.focus('#outro'); n = (await enviados(p)).length;
  await tecla(p, 'ArrowRight');
  confere('escrevendo em outro campo, as setas não mandam nada', (await enviados(p)).length === n);
  await p.evaluate(() => document.querySelector('#outro').remove());
  await p.focus('.regpill.reg .prox'); await tecla(p, 'PageDown');
  confere('com um botão da barra em foco, o PageDown do pedal ainda funciona (e não aperta o botão)', (await enviados(p)).length === n + 1 && await musica(p) === 'simples');
  await p.evaluate(() => document.querySelector('#regBtn').click()); await p.waitForSelector('#rgReger');
  confere('o painel do Regente explica o pedal', /Página › passam a página de todos/.test(await p.textContent('.modal')) && /Pedal de virar página/.test(await p.textContent('.modal')));
  n = (await enviados(p)).length; await tecla(p, 'ArrowRight');
  confere('com uma janela aberta o pedal não manda nada', (await enviados(p)).length === n);
  await p.click('#rgClose');
  await p.click('.regpill.reg .x'); n = (await enviados(p)).length; await tecla(p, 'ArrowRight');
  confere('sem reger, o pedal não manda nada', (await enviados(p)).length === n);

  console.log('Páginas sem caixas e anacruse');
  await p.evaluate(() => window.__t.Regente.setReger(true)); await abrir(p, 'capa'); await p.waitForTimeout(300);
  const onde = () => p.textContent('.regpill.reg .onde');
  confere('no começo de uma música com o mapa a barra diz "pág. 1 de 2"', await onde() === 'pág. 1 de 2', await onde());
  n = (await enviados(p)).length; await p.click('.regpill.reg .pg.ant'); await p.waitForTimeout(150);
  confere('‹ Página no começo da música não manda nada', (await enviados(p)).length === n);
  await p.click('.regpill.reg .pg.pgseg'); await p.waitForTimeout(150);
  confere('Página › (botão grande) vai para a 1ª página com compassos: "pág. 1 de 2" e aviso "Página 1 mandada"', (await ultimo(p)).bar === 1 && await onde() === 'pág. 1 de 2' && /Página 1 mandada para todos/.test(await p.textContent('.toast')), await onde());
  await p.click('.regpill.reg .pg.pgseg'); await p.waitForTimeout(150);
  confere('Página › de novo: pula a página sem compassos, compasso 3, "pág. 2 de 2"', (await ultimo(p)).bar === 3 && await onde() === 'pág. 2 de 2', await onde());
  await p.click('.regpill.reg .pg.pgseg'); await p.waitForTimeout(150);
  confere('Página › na última página da última música não troca nada e avisa', (await ultimo(p)).bar === 3 && /Fim da última música/.test(await p.textContent('.toast')));
  await p.click('.regpill.reg .pg.ant'); await p.click('.regpill.reg .pg.ant'); await p.waitForTimeout(150);
  confere('‹ Página volta (1) e a barra diz "pág. 1 de 2"', (await ultimo(p)).bar === 1 && await onde() === 'pág. 1 de 2', await onde());
  n = (await enviados(p)).length; await p.focus('.regpill.reg .pg.pgseg'); await tecla(p, ' '); await p.waitForTimeout(150);
  confere('espaço do pedal com Página › em foco manda uma vez só', (await enviados(p)).length === n + 1 && (await ultimo(p)).bar === 3);
  await abrir(p, 'simples');
  confere('sem o mapa e sem compasso mandado a barra diz "início"; depois "compasso N"', await onde() === 'início' && (await p.click('.regpill.reg .pg.pgseg'), await p.waitForTimeout(150), await onde()) === 'compasso 1', await onde());
  await abrir(p, 'capa');
  await tecla(p, 'ArrowRight');
  confere('música com capa: o 1º toque vai para a 1ª página com compassos (compasso 1)', (await ultimo(p)).bar === 1, JSON.stringify(await ultimo(p)));
  await tecla(p, 'ArrowRight');
  confere('com o mapa, Página › vira a página mesmo com trechos, e pula a página sem compassos: da página 2 vai para a 4 (compasso 3)', (await ultimo(p)).bar === 3 && await musica(p) === 'capa', JSON.stringify(await ultimo(p)));
  await tecla(p, 'ArrowLeft');
  n = (await enviados(p)).length; await tecla(p, 'ArrowLeft');
  confere('no começo da primeira página com compassos, voltar não manda nada', (await enviados(p)).length === n && (await ultimo(p)).bar === 1);
  await abrir(p, 'pagina'); await p.waitForTimeout(300);
  await p.evaluate(() => window.__t.Regente.mandar(0)); await p.waitForTimeout(300);
  confere('compasso 0 (anacruse) marca o primeiro compasso da parte', await p.evaluate(() => !!document.querySelector('.follow')) && (await ultimo(p)).bar === 0);
  await p.click('.regpill.reg .x');

  console.log('O dono marca os trechos');
  await p.evaluate(() => window.__t.Regente.setReger(true)); await abrir(p, 'trechos');
  await p.click('.regpill.reg .tred'); await p.waitForSelector('.trmodal');
  confere('a janela mostra os trechos já marcados', /Intro/.test(await p.textContent('.trmodal .trlista')) && /Refrão/.test(await p.textContent('.trmodal .trlista')));
  await p.click('.trmodal .trsug .chip:has-text("Ponte")');
  await p.fill('.trmodal .trnovo input[type=number]', '13'); await p.click('#trAdd'); await p.waitForTimeout(200);
  let up = await p.evaluate(() => window.__updates.filter(x => x[0] === 'songs').slice(-1)[0]);
  confere('Marcar grava songs/{id}.trechos em ordem', up && up[1] === 'trechos' && JSON.stringify(up[2].trechos) === JSON.stringify([{ c: 1, nome: 'Intro' }, { c: 9, nome: 'Refrão' }, { c: 13, nome: 'Ponte' }]), JSON.stringify(up));
  await foto(p, 'ipad-2-marcar-trechos');
  await p.click('.trmodal [aria-label="Tirar Intro"]'); await p.waitForTimeout(200);
  up = await p.evaluate(() => window.__updates.filter(x => x[0] === 'songs').slice(-1)[0]);
  confere('Tirar apaga o trecho', JSON.stringify(up[2].trechos) === JSON.stringify([{ c: 9, nome: 'Refrão' }, { c: 13, nome: 'Ponte' }]), JSON.stringify(up && up[2]));
  await p.fill('.trmodal .trnovo input[type=text]', 'X'); await p.fill('.trmodal .trnovo input[type=number]', ''); await p.click('#trAdd'); await p.waitForTimeout(150);
  confere('sem o compasso não grava e avisa', (await p.evaluate(() => window.__updates.filter(x => 'trechos' in x[2]).length)) === 2 && /compasso/.test(await p.textContent('.toast')));
  await p.click('#trFim');
  const chips2 = await p.$$eval('.regpill.reg .trechos [data-c]', bs => bs.map(b => b.textContent).join());
  confere('a barra já mostra os trechos novos', chips2 === 'A,Refrão,Ponte', chips2);
  await p.click('.regpill.reg .x');
  await ctx.close();

  console.log('Quem toca da Grade e o músico');
  ctx = await b.newContext({ viewport: { width: 1180, height: 820 }, colorScheme: 'light' });
  p = await ctx.newPage(); p.on('pageerror', e => erros.push(e.message));
  await p.goto(url); await p.waitForFunction(() => window.__t && window.Partitura, null, { timeout: 15000 });
  await banda(p, { role: 'musico', estante: 'grade' });
  await p.evaluate(() => window.__t.Regente.setReger(true)); await abrir(p, 'trechos'); await p.waitForTimeout(300);
  confere('regente da Grade (não editor) rege, mas não vê "+ Trecho"', await p.isVisible('.regpill.reg') && !(await p.$('.regpill.reg .tred')));
  await p.evaluate(() => window.__t.Regente.setReger(false));
  await abrir(p, 'simples');
  await p.evaluate(() => window.__reg({ docs: [{ id: 'agora', data: () => ({ song: 'trechos', bar: 9, by: 'r', nome: 'Regente', t: Date.now() }) }], docChanges: () => [], metadata: {} }));
  await p.waitForTimeout(800);
  const aviso = await p.textContent('.regpill.ouvir').catch(() => '');
  confere('quem segue vai para a música e vê o nome do trecho: "Regente: Refrão · compasso 9"', await musica(p) === 'trechos' && /Refrão · compasso 9/.test(aviso), aviso);
  await foto(p, 'ipad-3-musico-segue');
  await ctx.close();

  console.log('Celular');
  for (const w of [390, 360, 320]) {
    ctx = await b.newContext({ viewport: { width: w, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, colorScheme: 'dark' });
    p = await ctx.newPage(); p.on('pageerror', e => erros.push(e.message));
    await p.goto(url); await p.waitForFunction(() => window.__t && window.Partitura, null, { timeout: 15000 });
    await banda(p, { role: 'dono' });
    await p.evaluate(() => window.__t.Regente.setReger(true)); await abrir(p, 'trechos');
    await p.waitForFunction(() => document.querySelectorAll('.regpill.reg .trechos [data-c]').length === 3, null, { timeout: 5000 }).catch(() => {});
    const cabe = await p.evaluate(() => {
      const e = document.querySelector('.regpill.reg'), r = e.getBoundingClientRect();
      const bts = [...e.querySelectorAll('button')].filter(x => x.offsetParent);
      const fora = bts.filter(x => x.closest('.trechos') ? false : x.getBoundingClientRect().right > r.right + 1);
      return { ok: r.left >= 0 && r.right <= innerWidth && e.scrollWidth <= e.clientWidth && !fora.length && bts.every(x => { const q = x.getBoundingClientRect(); return q.width >= 44 && q.height >= 44; }), w: r.width };
    });
    confere(`celular de ${w} px: a barra Regendo com trechos e "Música ›" cabe e os botões têm 44 px`, cabe.ok, JSON.stringify(cabe));
    await foto(p, `celular-${w}-regendo`);
    await ctx.close();
  }

  console.log('Modo local (sem internet): um iPad rege, o outro segue');
  const lan = Object.values(os.networkInterfaces()).flat().find(i => i && i.family === 'IPv4' && !i.internal)?.address;
  if (!lan) confere('há um endereço de rede para simular os iPads', false);
  else {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'modo-local-'));
    fs.cpSync(APP, path.join(dir, 'site'), { recursive: true });
    const idx = path.join(dir, 'site', 'index.html');
    fs.writeFileSync(idx, fs.readFileSync(idx, 'utf8').replace('<script src="fb.js"></script>', '<script src="local.js"></script>'));
    fs.copyFileSync(path.join(__dirname, '..', 'modo-local', 'local.js'), path.join(dir, 'site', 'local.js'));
    fs.copyFileSync(path.join(__dirname, '..', 'modo-local', 'servidor.js'), path.join(dir, 'servidor.js'));
    fs.writeFileSync(path.join(dir, 'site', 'x.pdf'), PDF_BRANCO);
    const parte = [{ key: 'trumpet', name: 'Trompete', src: 'x.pdf' }];
    fs.writeFileSync(path.join(dir, 'dados.json'), JSON.stringify({ songs: { um: { title: 'Primeira', order: 1, parts: parte }, dois: { title: 'Segunda', order: 2, parts: parte } }, layout: {}, logic: {}, ann: {}, regente: { agora: { song: 'dois', bar: 99, by: 'x', t: Date.now() } } }));
    const porta = 20000 + Math.floor(Math.random() * 20000);
    const proc = spawn(process.execPath, [path.join(dir, 'servidor.js')], { env: { ...process.env, PORT: String(porta) }, stdio: 'ignore' });
    await new Promise(r => setTimeout(r, 1200));
    const post = (host, corpo) => new Promise(ok => { const rq = http.request({ host, port: porta, path: '/api/doc', method: 'POST', headers: { 'Content-Type': 'application/json' } }, r => { r.resume(); ok(r.statusCode); }); rq.on('error', () => ok(0)); rq.end(JSON.stringify(corpo)); });
    confere('da rede, mexer nas músicas continua proibido', await post(lan, { col: 'songs', id: 'um', data: { title: 'x' } }) === 403);
    confere('da rede, um comando do regente com campos errados é recusado', await post(lan, { col: 'regente', id: 'agora', data: { song: 'um', bar: 'x', t: 1 } }) === 400 &&
      await post(lan, { col: 'regente', id: 'outro', data: { song: 'um', bar: 1, t: 1 } }) === 400);
    const pag = async () => { const c = await b.newContext({ viewport: { width: 1180, height: 820 } }); const q = await c.newPage(); q.on('pageerror', e => erros.push('local: ' + e.message));
      await q.goto(`http://${lan}:${porta}/`); await q.waitForFunction(() => window.salveApp && window.salveApp.currentSong(), null, { timeout: 15000 });
      await q.addStyleTag({ content: '.novidade, .gate { display: none !important; }' }); await q.evaluate(() => {
        const tira = () => document.querySelectorAll('.novidade').forEach(n => { if (n.previousElementSibling?.classList.contains('scrim')) n.previousElementSibling.remove(); n.remove(); });
        new MutationObserver(tira).observe(document.body, { childList: true }); tira();
        document.querySelector('#home').hidden = true; document.body.classList.remove('at-home');
      }); return q; };
    const ipadA = await pag(), ipadB = await pag();
    confere('o comando antigo guardado no dados.json não volta ao abrir', await ipadB.evaluate(() => window.salveApp.currentSong().id) === 'um' && !(await ipadB.$('.regpill.ouvir')));
    await ipadA.evaluate(() => document.querySelector('#regBtn').click()); await ipadA.waitForSelector('.modal');
    confere('no modo local um iPad da rede pode reger', !!(await ipadA.$('#rgReger')) && /Sem internet/.test(await ipadA.textContent('.modal')));
    await ipadA.click('#rgReger'); await ipadA.waitForSelector('.regpill.reg');
    await ipadA.evaluate(() => { const s = document.querySelector('#song'); s.value = 'dois'; s.dispatchEvent(new Event('change')); }); await ipadA.waitForTimeout(400);
    await ipadA.click('.regpill.reg .pg.pgseg');
    await ipadB.waitForSelector('.regpill.ouvir', { timeout: 5000 }).catch(() => {});
    const av = await ipadB.textContent('.regpill.ouvir').catch(() => '');
    confere('o outro iPad vai para a mesma música e compasso, sem internet', await ipadB.evaluate(() => window.salveApp.currentSong().id) === 'dois' && /compasso 1\b/.test(av), av);
    confere('o regente vê "mandado para todos"', /mandado para todos/.test(await ipadA.textContent('.toast')));
    await foto(ipadB, 'local-ipad-segue');
    await ipadA.waitForTimeout(2500);
    confere('o comando do regente não fica guardado no dados.json', JSON.parse(fs.readFileSync(path.join(dir, 'dados.json'), 'utf8')).regente?.agora?.bar === 99);
    proc.kill(); fs.rmSync(dir, { recursive: true, force: true });
  }

  console.log('"Atualizar" também traz o programa do modo local novo');
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'modo-local-'));
    const atual = fs.readFileSync(path.join(__dirname, '..', 'modo-local', 'servidor.js'), 'utf8');
    fs.writeFileSync(path.join(dir, 'servidor.js'), atual);
    fs.writeFileSync(path.join(dir, 'dados.json'), JSON.stringify({ show: { name: 'Teste' }, songs: {} }));
    let servido = atual + '\n// versão nova\n';
    const origem = http.createServer((req, res) => {
      const u = req.url.split('?')[0];
      if (u === '/local/manifest.json') { res.writeHead(200); return res.end(JSON.stringify({ version: 't', files: [] })); }
      if (u === '/local/servidor.js') { res.writeHead(200); return res.end(servido); }
      res.writeHead(404); res.end();
    });
    await new Promise(r => origem.listen(0, '127.0.0.1', r));
    const roda = () => new Promise(r => { const pr = spawn(process.execPath, [path.join(dir, 'servidor.js'), 'atualizar'], { env: { ...process.env, ORIGIN: `http://127.0.0.1:${origem.address().port}` }, stdio: 'ignore' }); pr.on('exit', r); });
    servido = '<html>página de erro</html>'; await roda();
    confere('uma resposta que não é o programa não estraga o que já está lá', fs.readFileSync(path.join(dir, 'servidor.js'), 'utf8') === atual);
    servido = atual + '\n// versão nova\n'; await roda();
    confere('com o programa novo no site, o "Atualizar" troca o servidor.js', fs.readFileSync(path.join(dir, 'servidor.js'), 'utf8') === servido);
    origem.close(); fs.rmSync(dir, { recursive: true, force: true });
  }

  await b.close(); srv.close();
  confere('nenhum erro de JavaScript', erros.length === 0, erros.join(' | '));
  console.log(`\n${ok} ok, ${falhas.length} falhas`);
  process.exit(falhas.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
