// Teste da interface nova (rápido, sem Firebase): três abas embaixo (Show, Banda, Você), a música em tela toda com
// cinco botões embaixo (anterior, Anotar, Ouvir, ⋯, próxima) e os "três pontinhos" (⋯) que guardam todas as ferramentas.
// Confere no iPad deitado e no celular: abas, ⋯ de cada música, sino dos avisos (Ok e Ensaio), parte no alto,
// anterior/próxima, Ouvir, Tela cheia, tema claro e que nada fica pequeno demais ou fora da tela.
//   node testes/nova.js            (FOTOS=pasta para salvar prints)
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
    // sem os avisos reais do salvetheapp (comunicados) abrindo no meio do teste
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
// the app shows the real broadcasts ("o app já voltou") when it opens; their window is not what this test looks at
const semAvisoGeral = p => p.addInitScript(() => document.addEventListener('DOMContentLoaded', () => {
  const st = document.createElement('style'); st.textContent = '.novidade { display: none !important; }'; document.head.append(st); }));
const foto = async (p, nome) => { if (FOTOS) await p.screenshot({ path: path.join(FOTOS, nome + '.png') }); };
const caixa = (p, sel) => p.$eval(sel, e => { const r = e.getBoundingClientRect(); return { x: Math.round(r.x), w: Math.round(r.width), vis: getComputedStyle(e).visibility }; });

const visivel = (p, sel) => p.$eval(sel, e => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.display !== 'none' && s.visibility !== 'hidden' && !e.closest('[hidden]'); }).catch(() => false);
const naTela = (p, sel) => p.$$eval(sel, xs => xs.filter(e => e.getClientRects().length).every(e => { const r = e.getBoundingClientRect(); return r.left >= -1 && r.right <= innerWidth + 1 && r.height >= 44 && r.width >= 44; }));
const casa = p => p.evaluate(() => document.body.classList.contains('at-home') && !document.querySelector('#home').hidden);

(async () => {
  await new Promise(r => srv.listen(0, r));
  const url = `http://localhost:${srv.address().port}/`;
  const b = await chromium.launch();
  const erros = [];
  for (const [disp, vp] of [['ipad', { viewport: { width: 1180, height: 820 } }], ['celular', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }]]) {
    console.log(disp === 'ipad' ? 'iPad deitado' : 'Celular');
    const ctx = await b.newContext({ ...vp, colorScheme: 'dark' }); const p = await ctx.newPage(); p.on('pageerror', e => erros.push(e.message));
    p.on('dialog', d => d.dismiss());
    await p.goto(url); await p.waitForFunction(() => window.__t, null, { timeout: 15000 }); await banda(p);
    const W = vp.viewport.width;

    // a música: partitura com a tela toda, sem laterais
    confere('a partitura usa a largura toda (sem laterais)', (await caixa(p, '#stage')).w === W && !(await visivel(p, '#sideL')) && !(await visivel(p, '#sideLBtn')));
    confere('embaixo: anterior, Anotar, Ouvir, ⋯ e próxima', await visivel(p, '#dock') && await p.$$eval('#dock > button', xs => xs.map(x => x.id).join()) === 'prevBtn,dockAnotar,dockOuvir,dockMais,nextBtn');
    confere('os botões de baixo cabem na tela e têm 44 px', await naTela(p, '#dock > button'));
    confere('os botões do alto têm 44 px', await naTela(p, '.top button'));
    confere('no alto: voltar, a música, a parte e o ⋯', await visivel(p, '#voltarBtn') && await visivel(p, '#song') && await visivel(p, '#parteBtn') && await visivel(p, '#sideRBtn'));
    confere('a parte aberta aparece no alto', (await p.textContent('#parteNome')) === 'Trompete');
    confere('primeira música: "anterior" desligado, "próxima" é Teu Popô', await p.$eval('#prevBtn', e => e.disabled) && /Teu Popô/.test(await p.getAttribute('#nextBtn', 'aria-label')));
    await foto(p, disp + '-1-musica');
    await p.click('#nextBtn'); await p.waitForTimeout(400);
    confere('"próxima" abre Teu Popô', await p.$eval('#song', e => e.value) === 'popo' && /Céu Azul/.test(await p.getAttribute('#prevBtn', 'aria-label')));
    await p.click('#prevBtn'); await p.waitForTimeout(400);
    confere('"anterior" volta para Céu Azul', await p.$eval('#song', e => e.value) === 'ceu');

    // a parte
    await p.click('#parteBtn'); await p.waitForSelector('.folha');
    confere('tocar na parte abre "Qual parte?" com as 4 partes', /Qual parte/.test(await p.textContent('.folha h3')) && await p.$$eval('.folha #sideParts .chip', x => x.length) >= 4, await p.$$eval('.folha #sideParts .chip', x => x.map(e => e.textContent).join('|')));
    await foto(p, disp + '-2-parte');
    await p.click('.folha #sideParts .chip:has-text("Trombone")'); await p.waitForTimeout(400);
    confere('escolher a parte abre a parte e fecha a folha', await p.evaluate(() => window.__t.panes[0].part) === 'trombone' && !(await p.$('.folha')) && (await p.textContent('#parteNome')) === 'Trombone');
    confere('a lista das partes volta para o lugar guardado', await p.$eval('#sideParts', e => !!e.closest('#guardados')));

    // o ⋯ da música: todas as ferramentas, por grupo
    await p.click('#dockMais'); await p.waitForTimeout(500);
    confere('o ⋯ abre as ferramentas da música', await p.evaluate(() => document.body.classList.contains('abreR')) && await visivel(p, '#sideR'));
    confere('Regente diz "seguindo" (e "regendo" quando rege)', await p.evaluate(() => { const b = document.querySelector('#regBtn'), was = [b.hidden, b.getAttribute('aria-pressed'), b.className]; b.hidden = false; b.setAttribute('aria-pressed', 'true'); b.classList.remove('live');
      const a = getComputedStyle(b, '::after').content; b.classList.add('live'); const c = getComputedStyle(b, '::after').content; b.hidden = was[0]; b.setAttribute('aria-pressed', was[1]); b.className = was[2]; return a === '"seguindo"' && c === '"regendo"'; }));
    confere('o título diz a música e a parte', (await p.textContent('#sideR .side-title')) === 'Céu Azul · Trombone');
    const grupos = await p.$$eval('#sideR .ngrupo', gs => gs.filter(g => !g.hidden).map(g => g.querySelector('.side-h').textContent));
    confere('grupos Tocar, Mudar a partitura, Ver (e Ajuda)', grupos.slice(0, 3).join('|') === 'Tocar|Mudar a partitura|Ver', grupos.join('|'));
    confere('nenhuma ferramenta sumiu', await p.evaluate(() => ['#playerBtn', '#annotTile', '#logicBtn', '#editScoreBtn', '#caioBtn', '#splitBtn', '#readBtn', '#notesBtn', '#versBtn']
      .every(id => { const e = document.querySelector(id); return e && e.closest('#sideR .ngrupo'); })));
    confere('tocar em cada ferramenta acerta a própria ferramenta', await p.evaluate(async () => { await Promise.all(document.getAnimations().filter(a => a.effect && a.effect.getComputedTiming().iterations !== Infinity).map(a => Promise.race([a.finished.catch(() => {}), new Promise(r => setTimeout(r, 1500))]))); return [...document.querySelectorAll('#sideR .ngrupo .iconbtn')].filter(e => e.getClientRects().length).every(e => {
      e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return [0.15, 0.5, 0.85].every(f => { const t = document.elementFromPoint(r.left + r.width * f, r.top + r.height / 2); return t && (t === e || e.contains(t)); }); }); }));
    confere('as ferramentas cabem na tela e têm 44 px', await naTela(p, '#sideR .ngrupo .iconbtn'));
    await foto(p, disp + '-3-ferramentas');
    await p.click('#playerBtn'); await p.waitForTimeout(500);
    confere('Ouvir fecha o ⋯ e mostra o player em cima da partitura', !(await p.evaluate(() => document.body.classList.contains('abreR'))) && await visivel(p, '#player') && await p.$eval('#player', e => !!e.closest('.center')));
    confere('o Ouvir de baixo fica aceso', (await p.getAttribute('#dockOuvir', 'aria-pressed')) === 'true');
    await foto(p, disp + '-4-ouvir');
    await p.click('#dockOuvir'); await p.waitForTimeout(300);
    confere('tocar de novo em Ouvir fecha o player', (await p.getAttribute('#dockOuvir', 'aria-pressed')) !== 'true');
    await p.click('#dockMais'); await p.waitForTimeout(400); await p.click('#readBtn'); await p.waitForTimeout(500);
    confere('Tela cheia esconde o alto e os botões de baixo', !(await visivel(p, '.top')) && !(await visivel(p, '#dock')) && (await caixa(p, '#stage')).w === W);
    await p.keyboard.press('Escape'); await p.waitForTimeout(400);
    if (await p.evaluate(() => document.body.classList.contains('reading'))) await p.evaluate(() => document.querySelector('#readBtn').click());
    await p.waitForTimeout(300);
    confere('sair da tela cheia traz o alto e os botões de volta', await visivel(p, '.top') && await visivel(p, '#dock'));

    // voltar: a aba Show
    await p.click('#voltarBtn'); await p.waitForTimeout(500);
    confere('"voltar" abre a aba Show', await casa(p) && await visivel(p, '#tabbar') && (await p.getAttribute('#tabbar [data-aba="show"]', 'aria-current')) === 'page');
    confere('o alto da aba Show não fica por cima da setlist', await p.evaluate(() => { const h = document.querySelector('#home .hero').getBoundingClientRect(), w = document.querySelector('#home .setwrap').getBoundingClientRect();
      return innerWidth >= 860 ? true : h.bottom <= w.top + 1 && [...document.querySelectorAll('#home .hero > *')].every(e => e.getBoundingClientRect().bottom <= w.top + 1); }));
    confere('nada solto por cima da tela inicial (tema e Instalar não flutuam)', await p.evaluate(() => { document.body.classList.add('pode-instalar'); const r = ['#instalarBtn', '#temaBtn'].every(id => getComputedStyle(document.querySelector(id)).display === 'none') && getComputedStyle(document.querySelector('#instalarHome')).position === 'static'; document.body.classList.remove('pode-instalar'); return r; }));
    confere('a setlist tem as 6 músicas, cada uma com ⋯', await p.$$eval('#setlist li .songdots', x => x.length) === 6);
    confere('as abas cabem na tela e têm 44 px', await naTela(p, '#tabbar button'));
    confere('nada das ferramentas aparece por cima da tela inicial', !(await visivel(p, '#dock')) && !(await visivel(p, '#readBtn')));
    const sino = await p.textContent('#sinoN');
    confere('o sino mostra 3 avisos (Malak, Mestrinho, proposta)', sino === '3', sino);
    await foto(p, disp + '-5-aba-show');
    await p.click('#setlist li:nth-child(4) .songdots'); await p.waitForSelector('.folha .fmenu');
    const itens = await p.$$eval('.folha .fmenu .mi span', xs => xs.map(x => x.textContent));
    confere('o ⋯ da música tem Abrir, Ouvir, Anotar, Editar, Notas, Versões', ['Abrir', 'Ouvir', 'Anotar', 'Editar', 'Notas do ensaio', 'Versões antigas'].every(t => itens.includes(t)), itens.join('|'));
    confere('a folha tem o nome da música', (await p.textContent('.folha h3')) === 'Paris');
    confere('os itens da folha cabem na tela e têm 44 px', await naTela(p, '.folha .mi, .folha .fx:not(.vazio)'));
    await foto(p, disp + '-6-mais-da-musica');
    await p.click('.folha .mi:has-text("Ouvir")'); await p.waitForTimeout(600);
    confere('"Ouvir" do ⋯ abre Paris já com o player', !(await casa(p)) && await p.$eval('#song', e => e.value) === 'paris' && (await p.getAttribute('#dockOuvir', 'aria-pressed')) === 'true');
    await p.click('#dockOuvir'); await p.waitForTimeout(200);

    // o sino
    await p.click('#voltarBtn'); await p.waitForTimeout(400);
    await p.click('#sinoBtn'); await p.waitForSelector('.folha .favisos');
    let av = await p.$$eval('.folha #avisosList .aviso', x => x.map(e => e.textContent));
    confere('o sino abre os avisos do Malak, do Mestrinho e da proposta', av.length === 3 && av.some(t => /Malak.*Era uma Vez.*pronto/.test(t)) && av.some(t => /Mestrinho.*Paris.*40%/.test(t)) && av.some(t => /proposta/.test(t)), JSON.stringify(av));
    await foto(p, disp + '-7-sino');
    await p.click('.folha #avisosList .aviso:has-text("Malak") .ok'); await p.waitForTimeout(400);
    confere('"Ok" tira o aviso e o sino conta 2', await p.$$eval('.folha #avisosList .aviso', x => x.length) === 2 && (await p.textContent('#sinoN')) === '2');
    await p.click('.folha #ensaioBtn'); await p.waitForTimeout(1300);
    confere('Ensaio guarda os avisos e mostra só o número', await p.$$eval('.folha #avisosList .aviso', x => x.length) === 0 && await p.$eval('#ensaioBadge', e => !e.hidden && e.textContent === '2'));
    confere('com o Ensaio ligado, a lua no lugar do sino, com os 2 guardados', await p.$eval('#sinoBtn', e => e.classList.contains('ens') && /Ensaio ligado, 2 avisos guardados/.test(e.getAttribute('aria-label'))) && (await p.textContent('#sinoN')) === '2');
    confere('e o ⋯ da partitura mostra o Ensaio ligado', await p.$eval('#ensaioTool', e => e.getAttribute('aria-pressed') === 'true'));
    await p.click('.folha #ensaioBtn'); await p.waitForTimeout(1300);
    confere('desligar o Ensaio traz os avisos de volta', await p.$$eval('.folha #avisosList .aviso', x => x.length) === 2);
    await p.click('.folha .fx:not(.vazio)'); await p.waitForTimeout(200);
    confere('fechar a folha guarda os avisos de volta', !(await p.$('.folha')) && await p.$eval('#avisos', e => !!e.closest('#guardados')));

    // aba Você: tema e o resto
    await p.click('#tabbar [data-aba="voce"]'); await p.waitForTimeout(300);
    confere('aba Você: tema, sugerir', await visivel(p, '#tabVoce #temaSide') && await visivel(p, '#tabVoce #sugerirSide'));
    confere('aba Você: tocar em cada linha acerta a própria linha', await p.evaluate(async () => { await Promise.all(document.getAnimations().filter(a => a.effect && a.effect.getComputedTiming().iterations !== Infinity).map(a => Promise.race([a.finished.catch(() => {}), new Promise(r => setTimeout(r, 1500))]))); return [...document.querySelectorAll('#tabVoce .bt-menu > *')].filter(e => e.getClientRects().length).every(e => {
      e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return [0.15, 0.5, 0.85].every(f => { const t = document.elementFromPoint(r.left + r.width * f, r.top + r.height / 2); return t && (t === e || e.contains(t)); }); }); }));
    confere('aba Você: tudo cabe na tela e tem 44 px', await naTela(p, '#tabVoce button, #tabVoce a'));
    await foto(p, disp + '-8-aba-voce');
    await p.click('#temaSide');
    confere('o tema claro liga pela aba Você', await p.evaluate(() => document.documentElement.dataset.theme === 'light'));
    await foto(p, disp + '-9-claro');
    await p.click('#temaSide');
    confere('e volta para o escuro', await p.evaluate(() => !document.documentElement.dataset.theme));
    confere('na tela inicial o botão solto do tema não aparece (ficou na aba Você)', !(await visivel(p, '#temaBtn')));
    await p.click('#tabbar [data-aba="show"]'); await p.click('#tabbar [data-aba="banda"]'); await p.click('#tabbar [data-aba="voce"]'); await p.waitForTimeout(200);
    confere('voltar à aba Você de novo: tema e sugerir continuam lá', await visivel(p, '#tabVoce #temaSide') && await visivel(p, '#tabVoce #sugerirSide') && !/null/.test(await p.textContent('#tabVoce')));
    await p.click('#tabbar [data-aba="show"]'); await p.waitForTimeout(200);
    confere('aba Show de volta', await visivel(p, '#setlist') && !(await visivel(p, '#tabVoce')));
    await ctx.close();
  }
  console.log('Página');
  confere('nenhum erro de JavaScript', !erros.length, erros.join(' | '));
  await b.close(); srv.close();
  console.log(`\n${ok} ok, ${falhas.length} falharam`); process.exit(falhas.length ? 1 : 0);
})().catch(e => { console.error('FALHOU', e.message); process.exit(1); });
