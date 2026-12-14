// Teste das ideias do reel "termos de web design" (dez/2026), rápido e sem Firebase:
//  - prévia do link (Open Graph) no index.html e no beta.html, com a imagem og.png 1200x630;
//  - favicon também no painel de admin e na Equipe do Salve; o nome da aba diz a música aberta;
//  - link direto para uma música (?musica=banda.show.música): abre a música, troca de show/banda uma vez só, avisa quem
//    não é da banda; "Copiar link desta música" no ⋯ da música (aba Show) e no ⋯ da partitura;
//  - puxar para atualizar nas abas (nunca na partitura).
//   node testes/link_puxar.js            (FOTOS=pasta para salvar prints)
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');

const APP = path.join(__dirname, '..', 'app');
const TIPOS = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/json', '.wasm': 'application/wasm' };
const srv = http.createServer((req, res) => {
  const f = path.join(APP, decodeURIComponent(req.url.split('?')[0]).replace(/\/$/, '/index.html'));
  if (!f.startsWith(APP) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  let b = fs.readFileSync(f);
  if (f.endsWith('index.html')) b = String(b).replace('boot();\n})();', 'window.__t = { Band, S, setSongs, LinkMusica, Home, Nova, Puxar, Folha };\nboot();\n})();');
  res.writeHead(200, { 'Content-Type': TIPOS[path.extname(f)] || 'application/octet-stream' }); res.end(b);
});
const falhas = []; let ok = 0;
const confere = (nome, cond, extra = '') => { if (cond) { ok++; console.log('  ok   ' + nome); } else { falhas.push(nome); console.log('  FALHOU ' + nome + (extra ? ' -> ' + extra : '')); } };
const FOTOS = process.env.FOTOS; if (FOTOS) fs.mkdirSync(FOTOS, { recursive: true });

const SONGS = [{ id: 'ceu-azul', title: 'Céu Azul', order: 1, parts: [] }, { id: 'teu-popo', title: 'Teu Popô', order: 2, parts: [] }, { id: 'paris', title: 'Paris', order: 3, parts: [] }];

(async () => {
  await new Promise(r => srv.listen(0, r));
  const url = `http://localhost:${srv.address().port}/`;
  const b = await chromium.launch(), erros = [];

  // 1) prévia do link e favicon: no <head> de verdade (os robôs do WhatsApp e do Instagram leem o começo do arquivo)
  const idx = fs.readFileSync(path.join(APP, 'index.html'), 'utf8'), head = idx.slice(0, idx.indexOf('</head>'));
  const tem = (h, k, v) => h.includes(`property="${k}" content="${v}"`) || h.includes(`name="${k}" content="${v}"`);
  confere('index.html: og:title, og:description, og:image 1200x630 e twitter:card dentro do <head>',
    tem(head, 'og:title', 'salvetheapp') && /og:description" content="[^"]{20,}/.test(head) && tem(head, 'og:image', 'https://salvetheapp.com.br/og.png?v=1')
    && tem(head, 'og:image:width', '1200') && tem(head, 'og:image:height', '630') && tem(head, 'twitter:card', 'summary_large_image') && head.length < 4000);
  const beta = fs.readFileSync(path.join(APP, 'beta.html'), 'utf8');
  confere('beta.html: a prévia usa a imagem grande (não o ícone)', tem(beta, 'og:image', 'https://salvetheapp.com.br/og.png?v=1') && !beta.includes('og:image" content="https://salvetheapp.com.br/icon-512'));
  const png = fs.readFileSync(path.join(APP, 'og.png'));
  confere('og.png é PNG de 1200x630 e leve (< 300 KB, o limite do WhatsApp)', png.readUInt32BE(16) === 1200 && png.readUInt32BE(20) === 630 && png.length < 300e3);
  for (const f of ['admin.html', 'equipe.html']) confere(`${f} tem favicon`, fs.readFileSync(path.join(APP, f), 'utf8').includes('<link rel="icon" href="icon-192.png?v=2">'));

  // 2) link direto para uma música
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, permissions: ['clipboard-read', 'clipboard-write'] });
  const p = await ctx.newPage(); p.on('pageerror', e => erros.push(e.stack));
  const monta = async (band = 'b', show = 's', bandas = [{ id: 'b' }]) => p.evaluate(({ band, show, bandas, SONGS }) => {
    document.querySelectorAll('.modal,.scrim,.gate,.folha').forEach(x => x.remove());
    window.__troca = null;
    window.SALVE = Object.assign(window.SALVE || {}, {
      ctx: () => ({ band, show, showName: 'Turnê 10 Anos', role: 'dono', bandName: 'Poesia Acústica', user: { uid: 'u' }, order: SONGS.map(s => s.id) }),
      myBands: async () => bandas, listShows: async () => [], members: async () => [], teamState: async () => ({}),
      switchTo: (b, s) => { window.__troca = [b, s]; },
    });
    const t = window.__t; t.S.songId = null; dispatchEvent(new CustomEvent('salve:show')); t.Home.show(); t.setSongs(SONGS.map(s => ({ ...s })));
  }, { band, show, bandas, SONGS });
  const estado = () => p.evaluate(() => ({ url: location.search, song: window.__t.S.songId, home: window.__t.Home.isOpen(), title: document.title,
    pend: sessionStorage.getItem('salve:musica'), troca: window.__troca, toast: (document.querySelector('.toast:not([hidden])') || {}).textContent || '' }));

  await p.goto(url + '?musica=b.s.teu-popo'); await p.waitForFunction(() => window.__t, null, { timeout: 15000 });
  let e = await estado();
  confere('o ?musica= sai do endereço e fica guardado neste aparelho', e.url === '' && /teu-popo/.test(e.pend || ''), JSON.stringify(e));
  await monta(); await p.waitForTimeout(200); e = await estado();
  confere('mesma banda e show: abre direto em Teu Popô e o pedido some', e.song === 'teu-popo' && !e.home && !e.pend, JSON.stringify(e));
  confere('o nome da aba diz a música aberta', e.title === 'Teu Popô · salvetheapp', e.title);
  await p.evaluate(() => window.__t.Home.show()); e = await estado();
  confere('voltando ao show, a aba diz o show', e.title === 'Turnê 10 Anos · salvetheapp', e.title);

  await p.goto(url + '?musica=b.s2.paris'); await p.waitForFunction(() => window.__t);
  await monta(); await p.waitForTimeout(200); e = await estado();
  confere('outro show da mesma banda: troca de show uma vez (sem abrir a música errada)', JSON.stringify(e.troca) === '["b","s2"]' && /"trocou":true/.test(e.pend || '') && e.song !== 'paris', JSON.stringify(e));
  await p.reload(); await p.waitForFunction(() => window.__t);   // a troca recarrega o app
  await monta('b', 's'); await p.waitForTimeout(200); e = await estado();   // depois da troca o show pedido não existia: o app abriu o primeiro
  confere('se o show não existe mais, não fica trocando: avisa e para', e.troca === null && !e.pend && /não existe mais/.test(e.toast), JSON.stringify(e));

  await p.goto(url + '?musica=b2.s9.paris'); await p.waitForFunction(() => window.__t);
  await monta('b', 's', [{ id: 'b' }, { id: 'b2' }]); await p.waitForTimeout(200); e = await estado();
  confere('outra banda da pessoa: troca para a banda e o show do link', JSON.stringify(e.troca) === '["b2","s9"]', JSON.stringify(e));
  await p.reload(); await p.waitForFunction(() => window.__t);
  await monta('b2', 's9', [{ id: 'b' }, { id: 'b2' }]); await p.waitForTimeout(200); e = await estado();
  confere('depois da troca, cai na música', e.song === 'paris' && !e.home && !e.pend, JSON.stringify(e));

  await p.goto(url + '?musica=zz.s.paris'); await p.waitForFunction(() => window.__t);
  await monta(); await p.waitForTimeout(200); e = await estado();
  confere('banda de que a pessoa não é: avisa, não troca e esquece o pedido', e.troca === null && !e.pend && /não está na banda/.test(e.toast), JSON.stringify(e));

  await p.goto(url + '?musica=b.s.nao-tem'); await p.waitForFunction(() => window.__t);
  await monta(); await p.waitForTimeout(200); e = await estado();
  confere('música que não está no show: avisa e fica na tela inicial', e.home && !e.pend && /não está neste show/.test(e.toast), JSON.stringify(e));

  await p.goto(url + '?musica=b.s.paris'); await p.waitForFunction(() => window.__t);
  await p.evaluate(() => { window.__t.S.regendo = true; }); await monta(); await p.waitForTimeout(200); e = await estado();
  confere('regendo (ou tocando, ou Ensaio): o link não troca a música de ninguém, só avisa', e.song !== 'paris' && !e.pend && /não atrapalhar/.test(e.toast), JSON.stringify(e));
  await p.evaluate(() => { window.__t.S.regendo = false; });

  // 3) copiar o link: no ⋯ da música (aba Show) e no ⋯ da partitura
  await p.goto(url); await p.waitForFunction(() => window.__t); await monta(); await p.waitForTimeout(200);
  await p.evaluate(() => navigator.clipboard.writeText(''));
  await p.evaluate(() => window.__t.Nova.menuMusica({ id: 'teu-popo', title: 'Teu Popô' }));
  await p.waitForSelector('.folha .mi'); await p.waitForTimeout(250);
  if (FOTOS) await p.screenshot({ path: path.join(FOTOS, 'celular-1-menu-musica.png') });
  const item = p.locator('.folha .mi', { hasText: 'Copiar link desta música' });
  confere('o ⋯ da música tem "Copiar link desta música"', await item.count() === 1);
  await item.click(); await p.waitForTimeout(250);
  let clip = await p.evaluate(() => navigator.clipboard.readText());
  confere('copia o nome, o show e o link que abre direto nela', clip === `Teu Popô (Turnê 10 Anos) no salvetheapp:\n${url}?musica=b.s.teu-popo`, clip);
  if (FOTOS) await p.screenshot({ path: path.join(FOTOS, 'celular-2-link-copiado.png') });
  confere('o ⋯ da partitura também tem o botão', await p.evaluate(() => { const x = document.querySelector('#linkTool'); return !!x && !x.hidden && !!x.closest('.ngrupo'); }));
  await p.evaluate(() => { window.__t.Home.open('paris'); navigator.clipboard.writeText(''); });
  await p.evaluate(() => document.querySelector('#linkTool').click()); await p.waitForTimeout(250);
  clip = await p.evaluate(() => navigator.clipboard.readText());
  confere('na partitura, copia o link da música aberta', clip.endsWith('?musica=b.s.paris'), clip);

  // 4) puxar para atualizar
  const puxa = (dy, solta = true) => p.evaluate(({ dy, solta }) => {
    // a tela de entrar e o aviso do Firebase de verdade (aqui ninguém está logado): com eles abertos o puxar não age
    document.querySelectorAll('.gate,.modal.novidade,.scrim').forEach(x => x.remove());
    const h = document.querySelector('#home'), T = y => new Touch({ identifier: 1, target: h, clientX: 200, clientY: y });
    h.dispatchEvent(new TouchEvent('touchstart', { touches: [T(100)], changedTouches: [T(100)], bubbles: true }));
    for (let y = 100; y <= 100 + dy; y += 20) h.dispatchEvent(new TouchEvent('touchmove', { touches: [T(y)], changedTouches: [T(y)], bubbles: true }));
    if (solta) h.dispatchEvent(new TouchEvent('touchend', { touches: [], changedTouches: [T(100 + dy)], bubbles: true }));
  }, { dy, solta });
  const ind = () => p.evaluate(() => { const x = document.querySelector('.puxar'); return { on: x.classList.contains('on'), t: x.textContent }; });
  await p.evaluate(() => { window.__t.Home.show(); window.__versaoNova = async () => false; window.__render = 0; const r = window.__t.Home.render; window.__t.Home.render = () => { window.__render++; r(); }; });
  await puxa(200, false); await p.waitForTimeout(50);
  let i = await ind();
  confere('puxando na aba Show aparece "Solte para atualizar"', i.on && i.t === 'Solte para atualizar', JSON.stringify(i));
  if (FOTOS) await p.screenshot({ path: path.join(FOTOS, 'celular-3-puxar.png') });
  await p.evaluate(() => { const h = document.querySelector('#home'), T = new Touch({ identifier: 1, target: h, clientX: 200, clientY: 300 }); h.dispatchEvent(new TouchEvent('touchend', { touches: [], changedTouches: [T], bubbles: true })); });
  await p.waitForTimeout(700); i = await ind();
  confere('soltando: lê a lista de novo e diz "Tudo em dia"', i.t === 'Tudo em dia' && await p.evaluate(() => window.__render) >= 1, JSON.stringify(i));
  if (FOTOS) await p.screenshot({ path: path.join(FOTOS, 'celular-4-tudo-em-dia.png') });
  await p.waitForTimeout(1000);
  confere('depois a pílula some', !(await ind()).on);
  await puxa(60); await p.waitForTimeout(100);
  confere('puxão curto não atualiza', await p.evaluate(() => window.__render) === 1 && !(await ind()).on);
  await p.evaluate(() => { window.__versaoNova = async () => true; window.__playerTocando = () => true; });
  await puxa(200); await p.waitForTimeout(800);
  confere('versão nova com a música tocando: não recarrega no meio', (await ind()).t === 'Versão nova: abre quando a música parar' && await p.evaluate(() => !!window.__t));
  await p.waitForTimeout(1000);
  await p.evaluate(() => { window.__versaoNova = async () => false; window.__playerTocando = () => false; window.__t.Nova.aba('banda'); window.__b = 0; const r = window.__t.Band.render; window.__t.Band.render = () => { window.__b++; r(); }; });
  await puxa(200); await p.waitForTimeout(800);
  confere('na aba Banda, atualiza a banda', await p.evaluate(() => window.__b) === 1);
  await p.waitForTimeout(1000);
  await p.evaluate(() => { window.__t.Home.open('ceu-azul'); window.__render = 0; });
  await puxa(200); await p.waitForTimeout(800);
  confere('na partitura nunca puxa (a página não se mexe)', !(await ind()).on && await p.evaluate(() => window.__render) === 0);
  await p.evaluate(() => { window.__t.Home.show(); window.__t.Nova.menuMusica({ id: 'paris', title: 'Paris' }); window.__render = 0; });
  await p.waitForTimeout(200); await puxa(200); await p.waitForTimeout(800);
  confere('com uma folha aberta não puxa', await p.evaluate(() => window.__render) === 0);
  confere('a página não recarrega sozinha ao puxar (overscroll contido)', await p.evaluate(() => getComputedStyle(document.querySelector('#home')).overscrollBehaviorY) === 'contain');

  confere('sem erros de JavaScript', !erros.length, erros.join(' | '));
  await b.close(); srv.close();
  console.log(`\n${ok} ok, ${falhas.length} falharam`); process.exit(falhas.length ? 1 : 0);
})();
