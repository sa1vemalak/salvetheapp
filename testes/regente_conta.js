// Teste da contagem do Regente (rápido, sem Firebase): a página de todos vira sozinha, pelo compasso.
// Um aparelho rege lendo a parte da Base (8 compassos por página) e outro segue lendo o Sax (5 compassos por página):
// o regente dá o início, cada aparelho conta os compassos no andamento da música e vira a PRÓPRIA página.
// Confere: a linha do tempo da partitura (andamento, anacruse, repetição com casa 1 e 2), ▶ Começar e o pedal no começo,
// a correção do regente (pedal = começo da página mais perto) que ensina o andamento da banda, a "batida do regente"
// (pedal, ● Tempo e MIDI: o app segue o andamento e espera numa fermata), relógios diferentes, música sem andamento,
// ■ Parar, os modos no painel, a barra no celular e o modo local (servidor.js de verdade guarda a contagem).
//   node testes/regente_conta.js            (FOTOS=pasta para salvar prints)
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os'), { spawn } = require('child_process');

const APP = path.join(__dirname, '..', 'app');
const TIPOS = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/json', '.wasm': 'application/wasm' };
// a blank PDF with n pages
const pdf = n => {
  const objs = ['<</Type/Catalog/Pages 2 0 R>>', `<</Type/Pages/Kids[${Array.from({ length: n }, (_, i) => `${i + 3} 0 R`).join(' ')}]/Count ${n}>>`,
    ...Array.from({ length: n }, () => '<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]>>')];
  let s = '%PDF-1.4\n'; const offs = [];
  objs.forEach((o, i) => { offs.push(s.length); s += `${i + 1} 0 obj${o}endobj\n`; });
  const x = s.length; s += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offs.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('');
  return Buffer.from(s + `trailer<</Size ${objs.length + 1}/Root 1 0 R>>\nstartxref\n${x}\n%%EOF\n`);
};
const PDF5 = pdf(5);
// the app's score: pickup (1 quarter), |: 2 3 [1. 4 :|] [2. 5] 6, ♩ = 120 and ♩ = 60 from bar 6
const nota = q => `<note><rest/><duration>${q}</duration></note>`;
const XML_REP = `<?xml version="1.0" encoding="UTF-8"?><score-partwise version="3.1"><part-list><score-part id="P1"><part-name>Sax</part-name></score-part></part-list><part id="P1">
<measure number="0" implicit="yes"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes><direction><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>120</per-minute></metronome></direction-type><sound tempo="120"/></direction>${nota(1)}</measure>
<measure number="1">${nota(4)}</measure>
<measure number="2"><barline location="left"><bar-style>heavy-light</bar-style><repeat direction="forward"/></barline>${nota(4)}</measure>
<measure number="3">${nota(4)}</measure>
<measure number="4"><barline location="left"><ending number="1" type="start"/></barline>${nota(4)}<barline location="right"><bar-style>light-heavy</bar-style><ending number="1" type="stop"/><repeat direction="backward"/></barline></measure>
<measure number="5"><barline location="left"><ending number="2" type="start"/></barline>${nota(4)}<barline location="right"><ending number="2" type="discontinue"/></barline></measure>
<measure number="6"><direction><direction-type><metronome><beat-unit>half</beat-unit><per-minute>30</per-minute></metronome></direction-type></direction>${nota(4)}</measure>
</part></score-partwise>`;
// 12 bars of 4/4 at ♩ = 240 (one bar per second), no audio: the count comes from the score
const XML_SO = `<?xml version="1.0" encoding="UTF-8"?><score-partwise version="3.1"><part-list><score-part id="P1"><part-name>Sax</part-name></score-part></part-list><part id="P1">` +
  Array.from({ length: 12 }, (_, i) => `<measure number="${i + 1}">${i === 0 ? '<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes><direction><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>240</per-minute></metronome></direction-type><sound tempo="240"/></direction>' : ''}${nota(4)}</measure>`).join('') + '</part></score-partwise>';
const XML_SEM = XML_SO.replace(/<direction>.*?<\/direction>/, '');

const srv = http.createServer((req, res) => {
  const u = req.url.split('?')[0];
  if (/\.pdf$/.test(u)) { res.writeHead(200, { 'Content-Type': 'application/pdf' }); return res.end(PDF5); }
  const xml = { '/rep.musicxml': XML_REP, '/so.musicxml': XML_SO, '/sem.musicxml': XML_SEM }[u];
  if (xml) { res.writeHead(200, { 'Content-Type': 'application/xml' }); return res.end(xml); }
  const f = path.join(APP, decodeURIComponent(u).replace(/\/$/, '/index.html'));
  if (!f.startsWith(APP) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  let b = fs.readFileSync(f);
  if (f.endsWith('index.html')) b = String(b).replace('boot();\n})();', 'window.__t = { S, setSongs, panes, Regente, Player, linhaDaPartitura };\nboot();\n})();');
  res.writeHead(200, { 'Content-Type': TIPOS[path.extname(f)] || 'application/octet-stream' }); res.end(b);
});

const falhas = []; let ok = 0;
const confere = (nome, cond, extra = '') => { if (cond) { ok++; console.log('  ok   ' + nome); } else { falhas.push(nome); console.log('  FALHOU ' + nome + (extra ? ' -> ' + extra : '')); } };
const FOTOS = process.env.FOTOS;
if (FOTOS) fs.mkdirSync(FOTOS, { recursive: true });
const foto = async (p, nome) => { if (FOTOS) await p.screenshot({ path: path.join(FOTOS, nome + '.png') }); };
const espera = ms => new Promise(r => setTimeout(r, ms));

// the show: "Ao vivo" has the study audio (24 bars, half a second each); the Base has 8 bars a page, the Sax 5
const SEG = 0.5;
async function banda(p, papel, primeira) {
  await p.evaluate(({ papel, primeira, SEG }) => {
    const { S, setSongs } = window.__t;
    localStorage.clear(); localStorage.setItem('seguirRegente', 'true');
    window.__sets = [];
    const caixas = porPagina => Array.from({ length: 24 }, (_, i) => { const n = i + 1, pg = Math.floor(i / porPagina) + 1, k = i % porPagina; return [n, n, pg, 0.1, 0.1 + k * 0.15, 0.9, 0.22 + k * 0.15]; });
    const mapa = { parts: { base: { src: '/base.pdf', boxes: caixas(8) }, sax: { src: '/sax.pdf', boxes: caixas(5) } } };
    const layout = { aovivo: mapa, sopdf: mapa };
    const col = nome => ({ onSnapshot: cb => { if (nome === 'regente') window.__reg = cb; setTimeout(() => cb({ docs: [], docChanges: () => [], metadata: {} }), 0); return () => {}; },
      where() { return this; },
      doc: id => ({ get: async () => { const d = nome === 'layout' ? layout[id] : null; return { data: () => d, exists: !!d }; },
        set: async v => { window.__sets.push([nome, id, JSON.parse(JSON.stringify(v))]); }, update: async () => {} }) });
    window.SALVE = Object.assign(window.SALVE || {}, { ctx: () => ({ band: 'b', show: 's', role: papel.role, estante: papel.estante, user: { uid: papel.uid, displayName: papel.uid }, order: [] }) });
    S.canWrite = papel.role !== 'musico'; S.uid = papel.uid; S.db = { collection: col };
    const partes = [{ key: 'base', name: 'Base', src: '/base.pdf' }, { key: 'sax', name: 'Sax Tenor', src: '/sax.pdf' }];
    if (primeira === 'sax') partes.reverse();
    const medidas = Array.from({ length: 24 }, (_, i) => [i + 1, i * SEG]);
    setSongs([
      { id: 'aovivo', title: 'Ao vivo', order: 1, parts: partes, player: { mixes: { tudo: '/x.m4a' }, measures: medidas, beats: medidas.map(() => 4), duration: 24 * SEG } },
      { id: 'partitura', title: 'Só partitura', order: 2, parts: partes.map(x => ({ ...x, src: '/p-' + x.key + '.pdf' })), partitura: { xml: '/so.musicxml' } },
      { id: 'cinco', title: 'Em 5/8', order: 4, parts: partes.map(x => ({ ...x, src: '/c-' + x.key + '.pdf' })), player: { mixes: { tudo: '/x.m4a' }, measures: medidas.slice(0, 12), beats: medidas.slice(0, 12).map(() => 2.5), duration: 12 * SEG } },
      { id: 'semandamento', title: 'Sem andamento', order: 3, parts: partes.map(x => ({ ...x, src: '/s-' + x.key + '.pdf' })), partitura: { xml: '/sem.musicxml' } },
      { id: 'sopdf', title: 'Só o PDF', order: 5, parts: partes },
      { id: 'nada', title: 'Sem mapa', order: 6, parts: partes.map(x => ({ ...x, src: '/n-' + x.key + '.pdf' })) },
    ]);
    document.querySelectorAll('.gate, .novidade').forEach(g => g.remove());
    document.querySelector('#home').hidden = true; document.body.classList.remove('at-home');
    window.__t.Regente.init();
    const tira = () => document.querySelectorAll('.novidade').forEach(n => { if (n.previousElementSibling?.classList.contains('scrim')) n.previousElementSibling.remove(); n.remove(); });
    new MutationObserver(tira).observe(document.body, { childList: true }); tira();
  }, { papel, primeira, SEG });
  await p.addStyleTag({ content: '.novidade, .gate { display: none !important; }' });
  await p.waitForFunction(() => window.__t.panes[0].views.length === 5, null, { timeout: 10000 }).catch(() => {});
  await p.waitForTimeout(400);
}
const abrir = async (p, id) => { await p.evaluate(id => { const s = document.querySelector('#song'); s.value = id; s.dispatchEvent(new Event('change')); }, id); await p.waitForTimeout(500); };
const enviados = p => p.evaluate(() => window.__sets.filter(x => x[0] === 'regente').map(x => x[2]));
const ultimo = async p => (await enviados(p)).slice(-1)[0] || null;
// where this device is: the bar it shows and the page of its own part where the marker is
const onde = p => p.evaluate(() => {
  const f = document.querySelector('.follow'), pane = window.__t.panes[0];
  const pg = f ? pane.views.findIndex(v => v.root === f.parentNode) + 1 : 0;
  const sc = pane.scroller, vr = f ? f.getBoundingClientRect() : null, sr = sc.getBoundingClientRect();
  return { bar: +document.querySelector('#pBar').textContent || null, pg, visivel: !!vr && vr.top >= sr.top - 1 && vr.bottom <= sr.bottom + 1, part: pane.part };
});

(async () => {
  await new Promise(r => srv.listen(0, r));
  const url = `http://localhost:${srv.address().port}/`;
  const b = await chromium.launch();
  const erros = [];
  const novo = async (vp = { width: 1180, height: 820 }, extra = {}) => {
    const ctx = await b.newContext({ viewport: vp, colorScheme: 'dark', ...extra }); const p = await ctx.newPage();
    p.on('pageerror', e => erros.push(e.message));
    await p.goto(url); await p.waitForFunction(() => window.__t && window.Partitura, null, { timeout: 15000 });
    return p;
  };

  console.log('A linha do tempo da partitura');
  let p = await novo();
  const lin = await p.evaluate(async () => ({
    rep: window.__t.linhaDaPartitura(await (await fetch('/rep.musicxml')).text()),
    sem: window.__t.linhaDaPartitura(await (await fetch('/sem.musicxml')).text()),
    depois: window.__t.linhaDaPartitura((await (await fetch('/rep.musicxml')).text()).replace('<measure number="6">', '<measure number="6"><barline location="right"><repeat direction="backward"/></barline>')),
  }));
  confere('repetição |: 2 3 [1. 4 :|] [2. 5] 6 vira 0 1 2 3 4 2 3 5 6 (anacruse e casas)', lin.rep && lin.rep.m.map(x => x[0]).join() === '0,1,2,3,4,2,3,5,6', JSON.stringify(lin.rep?.m));
  confere('os segundos seguem o andamento (♩ = 120: anacruse 0,5 s, compasso 2 s)', lin.rep && lin.rep.m.map(x => x[1]).join() === '0,0.5,2.5,4.5,6.5,8.5,10.5,12.5,14.5', JSON.stringify(lin.rep?.m));
  confere('mudança de andamento (𝅗𝅥 = 30 é ♩ = 60): o último compasso dura 4 s', lin.rep && lin.rep.dur === 18.5 && lin.rep.beats.join() === '1,4,4,4,4,4,4,4,4', JSON.stringify(lin.rep && [lin.rep.dur, lin.rep.beats]));
  confere('partitura sem andamento: sem linha do tempo (não inventa)', lin.sem === null);
  confere('depois da casa 2, um :| sem |: repete só o que vem depois das casas (… 5 6 6)', lin.depois && lin.depois.m.map(x => x[0]).join() === '0,1,2,3,4,2,3,5,6,6', JSON.stringify(lin.depois?.m.map(x => x[0])));
  await p.context().close();

  console.log('A página de cada um vira sozinha (Base 8 por página, Sax 5 por página)');
  const reg = await novo(), sax = await novo();
  await banda(reg, { role: 'dono', uid: 'regente' }, 'base');
  await banda(sax, { role: 'musico', uid: 'sax' }, 'sax');
  // the internet between the two: each command of the conductor reaches the sax 120 ms later
  let entregues = 0, rede = true;
  const leva = async () => {
    while (rede) {
      const docs = await enviados(reg).catch(() => []);
      for (; entregues < docs.length; entregues++) {
        const d = docs[entregues]; await espera(120);
        await sax.evaluate(d => window.__reg({ docs: [{ id: 'agora', data: () => d }], docChanges: () => [], metadata: {} }), d).catch(() => {});
      }
      await espera(40);
    }
  };
  const fio = leva();
  await reg.evaluate(() => window.__t.Regente.setReger(true));
  await reg.waitForTimeout(300);
  confere('a barra Regendo mostra ▶ Começar', await reg.isVisible('.regpill.reg .conta') && /Começar/.test(await reg.textContent('.regpill.reg .conta')));
  confere('cada um lê a sua parte (o regente a Base, o músico o Sax)', (await onde(reg)).part === 'base' && (await onde(sax)).part === 'sax');
  await reg.keyboard.press('ArrowRight');   // the pedal at the top of the song: the band starts now
  let u = await ultimo(reg);
  confere('o pedal no começo da música dá o início: manda compasso 1, idx 0, ritmo 1', u && u.bar === 1 && u.idx === 0 && u.ritmo === 1 && u.song === 'aovivo', JSON.stringify(u));
  confere('a barra diz "Contando" e o botão vira ■ Parar', /Contando/.test(await reg.textContent('.regpill.reg .meio')) && /Parar/.test(await reg.textContent('.regpill.reg .conta')));
  await foto(reg, 'ipad-1-regente-contando');
  await espera(3300);   // ~ bar 7 (0,5 s each)
  let r = await onde(reg), s = await onde(sax);
  confere('sem ninguém tocar em nada, o regente está no compasso 7 ou 8 (página 1 da Base)', r.bar >= 7 && r.bar <= 8 && r.pg === 1, JSON.stringify(r));
  confere('o Sax está no mesmo compasso, e na página 2 DELE (5 compassos por página)', Math.abs(s.bar - r.bar) <= 1 && s.pg === 2 && s.visivel, JSON.stringify(s));
  await foto(sax, 'ipad-2-sax-pagina-2');
  const n0 = (await enviados(reg)).length;
  await espera(1500);   // ~ bar 10-11
  r = await onde(reg); s = await onde(sax);
  confere('a Base virou para a página 2 dela (compasso 9 em diante) e o compasso continua visível', r.bar >= 9 && r.pg === 2 && r.visivel, JSON.stringify(r));
  confere('o Sax virou para a página 3 dele (compasso 11 em diante) ou ainda está no fim da 2', (s.bar >= 11 ? s.pg === 3 : s.pg === 2) && s.visivel, JSON.stringify(s));
  confere('enquanto conta, o regente não manda nada (cada aparelho conta sozinho)', (await enviados(reg)).length === n0);

  console.log('O regente corrige: pedal = começo da página mais perto');
  // the band is late: the count is already on bar ~11, the conductor says "we are at the top of page 2 (bar 9) now"
  await reg.evaluate(() => { const a = window.__t.Regente.conta; a.t -= 600; });   // the count got 1,2 bars ahead
  await reg.waitForTimeout(150);
  const antes = (await onde(reg)).bar;
  await reg.keyboard.press('ArrowRight');
  u = await ultimo(reg);
  confere(`a correção manda o começo da página mais perto (estava no ${antes}: compasso 9 ou 17)`, u && (u.bar === 9 || u.bar === 17) && u.idx === u.bar - 1, JSON.stringify(u));
  await espera(400);
  s = await onde(sax);
  confere('o Sax acerta junto, na página dele', Math.abs(s.bar - u.bar) <= 1 && s.pg === Math.floor((s.bar - 1) / 5) + 1, JSON.stringify(s));
  // the tempo of the band: 9 s ago the band was at bar 1 and now it is at bar 19 (that is 9 s of music): ritmo 1,0
  u = await reg.evaluate(async () => { const a = window.__t.Regente.conta; a.idx = 0; a.t = Date.now() - 10000; await window.__t.Regente.mandar(19); return window.__sets.filter(x => x[0] === 'regente').slice(-1)[0][2]; });
  confere('tocar no compasso onde a banda está ensina o andamento: a banda está mais lenta (ritmo 0,4 + 0,6 × 0,9 = 0,94)', u && u.bar === 19 && Math.abs(u.ritmo - 0.94) < 0.005, JSON.stringify(u));
  const aprendido = u.ritmo;
  u = await reg.evaluate(async () => { const a = window.__t.Regente.conta; a.idx = 18; a.t = Date.now() - 1000; await window.__t.Regente.mandar(23); return window.__sets.filter(x => x[0] === 'regente').slice(-1)[0][2]; });
  confere('um salto (trecho pulado) não estraga o andamento aprendido', u && u.bar === 23 && u.ritmo === aprendido, JSON.stringify(u));
  await espera(1500);
  confere('no fim da música a contagem para e a barra diz "Fim da música"', /Fim da música/.test(await reg.textContent('.regpill.reg .meio')) && !(await reg.evaluate(() => window.__t.Regente.contando)), await reg.textContent('.regpill.reg .meio'));
  await reg.keyboard.press('ArrowRight'); await reg.waitForTimeout(500);
  u = await ultimo(reg);
  confere('depois do fim, um toque leva todos para a próxima música (sem pedir duas vezes)', u && u.song === 'partitura' && u.bar === null, JSON.stringify(u));
  await espera(500);
  confere('o Sax vai para a próxima música e para de contar', await sax.evaluate(() => window.salveApp.currentSong().id === 'partitura' && !window.__t.Regente.contando));

  console.log('Música sem áudio: conta pela partitura (♩ = 240, um compasso por segundo)');
  await reg.waitForTimeout(400);
  await reg.click('.regpill.reg .conta');
  u = await ultimo(reg);
  confere('▶ Começar numa música só com partitura manda o início', u && u.song === 'partitura' && u.idx === 0 && u.bar === 1, JSON.stringify(u));
  await espera(2600);
  s = await onde(sax);
  confere('o Sax conta pela partitura: compasso 3 depois de ~2,6 s', s.bar === 3, JSON.stringify(s));
  await reg.click('.regpill.reg .conta');
  u = await ultimo(reg);
  confere('■ Parar avisa todos (sem contagem no comando)', u && u.idx == null && /Contagem parada/.test(await reg.textContent('.toast')), JSON.stringify(u));
  await espera(1500);
  const parado = (await onde(sax)).bar;
  await espera(1200);
  confere('…e o Sax para onde estava', (await onde(sax)).bar === parado && !(await sax.evaluate(() => window.__t.Regente.contando)));
  console.log('Música sem andamento (sem áudio do Malak e sem ♩ = na partitura): o regente diz o andamento');
  await abrir(reg, 'semandamento');
  let n1 = (await enviados(reg)).length;
  await reg.click('.regpill.reg .conta'); await reg.waitForTimeout(400);
  confere('▶ Começar abre a escolha do andamento (♩ = 100) e ainda não manda nada', await reg.isVisible('.andmodal') && await reg.inputValue('.andmodal input') === '100' && (await enviados(reg)).length === n1);
  confere('com a partitura do app, não pergunta os tempos do compasso (vêm da partitura)', !(await reg.isVisible('.andmodal .andtempos')));
  await foto(reg, 'ipad-3-andamento');
  await reg.click('#andFim');
  confere('Cancelar fecha sem mandar nada', !(await reg.isVisible('.andmodal')) && (await enviados(reg)).length === n1);
  await reg.keyboard.press('ArrowRight'); await reg.waitForTimeout(200);
  u = await ultimo(reg);
  confere('sem andamento escolhido, o pedal vira como antes (compasso a compasso, sem contagem)', (await enviados(reg)).length === n1 + 1 && u.idx == null, JSON.stringify(u));
  await reg.evaluate(() => window.__t.Regente.mandar(1, { quieto: true }));
  await reg.waitForTimeout(200);
  await reg.click('.regpill.reg .conta'); await reg.waitForTimeout(300);
  await reg.fill('.andmodal input', '230'); await reg.click('.andmodal [data-d="5"]');
  await reg.click('#andVai'); await reg.waitForTimeout(200);
  u = await ultimo(reg);
  confere('♩ = 235 (230 e +): manda o início com o andamento (ritmo 2,35 da linha em ♩ = 100) e tempos 0 (compassos da partitura)', u && u.song === 'semandamento' && u.bar === 1 && u.idx === 0 && u.ritmo === 2.35 && u.tempos === 0, JSON.stringify(u));
  await espera(2700);
  s = await onde(sax); r = await onde(reg);
  confere('o Sax conta nesse andamento: compasso 3 depois de ~2,7 s (cada compasso ~1 s)', s.bar === 3 && r.bar === 3, JSON.stringify([s, r]));
  confere('o andamento fica guardado nesta música', JSON.stringify(await reg.evaluate(() => JSON.parse(localStorage.getItem('estante:andamento:semandamento')))) === '{"bpm":235,"tempos":4}');
  await reg.click('.regpill.reg .conta'); await reg.waitForTimeout(300);

  console.log('Música só com o PDF (com o mapa de compassos): andamento e tempos no compasso');
  await abrir(reg, 'sopdf'); await sax.evaluate(() => { const s = document.querySelector('#song'); s.value = 'sopdf'; s.dispatchEvent(new Event('change')); });
  await espera(900);
  n1 = (await enviados(reg)).length;
  await reg.click('.regpill.reg .conta'); await reg.waitForTimeout(300);
  confere('pergunta o andamento e os tempos no compasso (2, 3, 4, 6; 4 marcado)', await reg.isVisible('.andmodal .andtempos') && await reg.getAttribute('.andmodal [data-t="4"]', 'aria-checked') === 'true');
  await reg.click('.andmodal [data-t="3"]'); await reg.fill('.andmodal input', '180');
  await reg.mouse.move(5, 5); await reg.waitForTimeout(400); await foto(reg, 'ipad-4-andamento-pdf');
  await reg.click('#andVai'); await reg.waitForTimeout(200);
  u = await ultimo(reg);
  confere('♩ = 180 em 3: manda compasso 1 (idx 1 = o número do compasso), ritmo 1,8 e tempos 3', u && u.song === 'sopdf' && u.bar === 1 && u.idx === 1 && u.ritmo === 1.8 && u.tempos === 3, JSON.stringify(u));
  await espera(5600);   // 3 beats at 180 = 1 s a bar: ~ bar 6
  r = await onde(reg); s = await onde(sax);
  confere('o regente (Base, 8 por página) está no compasso 6, na página 1', r.bar === 6 && r.pg === 1, JSON.stringify(r));
  confere('o Sax (5 por página) está no compasso 6, na página 2 DELE', s.bar === 6 && s.pg === 2 && s.visivel, JSON.stringify(s));
  await reg.click('.regpill.reg .conta'); await reg.waitForTimeout(300);
  await reg.evaluate(() => window.__t.Regente.mandar(null, { quieto: true })); await reg.waitForTimeout(200);
  n1 = (await enviados(reg)).length;
  await reg.keyboard.press('ArrowRight'); await reg.waitForTimeout(200);
  u = await ultimo(reg);
  confere('depois, o pedal no começo já começa no andamento guardado (sem perguntar)', !(await reg.isVisible('.andmodal')) && u && u.idx === 1 && u.ritmo === 1.8 && u.tempos === 3 && (await enviados(reg)).length === n1 + 1, JSON.stringify(u));
  await reg.click('.regpill.reg .conta'); await reg.waitForTimeout(300);
  await reg.evaluate(() => window.__t.Regente.mandar(null, { quieto: true })); await reg.waitForTimeout(200);
  await reg.click('.regpill.reg .conta'); await reg.waitForTimeout(300);
  confere('▶ Começar pergunta de novo, já com o último andamento (para poder mudar)', await reg.isVisible('.andmodal') && await reg.inputValue('.andmodal input') === '180' && await reg.getAttribute('.andmodal [data-t="3"]', 'aria-checked') === 'true');
  await reg.click('#andFim');
  await abrir(reg, 'nada');
  n1 = (await enviados(reg)).length;
  await reg.click('.regpill.reg .conta'); await reg.waitForTimeout(300);
  confere('sem o mapa de compassos e sem partitura do app: explica o que falta e não manda nada', !(await reg.isVisible('.andmodal')) && (await enviados(reg)).length === n1 && /mapa de compassos/.test(await reg.textContent('.toast')), await reg.textContent('.toast'));

  {   // a new session (the app opened again): the pedal at the top of a score song with no tempo starts at the saved tempo
    const r2 = await novo();
    await banda(r2, { role: 'dono', uid: 'regente2' }, 'base');
    await r2.evaluate(() => localStorage.setItem('estante:andamento:semandamento', JSON.stringify({ bpm: 235, tempos: 4 })));
    await r2.evaluate(() => window.__t.Regente.setReger(true));
    await abrir(r2, 'semandamento'); await r2.waitForTimeout(500);
    await r2.keyboard.press('ArrowRight'); await r2.waitForTimeout(300);
    const u2 = await ultimo(r2);
    confere('app aberto de novo: o pedal no começo de uma partitura sem andamento já começa no andamento guardado', u2 && u2.song === 'semandamento' && u2.idx === 0 && u2.tempos === 0 && u2.ritmo === 2.35 && !(await r2.isVisible('.andmodal')), JSON.stringify(u2));
    await r2.keyboard.press('Escape');
    await r2.click('.regpill.reg .conta'); await r2.waitForTimeout(300);
    await r2.click('.regpill.reg .conta'); await r2.waitForTimeout(300);
    confere('Esc fecha a janela do andamento', await r2.isVisible('.andmodal') && (await r2.keyboard.press('Escape'), await r2.waitForTimeout(100), !(await r2.isVisible('.andmodal'))));
    await r2.context().close();
  }
  {   // a musician who was following takes over (the conductor's device died): it goes on at the band's tempo, not ♩ = 100
    const r3 = await novo();
    await banda(r3, { role: 'dono', uid: 'reserva' }, 'base');
    await r3.evaluate(() => { const d = { song: 'sopdf', bar: 4, idx: 4, ritmo: 1.8, tempos: 3, pos: 3.6, by: 'outro', nome: 'R', t: Date.now() }; window.__reg({ docs: [{ id: 'agora', data: () => d }], docChanges: () => [], metadata: {} }); });
    await r3.waitForTimeout(1500);
    await r3.evaluate(() => window.__t.Regente.setReger(true)); await r3.waitForTimeout(200);
    await r3.evaluate(() => window.__t.Regente.mandar(null, { quieto: true })); await r3.waitForTimeout(200);
    await r3.keyboard.press('ArrowRight'); await r3.waitForTimeout(300);
    const u3 = await ultimo(r3);
    confere('quem seguia e passa a reger começa no andamento da banda (ritmo 1,8, tempos 3)', u3 && u3.song === 'sopdf' && u3.idx === 1 && u3.ritmo === 1.8 && u3.tempos === 3, JSON.stringify(u3));
    await r3.context().close();
  }

  console.log('O ▶ grande embaixo da partitura, regendo: toca a PARTITURA para todos (não o áudio do Malak)');
  await abrir(reg, 'aovivo'); await sax.evaluate(() => { const s = document.querySelector('#song'); s.value = 'aovivo'; s.dispatchEvent(new Event('change')); });
  await reg.evaluate(() => window.__t.Regente.mandar(null, { quieto: true })); await espera(600);
  confere('regendo, o ▶ grande diz "Tocar a partitura para todos"', /Tocar a partitura para todos/.test(await reg.getAttribute('#dockOuvir', 'aria-label')) && await reg.isVisible('#dockOuvir'));
  n1 = (await enviados(reg)).length;
  await reg.click('#dockOuvir'); await reg.waitForTimeout(300);
  u = await ultimo(reg);
  confere('tocar o ▶ grande dá o início para todos (compasso 1, idx 0) sem abrir o áudio de estudo', u && u.song === 'aovivo' && u.idx === 0 && u.bar === 1 && (await enviados(reg)).length === n1 + 1 &&
    await reg.evaluate(() => document.querySelector('#player').hidden !== false || document.querySelector('#playerBtn').getAttribute('aria-pressed') !== 'true'), JSON.stringify(u));
  confere('o ▶ grande vira ■ (Parar a partitura de todos)', await reg.getAttribute('#dockOuvir', 'aria-label') === 'Parar a partitura de todos' && await reg.getAttribute('#dockOuvir', 'aria-pressed') === 'true');
  await espera(1600);
  s = await onde(sax);
  confere('o Sax conta junto (compasso 4 ou 5 depois de ~1,6 s)', s.bar >= 4 && s.bar <= 5, JSON.stringify(s));
  await foto(reg, 'ipad-5-play-grande');
  await reg.click('#dockOuvir'); await reg.waitForTimeout(300);
  u = await ultimo(reg);
  confere('■ para todos', u && u.idx == null && !(await reg.evaluate(() => window.__t.Regente.contando)) && /Tocar a partitura/.test(await reg.getAttribute('#dockOuvir', 'aria-label')), JSON.stringify(u));
  confere('o Ouvir (áudio do Malak) continua no ⋯', await reg.evaluate(() => !!document.querySelector('#sideR #playerBtn')));
  await reg.evaluate(() => window.__t.Regente.setReger(false)); await reg.waitForTimeout(200);
  confere('parando de reger, o ▶ grande volta a ser Ouvir', await reg.getAttribute('#dockOuvir', 'aria-label') === 'Ouvir');
  await reg.evaluate(() => window.__t.Regente.setReger(true)); await reg.waitForTimeout(200);

  console.log('Relógios diferentes');
  await abrir(reg, 'aovivo'); await espera(400);
  await sax.evaluate(() => { const d = { song: 'aovivo', bar: 1, idx: 0, ritmo: 1, ate: null, by: 'outro', nome: 'R', t: Date.now() + 60000 }; window.__reg({ docs: [{ id: 'agora', data: () => d }], docChanges: () => [], metadata: {} }); });
  await espera(2100);
  s = await onde(sax);
  confere('um comando "do futuro" (relógio do regente adiantado 1 min) conta a partir de quando chegou', s.bar >= 4 && s.bar <= 6, JSON.stringify(s));
  await sax.evaluate(() => { const d = { song: 'aovivo', bar: 1, idx: null, by: 'outro', nome: 'R', t: Date.now() + 1 }; window.__reg({ docs: [{ id: 'agora', data: () => d }], docChanges: () => [], metadata: {} }); });

  console.log('Batida do regente');
  await reg.click('.regpill.reg .x');
  await reg.evaluate(() => document.querySelector('#regBtn').click()); await reg.waitForSelector('#rgReger');
  confere('o painel tem os 3 jeitos de virar a página', await reg.$$eval('input[name="rgModo"]', xs => xs.map(x => x.value).join()) === 'andamento,batida,manual' && await reg.isChecked('input[name="rgModo"][value="andamento"]'));
  confere('"Ligar MIDI" só aparece na batida', !(await reg.isVisible('#rgMidi')));
  await reg.check('input[name="rgModo"][value="batida"]');
  confere('…e aparece ao escolher a batida', await reg.isVisible('#rgMidi'));
  await foto(reg, 'ipad-3-painel-modos');
  await reg.click('#rgReger'); await reg.waitForTimeout(300);
  await abrir(reg, 'aovivo');
  n1 = (await enviados(reg)).length;
  // 4 beats a bar; the conductor beats twice as slow as the audio (every 250 ms instead of 125)
  const bate = async (vezes, ms) => { for (let i = 0; i < vezes; i++) { await reg.keyboard.press('ArrowRight'); await espera(ms); } };
  await bate(1, 250);
  u = await ultimo(reg);
  confere('o 1º toque é o 1º tempo: manda o início (compasso 1)', u && u.idx === 0 && u.ate == null && u.bar === 1, JSON.stringify(u));
  confere('na batida aparece ● Tempo', await reg.isVisible('.regpill.reg .tempo'));
  await bate(3, 250);   // 4 taps, half the speed of the audio
  docs = (await enviados(reg)).slice(n1);
  u = docs[docs.length - 1];
  confere('alguns toques dão o andamento (metade do áudio: ritmo ~0,5) e ele vai para todos', u && Math.abs(u.ritmo - 0.5) < 0.06 && u.ate == null, JSON.stringify(docs.map(d => [d.bar, d.idx, d.ritmo])));
  confere('compassos curtos: o comando leva t = começo do compasso (o app de antes entende igual) e pos = esse começo', docs.every(d => d.pos === d.idx * 0.5), JSON.stringify(docs.map(d => [d.idx, d.pos])));
  await espera(600);   // the last change may still go out (at most 2 a second)
  let nSo = (await enviados(reg)).length;
  await espera(1600);   // nobody taps: the count goes on by itself (1 bar per second now)
  r = await onde(reg); s = await onde(sax);
  confere('sem bater mais, a contagem segue sozinha no andamento pego (compasso 3 ou 4)', r.bar >= 3 && r.bar <= 4, JSON.stringify(r));
  confere('o Sax segue junto, sem o regente mandar nada', Math.abs(s.bar - r.bar) <= 1 && (await enviados(reg)).length === nSo, JSON.stringify([s, (await enviados(reg)).length - nSo, await sax.evaluate(() => window.__t.Regente.conta), await reg.evaluate(() => window.__t.Regente.conta), (await enviados(reg)).slice(-3)]));
  const antesMud = r.bar;
  await bate(6, 125);   // the conductor speeds up: back to the audio's tempo
  await espera(500); u = await ultimo(reg);
  confere('bater de novo noutro andamento muda o de todos (ritmo ~1)', u && Math.abs(u.ritmo - 1) < 0.12, JSON.stringify(u));
  const nT = (await enviados(reg)).length; await reg.click('.regpill.reg .tempo'); await espera(100);
  confere('● Tempo também é batida (um toque só, no tempo, não muda o andamento)', (await ultimo(reg)).ritmo === u.ritmo || (await enviados(reg)).length === nT);
  await espera(600);   // the last change goes out (at most twice a second)
  nSo = (await enviados(reg)).length;
  await espera(1500);   // 3 bars at the new tempo
  r = await onde(reg); s = await onde(sax);
  confere('no andamento novo a contagem anda mais rápido, sozinha', r.bar >= antesMud + 3, JSON.stringify([antesMud, r]));
  confere('…e o Sax continua junto', Math.abs(s.bar - r.bar) <= 1 && (await enviados(reg)).length === nSo, JSON.stringify([r, s, (await enviados(reg)).length - nSo, await sax.evaluate(() => window.__t.Regente.conta), await reg.evaluate(() => window.__t.Regente.conta), (await enviados(reg)).slice(-3).map(d => [d.bar, d.idx, d.pos, d.ritmo, d.t % 100000])]));
  await reg.evaluate(() => window.__t.Regente.mandar(1)); await espera(100);
  await reg.click('.regpill.reg .pg.pgseg'); await espera(200);
  u = await ultimo(reg);
  confere('Página › na batida vai para a página seguinte da Base (compasso 9)', u.bar === 9 && u.idx === 8, JSON.stringify(u));
  await espera(300);
  confere('…e a contagem continua dali', (await onde(reg)).bar >= 9);

  console.log('Pulsos MIDI (Chrome/Edge)');
  await reg.evaluate(() => {
    const ouvintes = [];
    const entrada = { name: 'Pedal MIDI', addEventListener: (t, f) => { if (t === 'midimessage') ouvintes.push(f); } };
    const acesso = { inputs: new Map([['a', entrada]]), addEventListener() {} };
    navigator.requestMIDIAccess = async () => acesso;
    window.__midi = bytes => ouvintes.forEach(f => f({ data: Uint8Array.from(bytes) }));
  });
  await reg.evaluate(() => window.__t.Regente.pararConta(true));
  await abrir(reg, 'aovivo');
  await reg.evaluate(() => document.querySelector('#regBtn').click()); await reg.waitForSelector('#rgMidi');
  await reg.click('#rgMidi'); await reg.waitForTimeout(200);
  confere('Ligar MIDI mostra de onde vem', /Pedal MIDI/.test(await reg.textContent('#rgMidiTxt')));
  await reg.click('#rgClose');
  for (let i = 0; i < 6; i++) { await reg.evaluate(() => window.__midi([0x90, 60, 100])); await reg.evaluate(() => window.__midi([0x80, 60, 0])); await espera(125); }
  r = await onde(reg);
  confere('6 notas MIDI = 6 tempos: compasso 2', r.bar === 2, JSON.stringify(r));
  await reg.evaluate(() => window.__t.Regente.pararConta(true)); await abrir(reg, 'aovivo');
  await reg.evaluate(() => { window.__midi([0xFA]); for (let i = 0; i < 24 * 5; i++) window.__midi([0xF8]); });
  await espera(250); r = await onde(reg);
  confere('MIDI Clock: Start + 5 × 24 pulsos = 5 tempos (compasso 2)', r.bar === 2 && await reg.evaluate(() => window.__t.Regente.contando), JSON.stringify(r));
  await reg.evaluate(() => window.__midi([0xFC]));
  confere('Stop do MIDI para a contagem', !(await reg.evaluate(() => window.__t.Regente.contando)));
  await reg.evaluate(() => { window.__midi([0xFA]); for (let i = 0; i < 24 * 100; i++) window.__midi([0xF8]); });
  await espera(300);
  confere('MIDI Clock no fim da música: a contagem acaba e o relógio NÃO leva a banda para a próxima música sozinho', await reg.evaluate(() => window.salveApp.currentSong().id) === 'aovivo' && /Fim da música/.test(await reg.textContent('.regpill.reg .meio')), await reg.evaluate(() => window.salveApp.currentSong().id));
  await reg.keyboard.press('ArrowRight'); await reg.waitForTimeout(500);
  await reg.evaluate(() => { for (let i = 0; i < 24 * 3; i++) window.__midi([0xF8]); });
  await espera(200);
  confere('…o pedal leva à próxima música e o relógio que continua NÃO começa a contar sozinho', await reg.evaluate(() => window.salveApp.currentSong().id) === 'partitura' && !(await reg.evaluate(() => window.__t.Regente.contando)));
  await reg.evaluate(() => { window.__midi([0xFA]); for (let i = 0; i < 24 * 2; i++) window.__midi([0xF8]); });
  await espera(250);
  confere('…e só com um Start novo do MIDI a contagem começa (compasso 1)', await reg.evaluate(() => window.__t.Regente.contando) && (await ultimo(reg)).song === 'partitura' && (await ultimo(reg)).idx === 0, JSON.stringify(await ultimo(reg)));
  await reg.evaluate(() => window.__midi([0xFC]));
  await reg.evaluate(() => window.__t.Regente.pararConta(true)); await abrir(reg, 'aovivo');
  await reg.evaluate(() => { window.__midi([0x90, 60, 100]); window.__midi([0x90, 64, 100]); window.__midi([0x90, 67, 100]); });
  await reg.evaluate(() => window.__midi([0x90, 60, 100]));
  await espera(250);
  confere('um acorde (3 notas juntas) é um tempo só', await reg.evaluate(() => window.__t.Regente.conta?.idx === 0) && (await ultimo(reg)).idx === 0);
  await reg.evaluate(() => window.__t.Regente.pararConta(true));
  await abrir(reg, 'cinco');
  n1 = (await enviados(reg)).length;
  for (let i = 0; i < 6; i++) { await reg.keyboard.press('ArrowRight'); await espera(130); }
  await espera(900);
  docs = (await enviados(reg)).slice(n1);
  r = await onde(reg);
  confere('em 5/8 (2,5 semínimas por compasso) os toques dão o andamento e a contagem segue sozinha', docs.length >= 2 && docs.every(d => d.idx != null) && Math.abs(docs[docs.length - 1].ritmo - 1.54) < 0.2 && r.bar >= 4, JSON.stringify([docs.map(d => [d.bar, d.idx, d.ritmo]), r]));
  await reg.evaluate(() => window.__t.Regente.pararConta(true));

  console.log('Só quando eu mandar');
  await reg.evaluate(() => document.querySelector('#regBtn').click()); await reg.waitForSelector('#rgReger');
  await reg.check('input[name="rgModo"][value="manual"]'); await reg.click('#rgClose');
  await abrir(reg, 'aovivo');
  confere('sem ▶ Começar na barra', !(await reg.isVisible('.regpill.reg .conta')));
  confere('…e o ▶ grande volta a ser o Ouvir (áudio de estudo)', await reg.getAttribute('#dockOuvir', 'aria-label') === 'Ouvir' && !(await reg.getAttribute('#dockOuvir', 'data-reg')));
  await reg.keyboard.press('ArrowRight'); await reg.waitForTimeout(200);
  u = await ultimo(reg);
  confere('o pedal só vira a página, como antes (compasso 9, sem contagem)', u.bar === 9 && u.idx == null && !(await reg.evaluate(() => window.__t.Regente.contando)), JSON.stringify(u));
  rede = false; await fio;
  await reg.context().close(); await sax.context().close();

  console.log('Celular');
  for (const w of [390, 320]) {
    p = await novo({ width: w, height: 780 }, { deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await banda(p, { role: 'dono', uid: 'regente' }, 'base');
    await p.evaluate(() => document.querySelector('#regBtn').click()); await p.waitForSelector('#rgReger');
    await p.check('input[name="rgModo"][value="batida"]'); await p.click('#rgReger'); await p.waitForTimeout(300);
    await p.click('.regpill.reg .conta'); await p.waitForTimeout(300);
    const cabe = await p.evaluate(() => {
      const e = document.querySelector('.regpill.reg'), r = e.getBoundingClientRect();
      const bts = [...e.querySelectorAll('button')].filter(x => x.offsetParent && !x.closest('.trechos'));
      return { ok: r.left >= 0 && r.right <= innerWidth && bts.every(x => { const q = x.getBoundingClientRect(); return q.width >= 44 && q.height >= 44 && q.right <= r.right + 1; }), bts: bts.map(x => x.textContent.trim()) };
    });
    confere(`celular de ${w} px: ■ Parar e ● Tempo cabem na barra, com 44 px`, cabe.ok && cabe.bts.some(t => /Parar/.test(t)) && cabe.bts.some(t => /Tempo/.test(t)), JSON.stringify(cabe));
    await foto(p, `celular-${w}-batida`);
    await p.context().close();
  }

  console.log('Modo local (sem internet): o servidor.js guarda a contagem');
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'modo-local-'));
    fs.mkdirSync(path.join(dir, 'site'));
    fs.writeFileSync(path.join(dir, 'site', 'index.html'), '<!doctype html>');
    fs.copyFileSync(path.join(__dirname, '..', 'modo-local', 'servidor.js'), path.join(dir, 'servidor.js'));
    fs.writeFileSync(path.join(dir, 'dados.json'), JSON.stringify({ songs: {}, layout: {}, logic: {}, ann: {} }));
    const porta = 20000 + Math.floor(Math.random() * 20000);
    const proc = spawn(process.execPath, [path.join(dir, 'servidor.js')], { env: { ...process.env, PORT: String(porta) }, stdio: 'ignore' });
    await espera(1200);
    const lan = Object.values(os.networkInterfaces()).flat().find(i => i && i.family === 'IPv4' && !i.internal)?.address || '127.0.0.1';
    const post = corpo => new Promise(okk => { const rq = http.request({ host: lan, port: porta, path: '/api/doc', method: 'POST', headers: { 'Content-Type': 'application/json' } }, rs => { rs.resume(); okk(rs.statusCode); }); rq.on('error', () => okk(0)); rq.end(JSON.stringify(corpo)); });
    const le = () => new Promise(okk => http.get({ host: '127.0.0.1', port: porta, path: '/api/data' }, rs => { let t = ''; rs.on('data', c => t += c); rs.on('end', () => { try { okk(JSON.parse(t)); } catch { okk(null); } }); }).on('error', () => okk(null)));
    const st = await post({ col: 'regente', id: 'agora', data: { song: 'um', bar: 9, idx: 8, ritmo: 0.94, ate: 9, pos: 4.25, by: 'a', t: Date.now() } });
    const tudo = await le();
    const ag = tudo?.regente?.agora;
    confere('da rede, o comando com a contagem é aceito e guardado com idx, ritmo e ate', st === 200 && ag && ag.idx === 8 && ag.ritmo === 0.94 && ag.ate === 9 && ag.pos === 4.25, JSON.stringify([st, ag]));
    confere('contagem com valores errados é recusada', await post({ col: 'regente', id: 'agora', data: { song: 'um', bar: 9, idx: -1, by: 'a', t: Date.now() } }) === 400 &&
      await post({ col: 'regente', id: 'agora', data: { song: 'um', bar: 9, ritmo: 9, by: 'a', t: Date.now() } }) === 400 &&
      await post({ col: 'regente', id: 'agora', data: { song: 'um', bar: 9, ate: 'x', by: 'a', t: Date.now() } }) === 400 &&
      await post({ col: 'regente', id: 'agora', data: { song: 'um', bar: 9, pos: -1, by: 'a', t: Date.now() } }) === 400 &&
      await post({ col: 'regente', id: 'agora', data: { song: 'um', bar: 9, tempos: 1.5, by: 'a', t: Date.now() } }) === 400);
    const st2 = await post({ col: 'regente', id: 'agora', data: { song: 'um', bar: 1, idx: 1, ritmo: 1.8, tempos: 3, by: 'a', t: Date.now() } });
    confere('a contagem no andamento do regente (tempos) é guardada', st2 === 200 && (await le())?.regente?.agora?.tempos === 3);
    proc.kill(); fs.rmSync(dir, { recursive: true, force: true });
  }

  await b.close(); srv.close();
  confere('nenhum erro de JavaScript', erros.length === 0, erros.join(' | '));
  console.log(`\n${ok} ok, ${falhas.length} falhas`);
  process.exit(falhas.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
