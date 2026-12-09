// Teste do papel por banda (rápido, sem Firebase): a mesma pessoa é DONA da banda A e só MÚSICO da banda B.
// Cada banda abre com o papel dela e lembra a sua própria aba de anotações ("Só eu" / "Banda toda"):
// a aba escolhida na banda onde a pessoa é dona não passa para a banda onde ela é músico.
// (A lista "Suas bandas" e a banda de onde a pessoa saiu ficam em testes/papel_por_banda_regras.mjs, no emulador.)
//   node testes/papel_por_banda.js
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');

const APP = path.join(__dirname, '..', 'app');
const TIPOS = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/json', '.wasm': 'application/wasm' };
// no lugar do Firebase (fb.js): uma conta que é dona da banda A e músico da banda B; a banda aberta vem de localStorage
const FB = `(() => {
  const BANDAS = { A: { name: 'Banda do Zé', role: 'dono' }, B: { name: 'Poesia Acústica', role: 'musico' } };
  const band = localStorage.getItem('teste:banda') || 'A', me = BANDAS[band];
  const vazio = { metadata: { fromCache: false }, docs: [], size: 0, empty: true, forEach() {}, docChanges: () => [] };
  const q = () => ({ onSnapshot: cb => { setTimeout(() => cb(vazio)); return () => {}; }, get: async () => vazio, where: () => q(), orderBy: () => q(), limit: () => q(),
    doc: () => ({ get: async () => ({ exists: false, data: () => ({}) }), onSnapshot: () => () => {}, set: async () => {}, update: async () => {}, collection: () => q() }), add: async () => ({}) });
  const CTX = { user: { uid: 'u1', displayName: 'Zé', email: 'ze@exemplo.com' }, band, bandName: me.name, role: me.role, show: 's', showName: 'Show', order: [] };
  window.claude = { use: async n => n === 'db' ? { collection: () => q() } : n === 'user' ? { canEdit: async () => me.role === 'dono' || me.role === 'editor', id: async () => 'u1' } : null };
  window.SALVE = { ctx: () => ({ ...CTX }), myBands: async () => Object.entries(BANDAS).map(([id, v]) => ({ id, ...v })), listShows: async () => [],
    members: async () => [], teamState: async () => ({}), signupState: async () => ({}), novidades: async () => [], comunicados: async () => [],
    token: async () => null, switchBand: () => {} };
})();`;
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(req.url.split('?')[0]);
  if (u === '/fb.js') { res.writeHead(200, { 'Content-Type': 'text/javascript' }); return res.end(FB); }
  const f = path.join(APP, u.replace(/\/$/, '/index.html'));
  if (!f.startsWith(APP) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  let b = fs.readFileSync(f);
  if (f.endsWith('index.html')) b = String(b).replace('boot();\n})();', 'window.__t = { S };\nboot();\n})();');
  res.writeHead(200, { 'Content-Type': TIPOS[path.extname(f)] || 'application/octet-stream' }); res.end(b);
});
const falhas = []; let ok = 0;
const confere = (nome, cond, extra = '') => { if (cond) { ok++; console.log('  ok   ' + nome); } else { falhas.push(nome); console.log('  FALHOU ' + nome + (extra ? ' -> ' + extra : '')); } };

(async () => {
  await new Promise(r => srv.listen(0, r));
  const url = `http://localhost:${srv.address().port}/`;
  const b = await chromium.launch(), erros = [];
  const p = await (await b.newContext({ viewport: { width: 1180, height: 820 } })).newPage();
  p.on('pageerror', e => erros.push(e.message));
  // abre o app na banda pedida e devolve o que a tela mostra
  const abre = async banda => {
    await p.evaluate(banda => localStorage.setItem('teste:banda', banda), banda);
    await p.reload(); await p.waitForFunction(() => window.__t && window.__t.S.db, null, { timeout: 15000 }); await p.waitForTimeout(500);
    return p.evaluate(() => ({
      aba: window.__t.S.layer, podeEditar: window.__t.S.canWrite, musico: document.body.classList.contains('musician'),
      apertado: document.querySelector('.layers button[aria-pressed="true"]')?.dataset.layer,
      papel: document.querySelector('#homeRole b')?.textContent,
      aviso: (() => { const t = document.querySelector('.toast'); return t && !t.hidden ? t.textContent : ''; })(),
    }));
  };
  await p.goto(url);
  // como era antes: o aparelho lembrava "Banda toda" para todas as bandas
  await p.evaluate(() => { localStorage.clear(); localStorage.setItem('estante:layer', JSON.stringify('common')); });

  console.log('Banda A (dono)');
  let a = await abre('A');
  confere('abre como dono da banda', a.papel === 'dono da banda' && a.podeEditar && !a.musico, JSON.stringify(a));
  confere('dono começa em "Banda toda"', a.aba === 'common' && a.apertado === 'common', JSON.stringify(a));

  console.log('Banda B (músico), a mesma pessoa');
  let bb = await abre('B');
  confere('abre como músico', bb.papel === 'músico' && !bb.podeEditar && bb.musico, JSON.stringify(bb));
  confere('músico começa em "Só eu", mesmo vindo da banda onde é dono', bb.aba === 'mine' && bb.apertado === 'mine', JSON.stringify(bb));
  confere('sem o aviso "Só o dono e os editores mexem aqui" ao abrir', !bb.aviso, bb.aviso);
  // o músico olha a aba "Banda toda" de propósito: aí o aviso aparece, e a escolha fica só nesta banda
  await p.evaluate(() => document.querySelector('.layers button[data-layer="common"]').click()); await p.waitForTimeout(200);
  confere('ao tocar em "Banda toda" o músico vê o aviso', /Só o dono e os editores mexem aqui/.test(await p.$eval('.toast', t => t.textContent)));

  console.log('Volta para a banda A e depois a B');
  await p.evaluate(() => localStorage.setItem('estante:layer:A', JSON.stringify('mine')));   // na A, o dono tinha escolhido "Só eu"
  a = await abre('A');
  confere('na A volta a aba que o dono escolheu na A ("Só eu")', a.aba === 'mine' && a.podeEditar, JSON.stringify(a));
  bb = await abre('B');
  confere('na B volta a aba que ele escolheu na B ("Banda toda")', bb.aba === 'common' && !bb.podeEditar, JSON.stringify(bb));
  confere('mesmo assim, ao abrir, sem aviso por cima', !bb.aviso, bb.aviso);
  const chaves = await p.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('estante:layer')).sort());
  confere('cada banda tem a sua aba guardada', JSON.stringify(chaves) === JSON.stringify(['estante:layer', 'estante:layer:A', 'estante:layer:B']), JSON.stringify(chaves));
  confere('sem erros de JavaScript', !erros.length, erros.join(' | '));
  await b.close(); srv.close();
  console.log(`\n${ok} ok, ${falhas.length} falharam`); process.exit(falhas.length ? 1 : 0);
})();
