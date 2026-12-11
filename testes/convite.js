// Teste do convite (rápido, sem Firebase): aba Banda › "+ Convidar alguém": escolher Tocar ou Tocar e editar e "Copiar convite"
// copia uma mensagem pronta com o nome da banda, quem convidou e o link. (O convite com código de acesso, para testar o app
// com outra banda, fica no painel de admin: testes/admin.js.)
//   node testes/convite.js            (FOTOS=pasta para salvar um print)
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');

const APP = path.join(__dirname, '..', 'app');
const TIPOS = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/json', '.wasm': 'application/wasm' };
const srv = http.createServer((req, res) => {
  const f = path.join(APP, decodeURIComponent(req.url.split('?')[0]).replace(/\/$/, '/index.html'));
  if (!f.startsWith(APP) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  let b = fs.readFileSync(f);
  if (f.endsWith('index.html')) b = String(b).replace('boot();\n})();', 'window.__t = { Band, S };\nboot();\n})();');
  res.writeHead(200, { 'Content-Type': TIPOS[path.extname(f)] || 'application/octet-stream' }); res.end(b);
});
const falhas = []; let ok = 0;
const confere = (nome, cond, extra = '') => { if (cond) { ok++; console.log('  ok   ' + nome); } else { falhas.push(nome); console.log('  FALHOU ' + nome + (extra ? ' -> ' + extra : '')); } };

(async () => {
  await new Promise(r => srv.listen(0, r));
  const url = `http://localhost:${srv.address().port}/`;
  const b = await chromium.launch(), erros = [];
  const ctx = await b.newContext({ viewport: { width: 1180, height: 820 }, permissions: ['clipboard-read', 'clipboard-write'] });
  const p = await ctx.newPage(); p.on('pageerror', e => erros.push(e.stack));
  await p.goto(url); await p.waitForFunction(() => window.__t, null, { timeout: 15000 });
  const abre = async user => { erros.length = 0;
    await p.evaluate(user => {
      document.querySelectorAll('.modal,.scrim,.gate,.folha').forEach(x => x.remove());
      const v = async x => x;
      window.SALVE = Object.assign(window.SALVE || {}, {
        ctx: () => ({ band: 'b', show: 's', role: 'dono', bandName: 'Poesia Acústica', user, order: [] }),
        listShows: () => v([]), myBands: () => v([]), members: () => v([]), teamState: () => v({}),
        makeInvite: tipo => v(`https://salvetheapp-3cceb.web.app/?convite=${tipo}123`),
        signupState: () => v({ admin: true, open: false }),
      });
      window.__t.S.db = { collection: () => ({ doc: () => ({ get: async () => ({ exists: false, data: () => ({}) }) }) }) };
      window.__t.Band.open();
    }, user);
    await p.waitForSelector('#bConvidar'); await p.click('#bConvidar'); await p.waitForSelector('#bInvCopiar'); await p.waitForTimeout(300);
  };
  const copia = async (tipo) => { await p.evaluate(() => navigator.clipboard.writeText('')); await p.click(`.folha [data-tipo="${tipo}"]`); await p.click('#bInvCopiar'); await p.waitForTimeout(300); return p.evaluate(() => navigator.clipboard.readText()); };

  await abre({ uid: 'u', displayName: 'Lucas Malak', email: 'x@y.com' });
  confere('a aba Banda tem "+ Convidar alguém" e a folha pergunta o que a pessoa vai fazer', await p.isVisible('.folha [data-tipo="musico"]') && await p.isVisible('.folha [data-tipo="editor"]'));
  let t = await copia('musico');
  confere('músico: mensagem com banda, quem convidou e o link', t.startsWith('Olá! Você foi convidado para a banda Poesia Acústica por Lucas Malak.') && t.includes('https://salvetheapp-3cceb.web.app/?convite=musico123') && !t.includes('editor'), t);
  confere('o link aparece na caixinha, com o aviso de pronto', await p.$eval('#bInvLink', e => e.value) === 'https://salvetheapp-3cceb.web.app/?convite=musico123' && await p.isVisible('#bInvPronto'));
  if (process.env.FOTOS) { fs.mkdirSync(process.env.FOTOS, { recursive: true }); await p.screenshot({ path: path.join(process.env.FOTOS, 'convite.png') }); }
  t = await copia('editor');
  confere('Tocar e editar: diz que é como editor', t.includes('por Lucas Malak, como editor.') && t.includes('convite=editor123'), t);

  await abre({ uid: 'u', email: 'malak@exemplo.com' });
  t = await copia('musico');
  confere('sem nome na conta usa o começo do e-mail', t.includes('por malak.'), t);
  confere('sem erros de JavaScript', !erros.length, erros.join(' | '));
  await b.close(); srv.close();
  console.log(`\n${ok} ok, ${falhas.length} falharam`); process.exit(falhas.length ? 1 : 0);
})();
