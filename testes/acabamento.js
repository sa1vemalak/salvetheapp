// Teste do acabamento (rápido, sem Firebase): área do dedo ≥ 44 px (música, Caio, tela inicial), campos com 16 px, letras ≥ 12 px,
// contraste, toque e menus sem mola, luz da setlist com uma volta só e topo da mesma altura.
// Só sobram, de propósito: o campo de andamento, o − e + do zoom (42 de largura); "COMPASSO" 11 px e o "carregando" 9 px no celular.
//   node testes/acabamento.js   (FOTOS=pasta para salvar prints)
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');

const APP = path.join(__dirname, '..', 'app');
const TIPOS = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/json', '.wasm': 'application/wasm' };
const PDF = (() => {  // uma página A4 com pautas desenhadas, só para a partitura não ficar em branco
  let c = '0.1 w\n';
  for (let s = 0; s < 10; s++) for (let l = 0; l < 5; l++) { const y = 760 - s * 72 - l * 6; c += `50 ${y} m 545 ${y} l S\n`; }
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R >>', `<< /Length ${c.length} >>\nstream\n${c}endstream`];
  let t = '%PDF-1.4\n'; const offs = [];
  objs.forEach((o, i) => { offs.push(t.length); t += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const x = t.length; t += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offs.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('');
  return Buffer.from(t + `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`);
})();
const srv = http.createServer((req, res) => {
  if (req.url.startsWith('/pagina.pdf')) { res.writeHead(200, { 'Content-Type': 'application/pdf' }); return res.end(PDF); }
  const f = path.join(APP, decodeURIComponent(req.url.split('?')[0]).replace(/\/$/, '/index.html'));
  if (!f.startsWith(APP) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  let b = fs.readFileSync(f);
  if (f.endsWith('index.html')) b = String(b).replace('boot();\n})();', 'window.__t = { S, setSongs, Avisos, Laterais, panes };\nboot();\n})();');
  res.writeHead(200, { 'Content-Type': TIPOS[path.extname(f)] || 'application/octet-stream' }); res.end(b);
});

const falhas = []; let ok = 0;
const confere = (nome, cond, extra = '') => { if (cond) { ok++; console.log('  ok   ' + nome); } else { falhas.push(nome); console.log('  FALHOU ' + nome + (extra ? ' -> ' + extra : '')); } };
const FOTOS = process.env.FOTOS, VIDEO = process.env.VIDEO;
if (FOTOS) fs.mkdirSync(FOTOS, { recursive: true });

// finge uma banda com 6 músicas, um robô que terminou, outro trabalhando e uma proposta esperando o dono
async function banda(p) {
  await p.evaluate(() => {
    const { S, setSongs } = window.__t, agora = Date.now();
    localStorage.clear();
    const partes = [['trumpet', 'Trompete'], ['tenor-sax', 'Sax Tenor'], ['trombone', 'Trombone'], ['base', 'Base']].map(([key, name]) => ({ key, name, src: '/pagina.pdf' }));
    const jobs = [{ id: 'j1', song: 'era', tipo: 'audio', status: 'pronto', criadoEm: agora - 6e5, atualizado: agora - 6e4 },
      { id: 'j2', song: 'paris', tipo: 'arranjo', status: 'rodando', progresso: 40, criadoEm: agora - 3e5, atualizado: agora - 1e4 }];
    const props = [{ id: 'p1', status: 'aberta', autor: 'lu', nome: 'Lu', musica: 'ceu', parte: 'trumpet', criadoEm: agora - 1e5 }];
    const col = nome => ({ onSnapshot: cb => { setTimeout(() => cb({ docs: (nome === 'jobs' ? jobs : nome === 'propostas' ? props : []).map(d => ({ id: d.id, data: () => d })), docChanges: () => [], metadata: {} }), 0); return () => {}; },
      where() { return this; }, doc: () => ({ get: async () => ({ data: () => null, exists: false }), set: async () => {}, update: async () => {} }) });
    // sem os avisos reais do salvetheapp (comunicados) abrindo no meio da medida
    window.SALVE = Object.assign(window.SALVE || {}, { ctx: () => ({ band: 'b', show: 's', role: 'dono', user: { uid: 'u' }, order: [] }), comunicados: async () => [], novidades: async () => [] });
    document.querySelectorAll('.novidade').forEach(x => x.remove());
    S.canWrite = true; S.uid = 'u'; S.db = { collection: col };
    setSongs(['Céu Azul', 'Teu Popô', 'Era uma Vez', 'Paris', 'Sobre Nós', 'Capricorniana'].map((title, i) =>
      ({ id: ['ceu', 'popo', 'era', 'paris', 'sobre', 'capri'][i], title, order: i + 1, parts: partes })));
    document.querySelectorAll('.gate').forEach(g => g.remove());  // a tela de entrar (sem Firebase aqui)
    document.querySelector('#home').hidden = true; document.body.classList.remove('at-home');
    const sel = document.querySelector('#song'); sel.value = 'ceu'; sel.dispatchEvent(new Event('change'));
  });
  await p.waitForTimeout(900);
}
const foto = async (p, nome) => { if (FOTOS) await p.screenshot({ path: path.join(FOTOS, nome + '.png') }); };
const caixa = (p, sel) => p.$eval(sel, e => { const r = e.getBoundingClientRect(); return { x: Math.round(r.x), w: Math.round(r.width), vis: getComputedStyle(e).visibility }; });
const medir = (p, onde) => p.evaluate((onde) => {
  const vis = e => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth && e.closest('[hidden]') == null; };
  const nome = e => (e.getAttribute('aria-label') || e.title || e.innerText || e.value || '').trim().replace(/\s+/g,' ').slice(0,40);
  const out = { pequenos: [], semNome: [], inputs: [], contraste: [] };
  document.querySelectorAll('button, a[href], [role=button], input:not([type=hidden]), select, .chip, .side-song').forEach(e => {
    if (!vis(e)) return; let r = e.getBoundingClientRect(); const bf = getComputedStyle(e, '::before'); if (bf.content !== 'none' && bf.position === 'absolute') { const t = -parseFloat(bf.top)||0, l = -parseFloat(bf.left)||0; r = { width: r.width + 2*l, height: r.height + 2*t }; }
    if (r.height < 44 || r.width < 44) out.pequenos.push({ id: e.id || e.className.toString().split(' ')[0], txt: nome(e), w: Math.round(r.width), h: Math.round(r.height) });
    if ((e.tagName === 'BUTTON' || e.getAttribute('role')==='button') && !/[A-Za-zÀ-ú0-9]/.test(e.getAttribute('aria-label') || e.title || e.innerText || '')) out.semNome.push({ id: e.id || e.className.toString(), html: e.outerHTML.slice(0,80) });
    if ((e.tagName === 'INPUT' || e.tagName === 'SELECT') && parseFloat(getComputedStyle(e).fontSize) < 16) out.inputs.push({ id: e.id || e.name || e.className.toString(), fs: getComputedStyle(e).fontSize });
  });
  const lum = c => { const m = c.match(/[\d.]+/g); if (!m) return null; const [r,g,b] = m.slice(0,3).map(v => { v/=255; return v<=.03928? v/12.92 : ((v+.055)/1.055)**2.4; }); return { L: .2126*r+.7152*g+.0722*b, a: m[3]===undefined?1:+m[3] }; };
  const fundo = e => { while (e) { const c = getComputedStyle(e).backgroundColor; const l = lum(c); if (l && l.a > .5) return l.L; e = e.parentElement; } return lum(getComputedStyle(document.body).backgroundColor).L; };
  const vistos = new Set();
  document.querySelectorAll('body *').forEach(e => {
    if (!vis(e) || e.closest('canvas,svg,.pdfwrap')) return;
    const t = [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent.trim()).join(' ').trim(); if (!t) return;
    const f = lum(getComputedStyle(e).color); if (!f) return; const b = fundo(e);
    const cr = (Math.max(f.L,b)+.05)/(Math.min(f.L,b)+.05); const fs = parseFloat(getComputedStyle(e).fontSize);
    const k = t.slice(0,30); if (cr < 4.5 && !vistos.has(k)) { vistos.add(k); out.contraste.push({ txt: k, cr: +cr.toFixed(2), fs, onde: e.outerHTML.slice(0,120), pai: e.parentElement.className }); }
    if (fs < 12 && !vistos.has('fs'+k)) { vistos.add('fs'+k); out.contraste.push({ txt: k, cr: +cr.toFixed(2), fs, miudo: true }); }
  });
  out.reduz = matchMedia('(prefers-reduced-motion: reduce)').matches;
  return out;
}, onde);
(async () => {
  await new Promise(r => srv.listen(0, r)); const url = `http://localhost:${srv.address().port}/`;
  const b = await chromium.launch(); const erros = [];
  const PODE = /^Andamento/;
  const zoomOk = x => /^(Diminuir|Aumentar)/.test(x.txt) && x.w >= 42 && x.h >= 44;  // zoom: 42×44 para o − e o + não se encostarem
  for (const [disp, vp, extra] of [['ipad', { width: 1180, height: 820 }, {}], ['celular', { width: 390, height: 844 }, { isMobile: true, hasTouch: true }]]) {
    for (const tema of ['escuro', 'claro']) {
      console.log(disp + ', tema ' + tema);
      const ctx = await b.newContext({ viewport: vp, colorScheme: 'dark', deviceScaleFactor: 2, ...extra }); const p = await ctx.newPage(); p.on('pageerror', e => erros.push(e.message));
      await p.goto(url); await p.waitForFunction(() => window.__t, null, { timeout: 15000 });
      if (tema === 'claro') await p.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
      await banda(p);
      const telas = [];
      telas.push(['música', await medir(p)]);
      await p.click('#dockMais'); await p.waitForTimeout(600); telas.push(['ferramentas (⋯)', await medir(p)]);
      await p.click('#playerBtn'); await p.waitForTimeout(600); telas.push(['player', await medir(p)]);
      if (FOTOS) await p.screenshot({ path: path.join(FOTOS, `${disp}-${tema}.png`) });
      for (const [t, m] of telas) {
        const peq = m.pequenos.filter(x => !PODE.test(x.txt) && !zoomOk(x));
        confere(`${t}: tudo que se toca tem área de 44 px`, !peq.length, JSON.stringify(peq));
        confere(`${t}: campos de digitar com 16 px (sem zoom no iPhone)`, !m.inputs.filter(x => x.id !== 'pSeek').length, JSON.stringify(m.inputs));
        const fraco = m.contraste.filter(c => c.cr < 4.5); confere(`${t}: contraste bom`, !fraco.length, JSON.stringify(fraco));
        const miudo = m.contraste.filter(c => c.miudo && !/^compasso/.test(c.txt) && !(disp === 'celular' && /^carregando/.test(c.txt))); confere(`${t}: nenhuma letra menor que 12 px`, !miudo.length, JSON.stringify(miudo));
      }
      confere('a caixa da música tem 44 px e o topo não ficou mais alto', await p.evaluate(d => { const t = document.querySelector('.top').getBoundingClientRect().height, sel = document.querySelector('#song').getBoundingClientRect().height;
        return sel >= 44 && t <= (d === 'celular' ? 53 : 57); }, disp));
      await p.evaluate(() => document.querySelector('#caioBtn').click()); await p.waitForTimeout(700);
      confere('Caio abriu', await p.evaluate(() => !!document.querySelector('.caio-hints button')?.getClientRects().length));
      const caio = await medir(p); const pc = caio.pequenos.filter(x => !PODE.test(x.txt) && !zoomOk(x));
      confere('Caio: botões e sugestões com área de 44 px', !pc.length, JSON.stringify(pc));
      await p.keyboard.press('Escape'); await p.evaluate(() => document.querySelectorAll('.modal .x, .scrim').forEach(e => e.click())); await p.waitForTimeout(300);
      await p.evaluate(() => { document.querySelector('#home').hidden = false; document.body.classList.add('at-home'); }); await p.waitForTimeout(700);
      confere('tela inicial abriu', await p.evaluate(() => !!document.querySelector('.setwrap')?.getClientRects().length));
      const ini = await medir(p); const pi = ini.pequenos.filter(x => !PODE.test(x.txt) && !zoomOk(x));
      confere('tela inicial: botões com área de 44 px', !pi.length, JSON.stringify(pi));
      confere('tela inicial: a luz da setlist dá uma volta só', await p.evaluate(() => (s => s.animationName === 'spin' && s.animationIterationCount === '1')(getComputedStyle(document.querySelector('.setwrap'), '::before'))));
      confere('menus e janelas abrem sem mola', await p.evaluate(() => { const m = document.createElement('div'); m.className = 'modal'; document.body.append(m); const c = getComputedStyle(m); const ok = parseFloat(c.animationDuration) <= .25 && !c.animationTimingFunction.includes('1.56'); m.remove(); return ok; }));
      await p.evaluate(() => { document.querySelector('#home').hidden = true; document.body.classList.remove('at-home'); });
      confere('número da página legível no papel branco', await p.evaluate(() => { const e = document.querySelector('.page .num'); return !!e && getComputedStyle(e).color === 'rgb(107, 107, 107)'; }));
      confere('toque calmo: botões sem "mola"', await p.evaluate(() => { const e = document.querySelector('.iconbtn'); return !getComputedStyle(e).transitionTimingFunction.includes('1.56'); }));
      await ctx.close();
    }
  }
  console.log('Menos movimento (acessibilidade)');
  const rc = await b.newContext({ reducedMotion: 'reduce' }); const rp = await rc.newPage();
  await rp.goto(url); await rp.waitForFunction(() => window.__t, null, { timeout: 15000 });
  confere('com "reduzir movimento" ligado, os botões não animam', await rp.evaluate(() => getComputedStyle(document.querySelector('.iconbtn')).transitionDuration.split(',').every(d => parseFloat(d) === 0)));
  await rc.close();
  console.log('Página'); confere('nenhum erro de JavaScript', !erros.length, erros.join(' | '));
  await b.close(); srv.close();
  console.log(`\n${ok} ok, ${falhas.length} falharam`); process.exit(falhas.length ? 1 : 0);
})().catch(e => { console.error('FALHOU', e.message); process.exit(1); });
