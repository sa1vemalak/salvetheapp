// Teste da orquestra (rápido, sem Firebase): o app continua igual para o naipe de metais e passa a servir para orquestra.
// Confere: nomes de parte reconhecidos (Violino II, Vc., Corni in F 1-2, Trombone Tenor...), as pautas de uma partitura nova
// (claves, transposições, Violino I e II), o desenho da grade de orquestra (Verovio), o "Criar partitura" com os grupos
// prontos e o Ouvir com os instrumentos separados por naipe.
//   node testes/orquestra.js            (FOTOS=pasta para salvar prints)
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');

const APP = path.join(__dirname, '..', 'app');
const TIPOS = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/json', '.wasm': 'application/wasm' };
const SILENCIO = (() => { const n = 8000, b = Buffer.alloc(44 + n * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(8000, 24); b.writeUInt32LE(16000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(n * 2, 40); return b; })();
const PDF_BRANCO = (() => {
  const objs = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>', '<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]>>'];
  let s = '%PDF-1.4\n'; const offs = [];
  objs.forEach((o, i) => { offs.push(s.length); s += `${i + 1} 0 obj${o}endobj\n`; });
  const x = s.length; s += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offs.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('');
  return Buffer.from(s + `trailer<</Size ${objs.length + 1}/Root 1 0 R>>\nstartxref\n${x}\n%%EOF\n`);
})();
const srv = http.createServer((req, res) => {
  // the player's audios: a second of silence for any .m4a (only which file the player asks for is checked)
  if (/\.m4a$/.test(req.url.split('?')[0])) { res.writeHead(200, { 'Content-Type': 'audio/wav' }); return res.end(SILENCIO); }
  // the parts' PDFs: one blank page (only which part opens is checked; a missing file made pdf.js throw at random)
  if (/\.pdf$/.test(req.url.split('?')[0])) { res.writeHead(200, { 'Content-Type': 'application/pdf' }); return res.end(PDF_BRANCO); }
  const f = path.join(APP, decodeURIComponent(req.url.split('?')[0]).replace(/\/$/, '/index.html'));
  if (!f.startsWith(APP) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  let b = fs.readFileSync(f);
  if (f.endsWith('index.html')) b = String(b).replace('boot();\n})();', 'window.__t = { S, setSongs, panes, guessPart, Regente, ehOrquestra, ehCoro };\nboot();\n})();');
  res.writeHead(200, { 'Content-Type': TIPOS[path.extname(f)] || 'application/octet-stream' }); res.end(b);
});

const falhas = []; let ok = 0;
const confere = (nome, cond, extra = '') => { if (cond) { ok++; console.log('  ok   ' + nome); } else { falhas.push(nome); console.log('  FALHOU ' + nome + (extra ? ' -> ' + extra : '')); } };
const FOTOS = process.env.FOTOS;
if (FOTOS) fs.mkdirSync(FOTOS, { recursive: true });
const foto = async (p, nome) => { if (FOTOS) await p.screenshot({ path: path.join(FOTOS, nome + '.png') }); };

const ORQ = ['Flauta 1', 'Flauta 2', 'Oboé', 'Clarinete em B♭ 1', 'Clarinete em B♭ 2', 'Fagote', 'Trompa 1 em Fá', 'Trompa 2 em Fá', 'Trompete em B♭',
  'Trombone', 'Tuba', 'Tímpanos', 'Violino I', 'Violino II', 'Viola', 'Violoncelo', 'Contrabaixo'];

// uma banda com uma música do naipe de metais (4 instrumentos) e uma de orquestra (17), as duas com áudio de estudo
async function banda(p) {
  await p.evaluate(ORQ => {
    const { S, setSongs } = window.__t;
    localStorage.clear();
    const slug = s => s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    // as the Malak leaves it for an orchestra: one audio per section and one without each section (player.naipes)
    const naipes = { madeiras: nomes => nomes.slice(0, 6), metais: nomes => nomes.slice(6, 11), percussao: nomes => nomes.slice(11, 12), cordas: nomes => nomes.slice(12) };
    const player = nomes => ({ mixes: Object.fromEntries([['tudo', '/x.m4a'], ...nomes.map(n => ['so-' + slug(n), '/x.m4a']),
      ...Object.keys(naipes).flatMap(n => [['naipe-' + n, `/naipe-${n}.m4a`], ['sem-naipe-' + n, `/sem-naipe-${n}.m4a`]])]),
      naipes: Object.fromEntries(Object.entries(naipes).map(([n, f]) => [n, f(nomes).map(slug)])), instrumentos: nomes.map(n => ({ key: slug(n), name: n })), measures: [[1, 0]] });
    const metais = [['trumpet', 'Trompete'], ['tenor-sax', 'Sax Tenor'], ['trombone', 'Trombone'], ['base', 'Base']];
    window.__updates = [];
    window.__sets = [];
    const col = nome => ({ onSnapshot: cb => { if (nome === 'regente') window.__reg = cb; setTimeout(() => cb({ docs: [], docChanges: () => [], metadata: {} }), 0); return () => {}; },
      where() { return this; }, doc: id => ({ get: async () => ({ data: () => null, exists: false }), set: async v => { window.__sets.push([nome, id, v]); }, update: async v => { window.__updates.push([nome, id, v]); } }) });
    // sem os avisos reais do salvetheapp (comunicados) abrindo no meio do teste
    window.SALVE = Object.assign(window.SALVE || {}, { ctx: () => ({ band: 'b', show: 's', role: 'dono', user: { uid: 'u' }, order: [] }), comunicados: async () => [], novidades: async () => [] });
    document.querySelectorAll('.novidade').forEach(x => x.remove());
    S.canWrite = true; S.uid = 'u'; S.db = { collection: col };
    setSongs([
      { id: 'metais', title: 'Música dos metais', order: 1, parts: metais.map(([key, name]) => ({ key, name, src: '/x.pdf' })),
        player: { mixes: { tudo: '/x.m4a', 'so-trumpet': '/x.m4a', 'so-tenor-sax': '/x.m4a', 'so-trombone': '/x.m4a', 'so-base': '/x.m4a' }, instrumentos: metais.map(([key, name]) => ({ key, name })), measures: [[1, 0]] } },
      { id: 'sinfonia', title: 'Sinfonia de teste', order: 2, parts: ORQ.map(n => ({ key: slug(n), name: n, src: '/x.pdf' })), player: player(ORQ) },
      { id: 'nova', title: 'Música nova', order: 3, parts: [] },
      // the same orchestra, a score from another editor: other part names and keys
      { id: 'sinf2', title: 'Abertura', order: 4, parts: ['Grade', 'Vl. 1', 'Vl. 2', 'Vla.', 'Vc.'].map((n, i) => ({ key: 'p' + i, name: n, src: '/x.pdf' })) },
    ]);
    document.querySelectorAll('.gate, .novidade').forEach(g => g.remove());
    document.querySelector('#home').hidden = true; document.body.classList.remove('at-home');
  }, ORQ);
  await p.waitForTimeout(600);
  // the "what's new" window of the real app is not what this test looks at
  await p.addStyleTag({ content: '.novidade, .gate { display: none !important; }' });
}
const abrir = async (p, id) => { await p.evaluate(id => { const s = document.querySelector('#song'); s.value = id; s.dispatchEvent(new Event('change')); }, id); await p.waitForTimeout(500); };

(async () => {
  await new Promise(r => srv.listen(0, r));
  const url = `http://localhost:${srv.address().port}/`;
  const b = await chromium.launch();
  const erros = [];
  let ctx = await b.newContext({ viewport: { width: 1180, height: 820 }, colorScheme: 'dark' });
  let p = await ctx.newPage(); p.on('pageerror', e => erros.push(e.message));
  await p.goto(url); await p.waitForFunction(() => window.__t && window.Partitura, null, { timeout: 15000 });

  console.log('Nomes das partes');
  const nomes = await p.evaluate(() => Object.fromEntries(['Violino I', 'Violino II', 'Vl. 2', 'Viola', 'Vc.', 'Cb.', 'Contrabbasso', 'Flauti 1-2', 'Oboi',
    'Corno Inglese', 'Clarinetto in A', 'Klarinette in B 2', 'Bass Clarinet', 'Fagotti', 'Corni in F 1-2', 'Trombe in C', 'Trombone Tenor',
    'Bass Trombone', 'Timpani', 'Gran Cassa', 'Harp', 'Sax Tenor', 'Trompete em B♭', 'Base'].map(n => [n, Partitura.reconhecer(n)])));
  const k = n => nomes[n] && nomes[n].key;
  confere('cordas: Violino I/II, Viola, Vc., Cb., Contrabbasso', k('Violino I') === 'violino' && nomes['Violino II'].numero === 'II' && nomes['Vl. 2'].numero === '2' &&
    k('Viola') === 'viola' && k('Vc.') === 'violoncelo' && k('Cb.') === 'contrabaixo' && k('Contrabbasso') === 'contrabaixo');
  confere('madeiras: Flauti 1-2, Oboi, Corno Inglese (não é trompa), Clarinetto in A, Klarinette in B, clarone, Fagotti',
    k('Flauti 1-2') === 'flauta' && nomes['Flauti 1-2'].numero === '1-2' && k('Oboi') === 'oboe' && k('Corno Inglese') === 'corne-ingles' &&
    k('Clarinetto in A') === 'clarinete-la' && k('Klarinette in B 2') === 'clarinete' && k('Bass Clarinet') === 'clarone' && k('Fagotti') === 'fagote');
  confere('metais: Corni in F, Trombe in C, Trombone Tenor é trombone (não sax), Bass Trombone',
    k('Corni in F 1-2') === 'trompa' && k('Trombe in C') === 'trompete-do' && k('Trombone Tenor') === 'trombone' && k('Bass Trombone') === 'trombone-baixo');
  confere('percussão e harpa', k('Timpani') === 'timpanos' && k('Gran Cassa') === 'percussao' && nomes['Harp'].nome === 'Harpa');
  confere('os da banda continuam os mesmos', k('Sax Tenor') === 'sax-tenor' && k('Trompete em B♭') === 'trompete' && k('Base') === 'base');
  const arquivos = await p.evaluate(() => Object.fromEntries(['Trompete.pdf', 'Tenor.pdf', 'Alto.pdf', 'Piano.pdf', 'Base.pdf', 'Grade.pdf', '06 Música - Trombone.pdf',
    'Violino II.pdf', 'Corni in F 1-2.pdf', 'Trombone Tenor.pdf', 'Trompete 2.pdf', 'Violoncelo.pdf'].map(f => [f, window.__t.guessPart(f)])));
  confere('envio de PDFs: nomes da banda iguais a antes', arquivos['Trompete.pdf'] === 'Trompete (B♭)' && arquivos['Tenor.pdf'] === 'Tenor Sax' && arquivos['Alto.pdf'] === 'Alto Sax' &&
    arquivos['Piano.pdf'] === 'Base' && arquivos['Base.pdf'] === 'Base' && arquivos['Grade.pdf'] === 'Grade' && arquivos['06 Música - Trombone.pdf'] === 'Trombone', JSON.stringify(arquivos));
  confere('envio de PDFs: orquestra com o número da estante', arquivos['Violino II.pdf'] === 'Violino II' && arquivos['Corni in F 1-2.pdf'] === 'Trompa 1-2 em Fá' &&
    arquivos['Trombone Tenor.pdf'] === 'Trombone' && arquivos['Trompete 2.pdf'] === 'Trompete 2 (B♭)' && arquivos['Violoncelo.pdf'] === 'Violoncelo', JSON.stringify(arquivos));
  const orqPdf = await p.evaluate(() => ['Piano.pdf', 'Harpa.pdf', 'Celesta.pdf'].map(f => window.__t.guessPart(f, true)));
  confere('envio de PDFs de orquestra: Piano é o piano (na banda continua Base), Harpa, Celesta', orqPdf.join() === 'Piano,Harpa,Celesta', orqPdf.join());
  const modo = await p.evaluate(() => [['Trompete.pdf', 'Bateria.pdf', 'Piano.pdf'], ['Drums.pdf', 'Tuba.pdf', 'Sax Barítono.pdf', 'Clarinete.pdf', 'Trombone Baixo.pdf', 'Pandeiro.pdf'],
    ['Trompete.pdf', 'Trompa 1 em Fá.pdf', 'Piano.pdf'], ['Violoncelo.pdf'], ['Sinfonia - Viola.pdf'],
    ['Viola caipira.pdf', 'Contrabaixo.pdf', 'Piano.pdf'], ['Horns.pdf', 'Contrabaixo.pdf'], ['Timbales.pdf', 'Piano.pdf']].map(l => window.__t.ehOrquestra(l)));
  confere('modo orquestra só com instrumento que banda de metais não tem (bateria, tuba, clarinete, viola caipira, "Horns", timbales não ligam)', modo.join() === 'false,false,true,true,true,false,false,false', modo.join());
  const nomesBanda = await p.evaluate(() => ['Trompete', 'Flugelhorn', 'Cornet', 'Caixa', 'Bombo', 'Pratos', 'Percussão', 'Contrabaixo', 'Timbales', 'Viola caipira'].map(f => window.__t.guessPart(f + '.pdf', window.__t.ehOrquestra(['Trompete.pdf', 'Contrabaixo.pdf', 'Piano.pdf']))));
  confere('banda: flugelhorn, cornet e cada peça da percussão mantêm o nome; contrabaixo não liga o modo orquestra', nomesBanda.join() === 'Trompete (B♭),Flugelhorn,Cornet,Caixa,Bombo,Pratos,Percussão,Baixo,Timbales,Viola caipira', nomesBanda.join());
  const hornsBanda = await p.evaluate(() => {
    const t = window.__t, banda = ['Trompete.pdf', 'Horns 1.pdf', 'Horn Section.pdf', 'Alto Horn.pdf', 'Tenor Horn.pdf', 'Baritone Horn.pdf', 'Piano.pdf', 'Contrabaixo.pdf'];
    const orq = t.ehOrquestra(banda);
    return [orq, ...banda.map(f => t.guessPart(f, orq)), t.ehOrquestra(['Horns in F 1-2.pdf']), t.ehOrquestra(['Horn 1.pdf'])];
  });
  confere('banda com "Horns 1", "Horn Section", "Alto/Tenor/Baritone Horn": não liga a orquestra e os nomes ficam como antes; "Horns in F" e "Horn 1" são da orquestra',
    hornsBanda.join() === 'false,Trompete (B♭),Horns 1,Horn Section,Alto Horn,Tenor Horn,Baritone Horn,Base,Baixo,true,true', hornsBanda.join());
  const basso = await p.evaluate(() => ['Horn 1 in Bb basso.pdf', 'Horn 2 in Bb basso.pdf', 'Corno II in C basso.pdf', 'Corni I e II in C basso.pdf', 'Horn 1 in Bb alto.pdf'].map(f => window.__t.guessPart(f, true)));
  confere('trompa basso/alto mantém o número da estante (trompa 1 e 2 não viram a mesma parte)',
    basso.join() === 'Trompa 1 em Si♭ basso,Trompa 2 em Si♭ basso,Trompa II em Dó basso,Trompa I-II em Dó basso,Trompa 1 em Si♭', basso.join());
  const sinfonica = await p.evaluate(() => {
    const t = window.__t, orq = ['Snare Drum.pdf', 'Bass Drum.pdf', 'Tenor Drum.pdf', 'Basses.pdf', 'Bass 2.pdf', 'Bass Clarinet.pdf', 'Bass Trombone.pdf', 'Bass Guitar.pdf'];
    return [...orq.map(f => t.guessPart(f, true)), ...['Drums.pdf', 'Bass.pdf', 'Viola de Cocho.pdf'].map(f => t.guessPart(f, false)), t.ehOrquestra(['Viola de Cocho.pdf', 'Trompete.pdf'])];
  });
  confere('orquestra: cada tambor é uma parte, "Basses"/"Bass 2" são o contrabaixo; na banda Drums e Bass como antes, viola de cocho não liga a orquestra',
    sinfonica.join() === 'Snare Drum,Bass Drum,Tenor Drum,Contrabaixo,Contrabaixo 2,Clarone,Trombone Baixo,Baixo,Bateria,Baixo,Viola de Cocho,false', sinfonica.join());
  const perc = await p.evaluate(() => [window.__t.guessPart('Partitura.pdf', true), window.__t.guessPart('Sinfonia - Partitura.pdf', true),
    ...['Partitura', 'Bombo', 'Bass Drum', 'Gran cassa', 'Große Trommel', 'Snare Drum', 'Kleine Trommel', 'Piatti', 'Becken', 'Cymbals', 'Triangel', 'Tambourine', 'Percussão 2', 'Bombo 2', 'Röhrenglocken', 'Campanelli', 'Glockenspiel (Campanelli)', 'Tamburo piccolo', 'Schlagwerk', 'Tamburin'].map(n => Partitura.estante(n))]);
  confere('"Partitura" sozinha é a grade; cada peça da percussão é uma estante, a mesma em qualquer língua (o bombo abre o bombo)',
    perc.join() === 'Grade,Grade,grade,bombo,bombo,bombo,bombo,caixa,caixa,pratos,pratos,pratos,triangulo,pandeiro,percussao 2,bombo 2,sinos,glockenspiel,glockenspiel,caixa,schlagwerk,pandeiro', perc.join());
  const bandaPartitura = await p.evaluate(() => ['Céu Azul - Trompete - Partitura.pdf', 'Céu Azul - Sax Tenor - Partitura.pdf', 'Céu Azul - Trombone - Partitura.pdf', 'Trompete - Partitura.pdf', 'Compositor - Sinfonia 5 - Partitura.pdf', 'Céu Azul - Partitura.pdf'].map(f => window.__t.guessPart(f)));
  confere('banda: "Música - Trompete - Partitura.pdf" continua sendo a parte do trompete; "Compositor - Sinfonia 5 - Partitura.pdf" é a grade',
    bandaPartitura.join() === 'Trompete (B♭),Tenor Sax,Trombone,Trompete (B♭),Grade,Grade', bandaPartitura.join());
  const cbs = await p.evaluate(() => ['Basses 1 & 2.pdf', 'Bass 1 e 2.pdf', 'Bass I & II.pdf', 'Basses & Cellos.pdf'].map(f => window.__t.guessPart(f, true)));
  confere('orquestra: contrabaixos divididos ("Basses 1 & 2") continuam contrabaixo; "Basses & Cellos" não', cbs.join() === 'Contrabaixo 1-2,Contrabaixo 1-2,Contrabaixo I-II,Violoncelo', cbs.join());
  const coro = await p.evaluate(() => {
    const t = window.__t, satb = ['Soprano.pdf', 'Alto.pdf', 'Tenor I.pdf', 'Bass 2.pdf', 'Piano.pdf'];
    const c = t.ehCoro(satb);
    return [c, t.ehCoro(['Trompete.pdf', 'Tenor.pdf', 'Alto.pdf']), t.ehCoro(['Sax Soprano.pdf']), ...satb.map(f => t.guessPart(f, t.ehOrquestra(satb), c)),
      ...['Soprano', 'Contralto', 'Tenor 1', 'Baixo'].map(n => Partitura.estante(n)), ...['Alto.pdf', 'Tenor.pdf'].map(f => t.guessPart(f, false, false))];
  });
  confere('coro: Soprano/Alto/Tenor/Bass são vozes, cada uma com a sua estante; na banda "Alto" e "Tenor" continuam os saxes',
    coro.join() === 'true,false,false,Soprano,Contralto,Tenor I,Baixo 2,Base,soprano,contralto,tenor 1,baixo,Alto Sax,Tenor Sax', coro.join());
  const raros = await p.evaluate(() => [...['Bass Cl.pdf', 'Contrabass Clarinet.pdf', 'Bass Saxophone.pdf', 'Bass Trumpet.pdf', 'Alto Horn.pdf', 'Cavaquinho.pdf'].map(f => window.__t.guessPart(f, true)),
    ...['Céu Azul - Surdo - Partitura.pdf', 'Céu Azul - Cavaquinho - Partitura.pdf', 'Compositor - Sinfonia 5 - Partitura.pdf'].map(f => window.__t.guessPart(f)),
    window.__t.ehOrquestra(['Sinfonia - Violoncelo - Partitura.pdf', 'Sinfonia - Trompete - Partitura.pdf']), window.__t.ehOrquestra(['Céu Azul - Trompete - Partitura.pdf', 'Céu Azul - Surdo - Partitura.pdf']),
    Partitura.estante('Alto Horn'), Partitura.estante('Tenor Horn')]);
  confere('nomes raros: clarone abreviado, clarinete contrabaixo, sax e trompete baixo, alto horn, cavaquinho, surdo; " - Partitura.pdf" em todos os arquivos',
    raros.join() === 'Clarone,Clarinete contrabaixo,Sax baixo,Trompete baixo,Alto Horn,Cavaquinho,Surdo,Cavaquinho,Grade,true,false,alto-horn,tenor-horn', raros.join());
  const coro2 = await p.evaluate(() => {
    const t = window.__t, banda = ['Trompete.pdf', 'Alto.pdf', 'Tenor.pdf', 'Backing Vocal - Coral.pdf', 'Contrabaixo.pdf'];
    const ch = ['Chorus Soprano.pdf', 'Chorus Alto.pdf', 'Chorus Tenor.pdf', 'Chorus Bass.pdf', 'Soprano (Coro).pdf', 'Tenor Solo.pdf', 'Contrabaixo.pdf'];
    const c = t.ehCoro(ch);
    return [t.ehCoro(banda), ...banda.map(f => t.guessPart(f, t.ehOrquestra(banda), t.ehCoro(banda))), c, ...ch.map(f => t.guessPart(f, t.ehOrquestra(ch), c))];
  });
  confere('banda com "Coral" de backing vocal: Alto e Tenor continuam saxes; coro com "Chorus Soprano", "Soprano (Coro)", "Tenor Solo" dá uma parte por voz',
    coro2.join() === 'false,Trompete (B♭),Alto Sax,Tenor Sax,Coro,Baixo,true,Soprano,Contralto,Tenor,Baixo,Soprano,Tenor solo,Contrabaixo', coro2.join());
  const solistas = await p.evaluate(() => { const t = window.__t, nona = ['Soprano Solo.pdf', 'Soprano.pdf', 'Bass Solo.pdf', 'Coro Bass.pdf', 'Alto Solo 2.pdf'];
    const quarteto = ['Soprano.pdf', 'Alto.pdf', 'Tenor.pdf', 'Bari.pdf'];
    return [...nona.map(f => t.guessPart(f, false, t.ehCoro(nona))), ...['Soprano solo', 'Baixo solo'].map(n => Partitura.estante(n)), t.ehCoro(quarteto)]; });
  confere('solista e coro ficam partes diferentes ("Soprano solo" e "Soprano"); quarteto de saxes com "Bari" não vira coro',
    solistas.join() === 'Soprano solo,Soprano,Baixo solo,Baixo,Contralto solo 2,soprano-solo,baixo-solo,false', solistas.join());
  const tomBaixo = await p.evaluate(() => [...['Bass Clarinet in A.pdf', 'Bass Trumpet in C.pdf', 'Clarinetto contrabbasso.pdf'].map(f => window.__t.guessPart(f, true)),
    ...['Trompete baixo em Dó', 'Surdo 2', 'Alto Horn 2', 'Cavaquinho 2'].map(n => Partitura.estante(n))]);
  confere('clarone e trompete baixo mantêm o tom no nome; estante sem número repetido', tomBaixo.join() === 'Clarone em Lá,Trompete baixo em Dó,Clarinete contrabaixo,trompete-baixo,surdo 2,alto-horn 2,cavaquinho 2', tomBaixo.join());
  // two files that get the same part name: a warning, nothing is sent (before, the second replaced the first without a word)
  await p.evaluate(() => { const { S } = window.__t; window.__enviados = 0; S.canWrite = true; S.db = S.db || { collection: () => ({}) };
    S.assets = { upload: async () => { window.__enviados++; return { url: '/x.pdf', id: 'x' }; } };
    document.querySelectorAll('.gate, .novidade').forEach(g => g.remove()); document.querySelector('#addBtn').click(); });
  await p.setInputFiles('#newFiles', [{ name: 'Baixo.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') }, { name: 'Bass.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') }]);
  await p.fill('#newTitle', 'Teste de nomes iguais'); await p.click('#doAdd');
  const avisoDupla = await p.evaluate(() => [document.querySelector('.toast')?.textContent || '', window.__enviados, !!document.querySelector('#doAdd')]);
  confere('envio com duas partes de mesmo nome avisa e não envia nada', /mesmo nome \(Baixo\)/.test(avisoDupla[0]) && avisoDupla[1] === 0 && avisoDupla[2], JSON.stringify(avisoDupla));
  await p.evaluate(() => document.querySelector('#cancelAdd')?.click());
  const tons = await p.evaluate(() => ['Horn in Eb 2.pdf', 'Trumpet in D.pdf', 'Clarinet in Eb.pdf', 'Bolero de Flauta - Violino II.pdf', 'Bass Guitar.pdf', 'Glockenspiel.pdf'].map(f => window.__t.guessPart(f, true)));
  confere('envio de PDFs: o tom escrito fica no nome, e o instrumento é o do fim do nome', tons.join() === 'Trompa 2 em Mi♭,Trompete em Ré,Requinta em Mi♭,Violino II,Baixo,Glockenspiel', tons.join());

  console.log('Partitura nova de orquestra');
  const SINF = ['flauta', 'flauta', 'oboe', 'oboe', 'clarinete', 'clarinete', 'fagote', 'fagote', 'trompa', 'trompa', 'trompa', 'trompa', 'trompete', 'trompete',
    'trombone', 'trombone', 'trombone-baixo', 'tuba', 'timpanos', 'percussao', 'violino', 'violino', 'viola', 'violoncelo', 'contrabaixo'];
  const g = await p.evaluate(SINF => {
    const xml = Partitura.blank({ titulo: 'Sinfonia', instrumentos: SINF, formula: '3/4', fifths: 0, compassos: 8, bpm: 96 });
    const d = new DOMParser().parseFromString(xml, 'application/xml');
    const parts = [...d.querySelectorAll('score-part')].map(sp => sp.querySelector('part-name').textContent);
    const at = id => d.querySelector(`part#${id} attributes`);
    const info = [...d.querySelectorAll('part')].map(pt => { const a = pt.querySelector('attributes'); return { clef: a.querySelector('clef sign').textContent, line: a.querySelector('clef line')?.textContent || '', fifths: +a.querySelector('key fifths').textContent, tr: a.querySelector('transpose chromatic')?.textContent || '' }; });
    // a band score is written exactly as before
    const banda = Partitura.blank({ titulo: 'X', instrumentos: ['trompete', 'sax-tenor', 'trombone', 'base'], formula: '4/4', fifths: -2, compassos: 4 });
    return { xml, parts, info, ids: Partitura.pautas(SINF).map(x => x.key), banda, erro: !!d.querySelector('parsererror') };
  }, SINF);
  const at = n => g.info[g.parts.indexOf(n)] || {};
  confere('25 pautas na ordem da grade, Violino I e II, Trompa 1 a 4', !g.erro && g.parts.length === 25 && g.parts[0] === 'Flauta 1' && g.parts[8] === 'Trompa 1 em Fá' &&
    g.parts[11] === 'Trompa 4 em Fá' && g.parts[20] === 'Violino I' && g.parts[21] === 'Violino II' && g.parts[24] === 'Contrabaixo', g.parts.join(' | '));
  confere('chaves únicas (trompa, trompa-2...)', new Set(g.ids).size === 25 && g.ids.includes('trompa-4') && g.ids.includes('violino-2'), g.ids.join(','));
  confere('viola na clave de dó (3ª linha), violoncelo em fá, percussão sem armadura', at('Viola').clef === 'C' && at('Viola').line === '3' && at('Violoncelo').clef === 'F' &&
    at('Percussão').clef === 'percussion' && at('Percussão').fifths === 0, JSON.stringify([at('Viola'), at('Percussão')]));
  confere('Dó maior: trompa em Fá escreve em Sol (1♯), clarinete em Ré (2♯), contrabaixo soa uma oitava abaixo', at('Trompa 1 em Fá').fifths === 1 && at('Trompa 1 em Fá').tr === '-7' &&
    at('Clarinete 1 em B♭').fifths === 2 && at('Contrabaixo').tr === '-12' && at('Flauta 1').tr === '');
  confere('partitura da banda igual a antes (Trompete, Sax Tenor, Trombone, Base)', /Trompete em B♭.*Sax Tenor.*Trombone.*Base/.test(g.banda) && !/pauta|Trompete 1/.test(g.banda));

  // the orchestra score drawn by the same engine as the editor (Verovio)
  const mei = await p.evaluate(async xml => {
    await new Promise((ok, bad) => { const s = document.createElement('script'); s.src = 'lib/verovio-toolkit-wasm.js'; s.onload = ok; s.onerror = bad; document.head.append(s); });
    await new Promise(ok => { if (verovio.module.calledRun) ok(); else verovio.module.onRuntimeInitialized = ok; });
    const tk = new verovio.toolkit(); tk.setOptions({ pageWidth: 2100, pageHeight: 2970, scale: 30 });
    tk.loadData(xml); const svg = tk.renderToSVG(1); const m = tk.getMEI();
    window.__svg = svg;
    return { staves: (m.match(/<staffDef /g) || []).length, cClef: /shape="C"[^>]*line="3"|line="3"[^>]*shape="C"/.test(m), perc: /clef\.shape="perc"|shape="perc"/.test(m), pages: tk.getPageCount(), svg: svg.length };
  }, g.xml);
  confere('o desenho mostra as 25 pautas, com a clave de dó da viola e a de percussão', mei.staves === 25 && mei.cClef && mei.perc && mei.svg > 10000, JSON.stringify(mei));
  if (FOTOS) { await p.evaluate(() => { const w = document.createElement('div'); w.id = 'grade'; w.style.cssText = 'position:fixed;inset:0;z-index:999;background:#fff;overflow:auto'; w.innerHTML = window.__svg; document.body.append(w); });
    await foto(p, 'ipad-0-grade-orquestra'); await p.evaluate(() => document.querySelector('#grade').remove()); }

  console.log('Criar partitura');
  await banda(p); await abrir(p, 'nova');
  await p.evaluate(() => {  // keeps the score from being saved (no Firebase here): only what the form sends is checked
    window.__pedidos = []; const orig = window.__blankOrig = Partitura.blank;
    Partitura.blank = o => { window.__pedidos.push(o.instrumentos.slice()); orig(o); throw new Error('teste: não salva'); };
    Editor.open(window.salveApp.currentSong());
  });
  await p.waitForSelector('.ed-new');
  const tela = await p.evaluate(() => ({ naipes: [...document.querySelectorAll('.ed-naipe')].map(x => x.textContent), marcados: [...document.querySelectorAll('.ed-new input[name=i]:checked')].map(x => x.value),
    grupos: [...document.querySelectorAll('.ed-grupos .chip')].map(x => x.textContent) }));
  confere('instrumentos separados por naipe', tela.naipes.join('|') === 'Madeiras|Metais|Percussão|Teclados e harpa|Vozes|Cordas|Base', tela.naipes.join('|'));
  confere('começa marcado como antes (trompete, sax tenor, trombone, base)', tela.marcados.slice().sort().join() === ['base', 'sax-tenor', 'trombone', 'trompete'].join(), tela.marcados.join());
  confere('grupos prontos: metais, cordas, sinfônica', tela.grupos.join('|') === 'Naipe de metais|Orquestra de cordas|Orquestra sinfônica');
  await foto(p, 'ipad-1-criar-partitura');
  await p.click('.ed-new button[type=submit]'); await p.waitForTimeout(300);
  confere('naipe de metais sai na ordem de sempre', (await p.evaluate(() => window.__pedidos.pop() || [])).join() === 'trompete,sax-tenor,trombone,base');
  await p.click('.ed-grupos .chip:has-text("Orquestra sinfônica")'); await p.waitForTimeout(100);
  await foto(p, 'ipad-2-orquestra-sinfonica');
  await p.click('.ed-new button[type=submit]'); await p.waitForTimeout(300);
  const sinf = await p.evaluate(() => window.__pedidos.pop() || []);
  confere('orquestra sinfônica: 25 pautas na ordem da grade', sinf.join() === SINF.join(), sinf.join());
  await p.click('.ed-grupos .chip:has-text("Orquestra de cordas")'); await p.waitForTimeout(100);
  await p.selectOption('select[name="q-violino"]', '3');
  await p.click('.ed-new button[type=submit]'); await p.waitForTimeout(300);
  confere('quantas pautas: 3 violinos', (await p.evaluate(() => window.__pedidos.pop() || [])).join() === 'violino,violino,violino,viola,violoncelo,contrabaixo');
  await p.uncheck('.ed-new input[value=violino]');
  confere('desmarcar esconde a quantidade e volta para 1', await p.$eval('select[name="q-violino"]', e => e.hidden && e.value === '1'));
  const toques = await p.$$eval('.ed-new label, .ed-grupos .chip', xs => xs.filter(x => x.getBoundingClientRect().height < 44).length);
  confere('tudo que se toca tem pelo menos 44 px', toques === 0, toques + ' pequenos');
  await p.click('.ed-new [data-x]');

  console.log('Piano e harpa em duas pautas, várias vozes');
  await banda(p);
  await p.evaluate(() => {
    Partitura.blank = window.__blankOrig;
    const P = new Partitura(Partitura.blank({ titulo: 'Piano', instrumentos: ['flauta', 'piano', 'violino', 'trompa', 'percussao'], compassos: 4 }));
    P.setTokens(4, 1, 'f bombo:1 caixa:1 bombo+prato:1 chimbal:0.5 chimbal:0.5');
    P.setTokens(1, 1, 'mf C5:1 E5:1 G5:1 C6:1 // p C3:2 G2:2');
    P.setTokens(2, 1, 'A4:4');
    P.setTokens(3, 1, 'G5:4 || E5:4 || C5:2 D5:2');
    const song = window.salveApp.currentSong();
    song.partitura = { xml: 'data:application/xml;charset=utf-8,' + encodeURIComponent(P.toString()) };
    Editor.open(song);
  });
  await p.waitForSelector('.ed-page svg', { timeout: 20000 }); await p.waitForTimeout(300);
  // the staves of bar 1, in score order: flauta, piano (cima), piano (baixo), violino, trompa
  const pautas = await p.evaluate(() => { const m = document.querySelector('.ed-page g.measure'); return [...m.querySelectorAll(':scope > g.staff')].map(s => s.querySelectorAll('g.note').length); });
  confere('o editor desenha o piano em duas pautas, as três vozes da trompa e a percussão', pautas.join() === '0,4,2,1,4,6', pautas.join());
  const xs = await p.evaluate(() => { const m = document.querySelector('.ed-page g.measure'); const st = m.querySelectorAll(':scope > g.staff')[5];
    return { notas: st.querySelectorAll('g.note').length, x: [...st.querySelectorAll('g.note use, g.note text')].filter(u => /E0A9|E0A8|notehead.?x|X/i.test(u.getAttribute('xlink:href') || u.getAttribute('href') || u.textContent || '')).length }; });
  confere('prato e chimbal com cabeça em x', xs.x >= 3, JSON.stringify(xs));
  await foto(p, 'ipad-8-piano-e-vozes');
  const toca = async (staff, nota) => { await p.evaluate(([staff, nota]) => { const m = document.querySelector('.ed-page g.measure'); m.querySelectorAll(':scope > g.staff')[staff].querySelectorAll('g.note')[nota].dispatchEvent(new MouseEvent('click', { bubbles: true })); }, [staff, nota]); await p.waitForTimeout(150); };
  await toca(2, 0); await p.click('.ed-dur[data-dur="1"]'); await p.waitForTimeout(500);
  confere('tocar numa nota da mão esquerda e mudar a duração mexe só na pauta de baixo', await p.evaluate(() => Editor.partitura().tokens(1, 1)) === 'mf C5:1 E5:1 G5:1 C6:1 // p C3:1 R:1 G2:2', await p.evaluate(() => Editor.partitura().tokens(1, 1)));
  await toca(3, 0); await p.click('.ed-dur[data-dur="2"]'); await p.waitForTimeout(500);
  confere('depois do piano, o violino continua sendo o violino', await p.evaluate(() => Editor.partitura().tokens(2, 1)) === 'A4:2 R:2' && await p.evaluate(() => Editor.partitura().tokens(1, 1)).then(x => /C3:1 R:1/.test(x)));
  await toca(2, 0); await p.selectOption('.ed-dyn', 'f'); await p.waitForTimeout(500);
  confere('dinâmica na mão esquerda fica na pauta de baixo', await p.evaluate(() => Editor.partitura().tokens(1, 1)) === 'mf C5:1 E5:1 G5:1 C6:1 // f C3:1 R:1 G2:2', await p.evaluate(() => Editor.partitura().tokens(1, 1)));
  // a rest of the left hand turned into a note takes its pitch from the left hand (bass), not from the right hand
  await p.evaluate(() => { const m = document.querySelectorAll('.ed-page g.measure')[1]; m.querySelectorAll(':scope > g.staff')[2].querySelector('g.mRest, g.rest').dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  await p.waitForTimeout(150); await p.click('.ed-tools [data-k="rest"]'); await p.waitForTimeout(500);
  const t2 = await p.evaluate(() => Editor.partitura().tokens(1, 2));
  confere('pausa da mão esquerda virando nota fica no grave (perto das notas da mão esquerda)', /\/\/ G2:4$/.test(t2) && !/C6/.test(t2), t2);
  await toca(5, 1); await p.click('.ed-tools [data-k="up"]'); await p.waitForTimeout(500);
  confere('▲ na caixa leva ao instrumento de cima na pauta (tom grave)', /^f bombo:1 tom-grave:1/.test(await p.evaluate(() => Editor.partitura().tokens(4, 1))), await p.evaluate(() => Editor.partitura().tokens(4, 1)));
  await p.evaluate(() => { document.querySelector('.editing-score .ed-close') && (window.confirm = () => true); document.querySelector('.ed-close').click(); });
  await p.waitForTimeout(200);
  // a big orchestra score opens on one part (the whole grade redraws slowly), with every bar of rest there to tap
  await p.evaluate(() => {
    const P = new Partitura(Partitura.blank({ titulo: 'Grande', instrumentos: ['flauta', 'flauta', 'oboe', 'clarinete', 'fagote', 'trompa', 'trompete', 'trombone', 'timpanos', 'violino', 'violino', 'viola'], compassos: 12 }));
    const song = window.salveApp.currentSong();
    song.partitura = { xml: 'data:application/xml;charset=utf-8,' + encodeURIComponent(P.toString()) };
    Editor.open(song);
  });
  await p.waitForSelector('.ed-page svg', { timeout: 20000 }); await p.waitForTimeout(300);
  const grande = await p.evaluate(() => ({ pautas: document.querySelector('.ed-page g.measure').querySelectorAll(':scope > g.staff').length,
    pausas: document.querySelectorAll('.ed-page g.mRest, .ed-page g.rest').length, longa: document.querySelectorAll('.ed-page g.multiRest').length,
    grade: [...document.querySelectorAll('.ed-parts .chip')].some(c => c.textContent === 'Grade') }));
  confere('grade de 12 partes abre numa parte só, com os 12 compassos de pausa para tocar, e a Grade a um toque', grande.pautas === 1 && grande.pausas === 12 && grande.longa === 0 && grande.grade, JSON.stringify(grande));
  await p.evaluate(() => { window.confirm = () => true; document.querySelector('.ed-close').click(); });
  await p.waitForTimeout(200);

  console.log('Ouvir');
  await abrir(p, 'sinfonia'); await p.click('#dockOuvir'); await p.waitForTimeout(400);
  const mix = await p.evaluate(() => ({ grupos: [...document.querySelectorAll('#pMix .mixgrp')].map(x => x.textContent), botoes: document.querySelectorAll('#pMix .mixch').length }));
  confere('orquestra: instrumentos do Ouvir separados por naipe', mix.grupos.join('|') === 'Madeiras|Metais|Percussão|Cordas' && mix.botoes === 17, JSON.stringify(mix));
  await foto(p, 'ipad-3-ouvir-orquestra');
  // one touch on a section's title: only that section plays (its own audio, made by the Malak)
  const pedidos = []; p.on('request', r => pedidos.push(new URL(r.url()).pathname));
  await p.click('#pMix .mixgrp[data-naipe="cordas"]'); await p.waitForTimeout(300);
  await p.click('#pMix .mixall'); await p.waitForTimeout(300);
  await p.evaluate(() => [...document.querySelectorAll('#pMix .mixgrp')].filter(g => g.dataset.naipe !== 'cordas').forEach(g => g.click())); await p.waitForTimeout(600);
  const ligados = await p.$$eval('#pMix .mixch[aria-pressed="true"]', xs => xs.map(x => x.textContent));
  confere('tocar no título "Cordas" desliga o naipe; desligar os outros deixa só as cordas', ligados.join() === 'Violino I,Violino II,Viola,Violoncelo,Contrabaixo', ligados.join());
  confere('só as cordas tocam o áudio do naipe feito pelo Malak (sem juntar no aparelho)', pedidos.includes('/naipe-cordas.m4a'), pedidos.filter(x => /m4a/.test(x)).join());
  await p.click('#pMix .mixall'); await p.click('#pMix .mixgrp[data-naipe="metais"]'); await p.waitForTimeout(600);
  confere('"tudo menos os metais" toca o áudio sem os metais', pedidos.includes('/sem-naipe-metais.m4a'), pedidos.filter(x => /m4a/.test(x)).join());
  await p.click('#pMix .mixall'); await p.waitForTimeout(200);
  await abrir(p, 'metais'); await p.waitForTimeout(300);
  const mix2 = await p.evaluate(() => ({ grupos: document.querySelectorAll('#pMix .mixgrp').length, botoes: [...document.querySelectorAll('#pMix .mixch')].map(x => x.textContent) }));
  confere('naipe de metais: os 4 botões de sempre, sem títulos', mix2.grupos === 0 && mix2.botoes.join() === 'Trompete,Sax Tenor,Trombone,Base', JSON.stringify(mix2));

  console.log('Estante e chefe de naipe');
  const ctxDe = extra => p.evaluate(extra => { localStorage.removeItem('estanteVista:b'); localStorage.removeItem('paneEst');
    window.__t.S.paneEst = [null, null]; SALVE.ctx = () => ({ band: 'b', show: 's', role: 'musico', user: { uid: 'u' }, order: [], ...extra }); }, extra);
  const parte = () => p.evaluate(() => { const pn = window.__t.panes[0]; return window.salveApp.currentSong().parts.find(x => x.key === pn.part)?.name; });
  await p.evaluate(() => { window.__t.S.canWrite = false; });
  await ctxDe({ estante: 'violino 2' });
  await abrir(p, 'sinfonia');
  confere('músico com estante Violino II: a música abre no Violino II', await parte() === 'Violino II', await parte());
  await abrir(p, 'sinf2');
  confere('na outra música (outro editor, "Vl. 2") abre a mesma estante', await parte() === 'Vl. 2', await parte());
  await p.evaluate(() => [...document.querySelectorAll('#sideParts .chip')].find(b => b.textContent === 'Vla.').click()); await p.waitForTimeout(400);
  await abrir(p, 'sinfonia');
  confere('escolher a Viola numa música leva a Viola para as outras', await parte() === 'Viola', await parte());
  await abrir(p, 'metais'); await abrir(p, 'sinfonia');
  confere('passar por uma música sem viola não perde a escolha', await parte() === 'Viola', await parte());
  await ctxDe({ estante: 'grade' }); await abrir(p, 'sinf2');
  confere('regente (estante Grade) abre a grade', await parte() === 'Grade', await parte());
  await ctxDe({ estante: 'violino 1', lider: true }); await abrir(p, 'sinfonia');
  const trava = () => p.evaluate(() => document.body.classList.contains('readonly-common'));
  confere('chefe de naipe do Violino I pode escrever na Banda toda da parte dele', await parte() === 'Violino I' && !(await trava()));
  await p.evaluate(() => [...document.querySelectorAll('#sideParts .chip')].find(b => b.textContent === 'Violino II').click()); await p.waitForTimeout(400);
  confere('…e não na do Violino II (o cadeado volta)', await trava());
  await ctxDe({ estante: 'violino 1' }); await abrir(p, 'metais'); await abrir(p, 'sinfonia');
  confere('músico que não é chefe não escreve na Banda toda', await trava());
  // the owner's app writes the desks of EVERY song as the list arrives (not only the songs opened), and only once
  const up = await p.evaluate(() => {
    const { S, setSongs } = window.__t; S.canWrite = true; window.__updates.length = 0;
    const lista = () => [...S.songs.filter(s => !/^x/.test(s.id)).map(s => ({ ...s })),
      { id: 'x1', title: 'Outra abertura', order: 5, parts: ['Grade', 'Vl. 1', 'Vl. 2', 'Vla.', 'Vc.'].map((n, i) => ({ key: 'p' + i, name: n, src: '/x.pdf' })) },
      { id: 'x2', title: 'Já marcada', order: 6, parts: [{ key: 'v', name: 'Viola', src: '/x.pdf' }], naipes: { v: 'viola' } }];
    setSongs(lista()); const primeira = window.__updates.filter(u => u[0] === 'songs').map(u => [u[1], u[2]]);
    setSongs(lista()); const segunda = window.__updates.filter(u => u[0] === 'songs').length - primeira.length;
    return { primeira, segunda };
  });
  confere('o app do dono grava a estante de cada parte em todas as músicas, sem abrir, uma vez só', up.primeira.length === 1 && up.primeira[0][0] === 'x1' &&
    JSON.stringify(up.primeira[0][1]) === JSON.stringify({ naipes: { p0: 'grade', p1: 'violino 1', p2: 'violino 2', p3: 'viola', p4: 'violoncelo' } }) && up.segunda === 0, JSON.stringify(up));

  // the band screen: the owner marks each person's desk and the section leaders; a musician picks their own desk
  const pessoas = [{ uid: 'u', role: 'dono', name: 'Dono' }, { uid: 'a', role: 'musico', name: 'Ana', estante: 'violino 1', lider: true }, { uid: 'b2', role: 'musico', name: 'Bia' }];
  const banda2 = extra => p.evaluate(([extra, pessoas]) => { window.__set = [];
    Object.assign(SALVE, { ctx: () => ({ band: 'b', bandName: 'Orquestra', show: 's', user: { uid: 'u' }, order: [], ...extra }), listShows: async () => [], myBands: async () => [],
      members: async () => pessoas, setEstante: async (u, e) => { window.__set.push(['estante', u, e]); }, setLider: async (u, l) => { window.__set.push(['lider', u, l]); } }); }, [extra, pessoas]);
  // aba Banda (interface nova): o dono abre os três pontinhos de cada pessoa; o músico escolhe a própria parte na aba Você
  const abaBanda = async () => { await p.evaluate(() => document.querySelector('#bandBtn').click()); await p.waitForSelector('#bMembers .bt-row'); await p.waitForTimeout(200); };
  const fecha = async () => { await p.keyboard.press('Escape'); await p.waitForTimeout(200); };
  await banda2({ role: 'dono' }); await abaBanda();
  const pontinhos = await p.$$eval('#bMembers [data-pessoa]', xs => xs.map(x => x.dataset.pessoa));
  await p.click('#bMembers [data-pessoa="a"]'); await p.waitForSelector('.folha [data-lider="a"]');
  const ana = await p.evaluate(() => ({ lid: document.querySelector('.folha [data-lider="a"]').checked, est: document.querySelector('.folha [data-est="a"]').value }));
  await fecha();
  await p.click('#bMembers [data-pessoa="b2"]'); await p.waitForSelector('.folha [data-est="b2"]');
  const opcoes = await p.$$eval('.folha [data-est="b2"] option', xs => xs.map(o => o.textContent));
  confere('dono vê os três pontinhos de cada pessoa, com a estante e o chefe de naipe', pontinhos.join() === 'u,a,b2' && ana.lid === true && ana.est === 'violino 1', JSON.stringify({ pontinhos, ana }));
  confere('as estantes vêm das músicas da banda, com a Grade primeiro', opcoes[1] === 'Grade (regente)' && opcoes.includes('Violino II') && opcoes.includes('Trompete'), opcoes.join('|'));
  await foto(p, 'ipad-4-estantes');
  await p.click('.folha [data-lider="b2"]'); await p.waitForTimeout(200);
  confere('chefe de naipe só com estante escolhida', !(await p.$eval('.folha [data-lider="b2"]', e => e.checked)) && !(await p.evaluate(() => window.__set.length)));
  await p.selectOption('.folha [data-est="b2"]', 'violino 2'); await p.check('.folha [data-lider="b2"]'); await p.waitForTimeout(200);
  confere('dono marca Bia no Violino II e chefe de naipe', JSON.stringify(await p.evaluate(() => window.__set)) === JSON.stringify([['estante', 'b2', 'violino 2'], ['lider', 'b2', true]]));
  await fecha();
  const abaVoce = async () => { await p.evaluate(() => document.querySelector('#tabbar [data-aba="voce"]').click()); await p.waitForSelector('#bEstante'); };
  await banda2({ role: 'musico', estante: '' }); await abaBanda();
  const semPontinhos = await p.evaluate(() => !document.querySelector('#bMembers [data-pessoa]'));
  await abaVoce();
  confere('músico vê "Sua parte" na aba Você e não mexe na dos outros', semPontinhos && !(await p.$eval('#bEstante', e => e.disabled)));
  await p.selectOption('#bEstante', 'viola'); await p.waitForTimeout(200);
  confere('músico escolhe a própria estante', JSON.stringify(await p.evaluate(() => window.__set)) === JSON.stringify([['estante', 'u', 'viola']]));
  await foto(p, 'ipad-5-sua-estante');
  await banda2({ role: 'musico', estante: 'violino 1', lider: true }); await p.evaluate(() => document.querySelector('#tabbar [data-aba="show"]').click()); await abaVoce();
  confere('chefe de naipe não troca a própria estante (só o dono)', await p.$eval('#bEstante', e => e.disabled));
  await p.evaluate(() => document.querySelector('#tabbar [data-aba="show"]').click());

  console.log('Regente manda o compasso');
  // o que chega do banco: o documento regente/agora deste show
  const manda = v => p.evaluate(v => { window.__reg({ docs: [{ id: 'agora', data: () => v }], docChanges: () => [], metadata: {} }); }, v);
  const aviso = () => p.evaluate(() => document.querySelector('.regpill.ouvir')?.textContent || '');
  await ctxDe({ estante: 'violino 2' });
  await p.evaluate(() => { window.__t.S.canWrite = false; window.__t.S.uid = 'u'; window.__t.Regente.init(); });
  await abrir(p, 'metais');
  confere('o botão Regente aparece nas ferramentas (⋯)', await p.$eval('#regBtn', e => !e.hidden));
  await manda({ song: 'sinfonia', bar: 12, by: 'r', nome: 'Regente', t: Date.now() - 20 * 60e3 });
  confere('ao abrir o app, um compasso antigo (20 min) não mexe na tela', (await p.evaluate(() => window.salveApp.currentSong().id)) === 'metais');
  await manda({ song: 'sinfonia', bar: 45, by: 'r', nome: 'Regente', t: Date.now() }); await p.waitForTimeout(1200);
  confere('músico segue o regente: troca para a música', (await p.evaluate(() => window.salveApp.currentSong().id)) === 'sinfonia');
  confere('…abre a parte da estante dele (Violino II)', await parte() === 'Violino II', await parte());
  confere('…e mostra o compasso no alto da tela', /compasso 45/.test(await aviso()), await aviso());
  confere('…e o número do compasso no Ouvir', (await p.textContent('#pBar')) === '45');
  await foto(p, 'ipad-6-segue-regente');
  await manda({ song: 'sinfonia', bar: 46, by: 'u', nome: 'Eu', t: Date.now() + 1 }); await p.waitForTimeout(200);
  // a mesma conta noutro aparelho (o dono rege do iPad e lê no celular) também segue: só o que ESTE aparelho mandou não volta
  confere('a mesma conta em outro aparelho também segue o regente', /compasso 46/.test(await aviso()), await aviso());
  await p.click('#dockMais'); await p.waitForTimeout(400); await p.click('#regBtn'); await p.waitForSelector('#rgSeguir');
  confere('músico sem a Grade não vê "Reger"', !(await p.$('#rgReger')) && await p.$eval('#rgSeguir', e => e.checked));
  confere('o painel diz o último compasso mandado', /Sinfonia de teste, compasso 46/.test(await p.textContent('#rgState')), await p.textContent('#rgState'));
  await p.uncheck('#rgSeguir'); await p.click('#rgClose');
  await manda({ song: 'metais', bar: 3, by: 'r', nome: 'Regente', t: Date.now() + 2 }); await p.waitForTimeout(300);
  confere('quem desliga "Seguir o regente" fica onde está', (await p.evaluate(() => window.salveApp.currentSong().id)) === 'sinfonia');
  await p.evaluate(() => localStorage.setItem('seguirRegente', 'true'));
  // quem toca da Grade rege
  await ctxDe({ estante: 'grade' }); await p.evaluate(() => { window.__sets.length = 0; });
  await p.click('#dockMais'); await p.waitForTimeout(400); await p.click('#regBtn'); await p.waitForSelector('#rgReger');
  await p.click('#rgReger'); await p.waitForSelector('.regpill:not(.ouvir)');
  confere('regente (Grade) liga "Reger": aparece a barra Regendo', await p.isVisible('.regpill:not(.ouvir) .pg.pgseg'));
  await p.evaluate(() => window.__t.Regente.mandar(88)); await p.waitForTimeout(200);   // como tocar no compasso 88 da partitura
  let env = await p.evaluate(() => window.__sets.filter(x => x[0] === 'regente'));
  confere('Mandar grava música, compasso, quem e quando', env.length === 1 && env[0][1] === 'agora' && env[0][2].song === 'sinfonia' && env[0][2].bar === 88 && env[0][2].by === 'u' && typeof env[0][2].t === 'number', JSON.stringify(env));
  await p.click('.regpill:not(.ouvir) .pg.ant'); await p.waitForTimeout(200);
  env = await p.evaluate(() => window.__sets.filter(x => x[0] === 'regente').map(x => x[2].bar));
  confere('‹ Página sem o mapa de compassos volta um compasso (87)', env.join() === '88,87', env.join());
  const tam = await p.evaluate(() => [...document.querySelectorAll('.regpill:not(.ouvir) button')].every(b => { const r = b.getBoundingClientRect(); return r.width >= 44 && r.height >= 44; }));
  confere('botões da barra Regendo com 44 px', tam);
  await foto(p, 'ipad-7-regendo');
  await abrir(p, 'metais'); await p.waitForTimeout(200);
  env = await p.evaluate(() => window.__sets.filter(x => x[0] === 'regente').map(x => x[2]));
  confere('regente troca de música: todos vão para ela', env.length === 3 && env[2].song === 'metais' && env[2].bar === null, JSON.stringify(env[2]));
  await p.click('.regpill:not(.ouvir) .x');
  confere('✕ para de reger', !(await p.$('.regpill:not(.ouvir)')) && !(await p.evaluate(() => window.__t.S.regendo)));
  await ctx.close();

  console.log('Celular');
  ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, colorScheme: 'dark' });
  p = await ctx.newPage(); p.on('pageerror', e => erros.push(e.message));
  await p.goto(url); await p.waitForFunction(() => window.__t && window.Partitura, null, { timeout: 15000 });
  await banda(p); await abrir(p, 'nova');
  await p.evaluate(() => Editor.open(window.salveApp.currentSong())); await p.waitForSelector('.ed-new');
  await p.click('.ed-grupos .chip:has-text("Orquestra sinfônica")');
  const cabe = await p.evaluate(() => { const f = document.querySelector('.ed-new'); return f.scrollWidth <= f.clientWidth + 1 && [...f.querySelectorAll('.ed-insl')].every(x => x.getBoundingClientRect().right <= f.getBoundingClientRect().right + 1); });
  confere('no celular a lista cabe na largura (rola só para baixo)', cabe);
  await foto(p, 'celular-1-criar-partitura');
  await p.click('.ed-new [data-x]');
  await abrir(p, 'sinfonia'); await p.evaluate(() => document.querySelector('#playerBtn').click()); await p.waitForTimeout(500);
  const cel = await p.evaluate(() => { const box = document.querySelector('#pMix').getBoundingClientRect(); return [...document.querySelectorAll('#pMix .mixch')].every(x => x.getBoundingClientRect().right <= box.right + 1); });
  confere('no celular os 17 instrumentos cabem no Ouvir', cel);
  await foto(p, 'celular-2-ouvir-orquestra');
  // the real "what's new" window of the app (and its dark backdrop) is not what this test looks at
  const semNovidade = async () => p.waitForSelector('.novidade', { state: 'attached', timeout: 3000 }).catch(() => {}).then(() => p.evaluate(() => document.querySelectorAll('.novidade').forEach(n => { if (n.previousElementSibling?.classList.contains('scrim')) n.previousElementSibling.remove(); n.remove(); })));
  await semNovidade();
  await p.evaluate(() => { document.querySelector('#playerBtn').click(); window.__t.S.uid = 'u'; window.__t.Regente.init(); });
  await p.waitForTimeout(200);
  await p.evaluate(() => window.__reg({ docs: [{ id: 'agora', data: () => ({ song: 'sinfonia', bar: 112, by: 'r', nome: 'Regente', t: Date.now() }) }], docChanges: () => [], metadata: {} }));
  await p.waitForTimeout(400);
  const pil = await p.evaluate(() => { const r = document.querySelector('.regpill.ouvir')?.getBoundingClientRect(); return r && r.width > 0 && r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; });
  confere('no celular o aviso do regente cabe na tela', !!pil);
  await foto(p, 'celular-3-regente');
  await semNovidade();
  await p.evaluate(() => { document.querySelectorAll('.scrim').forEach(x => x.click()); window.__t.S.canWrite = true; window.__t.Regente.setReger(true); });
  await p.waitForTimeout(200);
  const bar = await p.evaluate(() => { const e = document.querySelector('.regpill:not(.ouvir)'), r = e.getBoundingClientRect(); return r.width > 0 && r.left >= 0 && r.right <= innerWidth && e.scrollWidth <= e.clientWidth; });
  confere('no celular a barra Regendo cabe na largura (nada cortado dentro dela)', bar);
  await foto(p, 'celular-4-regendo');
  for (const w of [320, 360]) {
    await p.setViewportSize({ width: w, height: 700 }); await p.waitForTimeout(150);
    const ok2 = await p.evaluate(() => { const e = document.querySelector('.regpill:not(.ouvir)'), r = e.getBoundingClientRect(); return r.width > 0 && r.left >= 0 && r.right <= innerWidth && e.scrollWidth <= e.clientWidth && [...e.querySelectorAll('button')].every(b => b.getBoundingClientRect().width >= 44); });
    confere(`celular de ${w} px: barra Regendo cabe e os botões continuam com 44 px`, ok2);
  }
  await p.setViewportSize({ width: 390, height: 844 });
  await p.evaluate(() => document.querySelector('#regBtn').click()); await p.waitForTimeout(300);
  const escondida = await p.evaluate(() => { const e = document.querySelector('.regpill:not(.ouvir)'); return !!e && getComputedStyle(e).display === 'none'; });
  confere('com uma janela aberta a barra Regendo não fica por cima dela', escondida);
  await p.evaluate(() => document.querySelectorAll('.scrim').forEach(x => x.click())); await p.waitForTimeout(200);
  const some = cls => p.evaluate(cls => { document.body.classList.add(cls); const e = document.querySelector('.regpill:not(.ouvir)'); const v = getComputedStyle(e).display; document.body.classList.remove(cls); return v === 'none'; }, cls);
  confere('a barra Regendo não fica por cima das gavetas nem da tela inicial', await some('abreL') && await some('abreR') && await some('at-home'));
  const semCobrir = await p.evaluate(() => {
    const pl = document.querySelector('#player'); pl.hidden = false;
    const r = document.querySelector('.regpill:not(.ouvir)').getBoundingClientRect(), a = pl.getBoundingClientRect();
    return r.width > 0 && (r.top >= a.bottom || r.bottom <= a.top) && r.bottom <= innerHeight;
  });
  confere('com o Ouvir aberto a barra Regendo vai para baixo e não cobre o player', semCobrir);
  const comPaleta = await p.evaluate(() => {
    const pal = document.querySelector('.palette'); const era = pal.classList.contains('closed'); pal.classList.remove('closed');
    const e = document.querySelector('.regpill:not(.ouvir)'), r = e.getBoundingClientRect(), a = pal.getBoundingClientRect();
    const ok = getComputedStyle(e).display === 'none' || r.bottom <= a.top || r.top >= a.bottom;
    if (era) pal.classList.add('closed'); return ok;
  });
  confere('com o Ouvir e o Anotar abertos a barra Regendo não cobre a paleta', comPaleta);
  await ctx.close();

  await b.close(); srv.close();
  confere('nenhum erro de JavaScript', erros.length === 0, erros.join(' | '));
  console.log(`\n${ok} ok, ${falhas.length} falhas`);
  process.exit(falhas.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
