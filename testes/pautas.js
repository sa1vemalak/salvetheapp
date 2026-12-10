// Piano e harpa em duas pautas, e mais de duas vozes na mesma pauta (Partitura, sem navegador):
// o que a pessoa ou o Caio escrevem ("cima // baixo", "voz 1 || voz 2 || voz 3") vira MusicXML certo e volta igual.
// Também confere que o naipe de metais (uma pauta, até duas vozes) continua saindo igual ao de antes.
//   node testes/pautas.js
const path = require('path'), fs = require('fs'), { execSync } = require('child_process');
const FN = path.join(__dirname, '..', 'server', 'functions');
const Partitura = require(path.join(__dirname, '..', 'app', 'partitura.js'));
const { DOMParser } = require(path.join(FN, 'node_modules', 'linkedom'));
const env = { DOMParser, XMLSerializer: class { serializeToString(d) { return d.toString(); } } };
const falhas = []; let ok = 0;
const confere = (nome, cond, extra = '') => { if (cond) { ok++; console.log('  ok   ' + nome); } else { falhas.push(nome); console.log('  FALHOU ' + nome + (extra ? ' -> ' + extra : '')); } };
const erro = f => { try { f(); return ''; } catch (e) { return e.message; } };
const P = (xml) => new Partitura(xml, env);
const xml = p => p._ser.serializeToString(p.doc);
const notasDe = (p, pi, num) => [...p.measure(pi, num).children].filter(n => n.tagName === 'note');
const t = (n, tag) => { const k = [...n.children].find(c => c.tagName === tag); return k ? k.textContent : null; };

console.log('Piano em duas pautas');
let p = P(Partitura.blank({ titulo: 'Teste', instrumentos: ['flauta', 'piano', 'harpa', 'violino'], compassos: 4 }));
const nomes = p.parts().map(x => x.name);
confere('partitura nova com piano e harpa', nomes.join() === 'Flauta,Piano,Harpa,Violino', nomes.join());
const pno = p.measure(1, 1);
const at = [...pno.children].find(c => c.tagName === 'attributes');
confere('piano: 2 pautas com chave de sol em cima e de fá embaixo', t(at, 'staves') === '2' &&
  [...at.children].filter(c => c.tagName === 'clef').map(c => c.getAttribute('number') + t(c, 'sign')).join() === '1G,2F');
confere('compasso vazio do piano: pausa nas duas pautas', p.tokens(1, 1) === 'R:4 // R:4', p.tokens(1, 1));
confere('flauta continua com uma pauta', p.tokens(0, 1) === 'R:4' && p.context(0, 1).staves === 1);
p.setTokens(1, 1, 'mf C5:1 E5:1 G5:1 C6:1 // p C3:2 G2:2~');
confere('escrever as duas pautas e ler de volta igual', p.tokens(1, 1) === 'mf C5:1 E5:1 G5:1 C6:1 // p C3:2 G2:2~', p.tokens(1, 1));
const ns = notasDe(p, 1, 1);
confere('notas da pauta de baixo levam pauta 2 e voz 5', ns.filter(n => t(n, 'staff') === '2').every(n => t(n, 'voice') === '5') && ns.filter(n => t(n, 'staff') === '2').length === 2);
confere('notas da pauta de cima levam pauta 1 e voz 1', ns.filter(n => t(n, 'staff') === '1').every(n => t(n, 'voice') === '1') && ns.filter(n => t(n, 'staff') === '1').length === 4);
const dirs = [...p.measure(1, 1).children].filter(c => c.tagName === 'direction');
confere('o p da mão esquerda fica na pauta de baixo', dirs.length === 2 && t(dirs[1], 'staff') === '2' && t(dirs[0], 'staff') === '1', dirs.map(d => t(d, 'staff')).join());
p.setTokens(1, 2, 'D5:4 // G2:4');
confere('ligadura da pauta de baixo passa para o compasso seguinte', notasDe(p, 1, 2).some(n => t(n, 'staff') === '2' && [...n.children].some(c => c.tagName === 'tie' && c.getAttribute('type') === 'stop')));
p.setTokens(1, 2, 'E5:2 F5:2');
confere('mudar só a pauta de cima não mexe na de baixo', p.tokens(1, 2) === 'E5:2 F5:2 // G2:4', p.tokens(1, 2));
p.setTokens(1, 3, 'C5:4 // ');
confere('pauta de baixo vazia vira pausa', p.tokens(1, 3) === 'C5:4 // R:4', p.tokens(1, 3));
p.setTokens(1, 4, 'C5:2 D5:2 || A4:4 // C3:4');
confere('duas vozes na pauta de cima e uma embaixo', p.tokens(1, 4) === 'C5:2 D5:2 || A4:4 // C3:4', p.tokens(1, 4));
confere('vozes da pauta de cima: 1 e 2, embaixo 5', [...new Set(notasDe(p, 1, 4).map(n => t(n, 'voice')))].join() === '1,2,5');
confere('compasso com tempo errado numa pauta é recusado', /pauta de baixo/.test(erro(() => p.setTokens(1, 1, 'C5:4 // C3:2'))), erro(() => p.setTokens(1, 1, 'C5:4 // C3:2')));
confere('"//" numa parte de uma pauta só é recusado', /uma pauta só/.test(erro(() => p.setTokens(0, 1, 'C5:4 // C4:4'))));
p.transpose(2, 1, 1, 1);
confere('transpor o piano mexe nas duas pautas', p.tokens(1, 1) === 'mf D5:1 F#5:1 A5:1 D6:1 // p D3:2 A2:2~', p.tokens(1, 1));
const cb = p.checkBars();
confere('conferir a partitura não acusa o piano', cb.duasVozes.length === 0 && cb.compassos.length === 0, JSON.stringify(cb));
p.insertBars(2, 1);
confere('compasso novo no piano tem pausa nas duas pautas', p.tokens(1, 3) === 'R:4 // R:4', p.tokens(1, 3));
p.setTime(3, '3/4');
confere('mudar a fórmula refaz as pausas das duas pautas', p.tokens(1, 3) === 'R:3 // R:3', p.tokens(1, 3));
confere('a grade com piano continua válida (relê o MusicXML)', P(xml(p)).tokens(1, 1) === p.tokens(1, 1));

console.log('Mais de duas vozes na mesma pauta');
p = P(Partitura.blank({ titulo: 'Vozes', instrumentos: ['flauta', 'trompa', 'violino'], compassos: 3 }));
p.setTokens(1, 1, 'G5:4 || E5:4 || C5:2 D5:2');
confere('três vozes na pauta da trompa', p.tokens(1, 1) === 'G5:4 || E5:4 || C5:2 D5:2', p.tokens(1, 1));
const n3 = notasDe(p, 1, 1);
confere('vozes 1, 2 e 3 com hastes para cima, baixo, cima', n3.map(n => t(n, 'voice') + t(n, 'stem')).join() === '1up,2down,3up,3up', n3.map(n => t(n, 'voice') + t(n, 'stem')).join());
p.setTokens(1, 1, 'A5:4');
confere('sem "||" as outras vozes ficam', p.tokens(1, 1) === 'A5:4 || E5:4 || C5:2 D5:2', p.tokens(1, 1));
p.setTokens(1, 1, 'A5:4 || E5:4');
confere('com "||" fica só o que foi escrito', p.tokens(1, 1) === 'A5:4 || E5:4', p.tokens(1, 1));
p.setTokens(1, 2, 'C5:4 || A4:4 || F4:4 || D4:4');
confere('quatro vozes', p.tokens(1, 2) === 'C5:4 || A4:4 || F4:4 || D4:4');
confere('cinco vozes é recusado', /quatro vozes/.test(erro(() => p.setTokens(1, 3, 'C5:4 || A4:4 || F4:4 || D4:4 || B3:4'))));
p.transpose(2, 1, 2, 1);
confere('transpor leva as quatro vozes', p.tokens(1, 2) === 'D5:4 || B4:4 || G4:4 || E4:4', p.tokens(1, 2));
confere('conferir não acusa compasso com 4 vozes', p.checkBars().duasVozes.length === 0);

console.log('Grade vinda de outro programa');
// MuseScore escreve vozes 1 e 5; o Finale às vezes repete a voz 1 nas duas pautas
const finale = `<?xml version="1.0"?><score-partwise><part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list><part id="P1">
<measure number="1"><attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes>
<note><pitch><step>E</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>whole</type><staff>1</staff></note>
<backup><duration>4</duration></backup>
<note><pitch><step>C</step><octave>3</octave></pitch><duration>2</duration><voice>1</voice><type>half</type><staff>2</staff></note>
<note><pitch><step>G</step><octave>2</octave></pitch><duration>2</duration><voice>1</voice><type>half</type><staff>2</staff></note></measure>
<measure number="2"><note><rest/><duration>4</duration><voice>1</voice><staff>1</staff></note><backup><duration>4</duration></backup><note><rest/><duration>4</duration><voice>2</voice><staff>2</staff></note>
<note><pitch><step>B</step><octave>4</octave></pitch><duration>1</duration><voice>2</voice><type>quarter</type><staff>1</staff></note></measure></part></score-partwise>`;
p = P(finale);
confere('voz 1 repetida nas duas pautas é lida certo', p.tokens(0, 1) === 'E5:4 // C3:2 G2:2', p.tokens(0, 1));
p.setTokens(0, 1, 'F5:4');
confere('e reescrita sem perder a mão esquerda', p.tokens(0, 1) === 'F5:4 // C3:2 G2:2' && P(xml(p)).tokens(0, 1) === 'F5:4 // C3:2 G2:2', p.tokens(0, 1));
confere('o servidor (Node) também acerta a divisão do tempo da grade', P(finale.replace(/<divisions>1</, '<divisions>1<')).context(0, 1).len === 4 && p.events(0, 1)[0].dur === 4);
const busy = P(Partitura.blank({ instrumentos: ['flauta'], compassos: 1 }));
const m = busy.measure(0, 1); m.innerHTML = [1, 2, 3, 4, 5].map(v => `${v > 1 ? '<backup><duration>96</duration></backup>' : ''}<note><pitch><step>C</step><octave>5</octave></pitch><duration>96</duration><voice>${v}</voice><type>whole</type></note>`).join('');
confere('compasso com 5 vozes: o app avisa e não reescreve', busy.checkBars().duasVozes.length === 1 && /MuseScore/.test(erro(() => busy.setTokens(0, 1, 'C5:4'))));

console.log('Percussão sem altura');
p = P(Partitura.blank({ titulo: 'Perc', instrumentos: ['flauta', 'timpanos', 'percussao'], compassos: 4 }));
p.setTokens(2, 1, 'f bombo:1 caixa:1 bombo+prato:1 caixa:0.5 caixa:0.5');
confere('caixa, bombo e prato escritos pelo nome e lidos de volta', p.tokens(2, 1) === 'f bombo:1 caixa:1 bombo+prato:1 caixa:0.5 caixa:0.5', p.tokens(2, 1));
const pn = notasDe(p, 2, 1);
confere('sem altura: <unpitched> no lugar da pauta (bombo F4, caixa C5, prato A5)', pn.every(n => !n.getElementsByTagName('pitch').length) &&
  pn.map(n => t(n.getElementsByTagName('unpitched')[0], 'display-step') + t(n.getElementsByTagName('unpitched')[0], 'display-octave')).join() === 'F4,C5,F4,A5,C5,C5');
confere('prato com cabeça em x, caixa e bombo normais', pn.map(n => t(n, 'notehead') || '-').join() === '-,-,-,x,-,-', pn.map(n => t(n, 'notehead') || '-').join());
const sp = [...p.doc.getElementsByTagName('score-part')][2];
const mids = [...sp.getElementsByTagName('midi-instrument')].map(m => t(m, 'midi-unpitched')).sort().join();
confere('cada instrumento com o seu som de bateria (GM 36, 38, 49) no canal 10', mids === '37,39,50' && [...sp.getElementsByTagName('midi-channel')].every(c => c.textContent === '10'), mids);
confere('nomes dos instrumentos na lista da parte', [...sp.getElementsByTagName('instrument-name')].map(x => x.textContent).sort().join() === 'Bombo,Caixa,Prato');
p.setTokens(2, 2, 'bumbo:2 chimbal:0.5 chimbal:0.5 triangulo:1');
confere('apelidos (bumbo) e outros instrumentos (chimbal, triângulo)', p.tokens(2, 2) === 'bombo:2 chimbal:0.5 chimbal:0.5 triângulo:1', p.tokens(2, 2));
p.setTokens(2, 3, 'triângulo:1 condução:1 chimbal-pé:2');
confere('nomes com acento são entendidos (triângulo, condução, chimbal-pé)', p.tokens(2, 3) === 'triângulo:1 condução:1 chimbal-pé:2', p.tokens(2, 3));
confere('caixa numa parte com notas é recusada', /percussão/.test(erro(() => p.setTokens(0, 1, 'caixa:4'))));
confere('instrumento desconhecido na percussão: o app diz quais existem', /bombo, caixa/.test(erro(() => p.setTokens(2, 3, 'banjo:4'))));
p.setTokens(1, 1, 'G2:2 C3:2');
p.transpose(2, 1, 4);
confere('transpor a música não mexe na percussão (os tímpanos sobem)', p.tokens(2, 1) === 'f bombo:1 caixa:1 bombo+prato:1 caixa:0.5 caixa:0.5' && p.tokens(1, 1) === 'A2:2 D3:2', p.tokens(1, 1));
const parte = P(p.onlyPart(2));
confere('a parte do percussionista não esconde os compassos com notas na pausa longa', parte.tokens(0, 1) === p.tokens(2, 1) && parte.tokens(0, 2) === p.tokens(2, 2));
confere('relida, a grade continua igual', P(xml(p)).tokens(2, 2) === p.tokens(2, 2));
confere('lista da percussão para o Caio', Partitura.PERCUSSAO.length >= 12 && Partitura.PERCUSSAO.some(x => x.nome === 'caixa' && x.midi === 38));

console.log('Nomes');
const r = n => (Partitura.reconhecer(n) || {}).key;
confere('Piano, Harp, Arpa, Pno., Celesta, Órgão, Cembalo', [r('Piano'), r('Harp'), r('Arpa'), r('Pno.'), r('Celesta'), r('Órgão'), r('Cembalo')].join() === 'piano,harpa,harpa,piano,celesta,orgao,cravo');
confere('estante do piano e da harpa', Partitura.estante('Piano') === 'piano' && Partitura.estante('Harpa 2') === 'harpa 2');

console.log('Naipe de metais igual ao de antes');
// the version of main: the same input has to give the same MusicXML
const velho = (() => { const f = '/tmp/partitura-main.js'; fs.writeFileSync(f, execSync('git show main:app/partitura.js', { cwd: path.join(__dirname, '..') })); delete require.cache[f]; const save = globalThis.Partitura; const V = require(f); globalThis.Partitura = save; return V; })();
const banda = ['trompete', 'sax-tenor', 'trombone', 'base'];
confere('partitura nova da banda: MusicXML igual', velho.blank({ titulo: 'X', instrumentos: banda, compassos: 8, bpm: 90 }) === Partitura.blank({ titulo: 'X', instrumentos: banda, compassos: 8, bpm: 90 }));
const casos = ['D5:1 E5:0.5. R:0.5 F#5+A5:2>~', 'mf cresc C5:1 D5:1 fim E5:2 || C5:4', 'C5:1/3 D5:1/3 E5:1/3 F5:3', 'R:4', 'pp G4:2( A4:2) || E4:2 F4:2'];
let iguais = true, qual = '';
for (const c of casos) {
  const a = new velho(velho.blank({ instrumentos: banda, compassos: 2 }), env), b = P(Partitura.blank({ instrumentos: banda, compassos: 2 }));
  a.setTokens(0, 1, c); b.setTokens(0, 1, c); a.setTokens(0, 2, 'C5:4'); b.setTokens(0, 2, 'C5:4');
  if (a._ser.serializeToString(a.doc) !== xml(b) || a.tokens(0, 1) !== b.tokens(0, 1)) { iguais = false; qual = c; }
  a.transpose(3, 1, 2); b.transpose(3, 1, 2);
  if (a._ser.serializeToString(a.doc) !== xml(b)) { iguais = false; qual = 'transpor ' + c; }
}
confere('reescrever e transpor compassos da banda: MusicXML igual ao de antes', iguais, qual);
// the whole-score jobs read each part once (cache): with a key change and a time change in the middle, transposing
// and checking give exactly what the old code gave, and after them the score reads its signatures again
{
  const grade = ['trompete', 'sax-alto', 'trombone', 'flauta'];
  const monta = V => {
    const q = new V(V.blank({ instrumentos: grade, compassos: 8, fifths: 0 }), env);
    q.setKey(3, 'Eb'); q.setTime(5, '3/4');
    for (let pi = 0; pi < grade.length; pi++) for (let n = 1; n <= 8; n++) q.setTokens(pi, n, n >= 5 ? 'C5:1 D5:1 E5:1' : 'C5:1 D5:1 E5:2');
    // one bar read short (the sax's bar 2, and a 3/4 bar of the trombone) for checkBars to find
    for (const [pi, num] of [[1, 2], [2, 6]]) { const ns = [...q.measure(pi, num).children].filter(x => x.tagName === 'note'); ns[ns.length - 1].remove(); }
    return q;
  };
  const a = monta(velho), b = monta(Partitura);
  const ca = JSON.stringify(a.checkBars()), cb = JSON.stringify(b.checkBars());
  confere('conferir compassos com troca de tom e de fórmula: igual ao de antes (acha o 2 do sax e o 6 do trombone)', ca === cb && /"num":"2"/.test(cb) && /"num":"6"/.test(cb), ca + ' / ' + cb);
  a.transpose(1, 1, 8); b.transpose(1, 1, 8);
  confere('transpor com troca de tom e de fórmula no meio: MusicXML igual ao de antes', a._ser.serializeToString(a.doc) === xml(b));
  confere('os compassos em 3/4 também foram transpostos', b.tokens(0, 6) !== 'C5:1 D5:1 E5:1' && b.tokens(0, 6) === a.tokens(0, 6), b.tokens(0, 6));
  b.setKey(6, 'A'); a.setKey(6, 'A');
  // the percussion as the first part: only it stays put, the rest moves (each part's answer is its own)
  const pb = P(Partitura.blank({ instrumentos: ['percussao', 'trompete', 'flauta'], compassos: 2 }));
  pb.setTokens(0, 1, 'bombo:2 caixa:2'); pb.setTokens(1, 1, 'C5:4'); pb.setTokens(2, 1, 'C5:4'); pb.transpose(2, 1, 2);
  confere('percussão como 1ª parte: só ela fica; trompete e flauta são transpostos', pb.tokens(0, 1) === 'bombo:2 caixa:2' && pb.tokens(1, 1) === 'D5:4' && pb.tokens(2, 1) === 'D5:4', [0, 1, 2].map(i => pb.tokens(i, 1)).join(' | '));
  confere('depois de transpor, a partitura lê o tom novo (nada guardado de antes)', b.context(0, 7).fifths === a.context(0, 7).fifths && b._ctx == null, b.context(0, 7).fifths + ' ' + a.context(0, 7).fifths);
}

// nomes de partes: o tom escrito fica, requinta, percussão com altura, nomes em espanhol, baixo antes de guitarra
const rec = n => { const r = Partitura.reconhecer(n); return r && `${r.key}|${r.nome}|${r.numero}`; };
const NOMES = {
  'Horn in E': 'trompa|Trompa em Mi|', 'Trompa 2 em Mib': 'trompa|Trompa em Mi♭|2', 'Corni in F 1-2': 'trompa|Trompa em Fá|1-2',
  'Trumpet in D': 'trompete|Trompete em Ré|', 'Trompete': 'trompete|Trompete em B♭|', 'Trumpet in B♭ 2': 'trompete|Trompete em B♭|2',
  'Clarinet in Eb': 'requinta|Requinta em Mi♭|', 'Requinta': 'requinta|Requinta em Mi♭|', 'Klarinette in A': 'clarinete-la|Clarinete em Lá|',
  'Clarinetto in B': 'clarinete|Clarinete em B♭|', 'Trompeta en Si b': 'trompete|Trompete em B♭|', 'Contrabajo': 'contrabaixo|Contrabaixo|',
  'Violonchelo': 'violoncelo|Violoncelo|', 'Bass Guitar': 'baixo|Baixo|', 'Glockenspiel': 'glockenspiel|Glockenspiel|',
  'Xylophone': 'xilofone|Xilofone|', 'Marimba': 'marimba|Marimba|', 'Tubular bells': 'sinos|Sinos|', 'Bombo': 'percussao|Percussão|',
  'Bombardino': 'bombardino|Bombardino|', 'Baritone Horn': 'bombardino|Bombardino|', 'Corno inglés': 'corne-ingles|Corne Inglês|',
  'Percusión': 'percussao|Percussão|', 'Platillos': 'percussao|Percussão|', 'Flautín': 'flautim|Flautim|', 'Requinto': 'requinta|Requinta em Mi♭|',
  'Piccolo Trumpet': 'trompete-piccolo|Trompete piccolo em Si♭|', 'Piccolo Trumpet in A': 'trompete-piccolo|Trompete piccolo em Lá|', 'Picc.': 'flautim|Flautim|',
  'Horn in C basso': 'trompa|Trompa em Dó basso|', 'Horn in B♭ basso': 'trompa|Trompa em Si♭ basso|', 'Corni I e II in F': 'trompa|Trompa em Fá|I-II',
  'Viola caipira': 'null|Viola caipira|', 'Harpsichord': 'cravo|Cravo|', 'Contrabassoon': 'contrafagote|Contrafagote|', 'Trombone Baixo': 'trombone-baixo|Trombone Baixo|', 'Guitarra': 'guitarra|Guitarra|',
};
const errNomes = Object.entries(NOMES).filter(([n, e]) => rec(n) !== e).map(([n]) => `${n}: ${rec(n)}`);
confere('nomes de partes de orquestra: instrumento, tom escrito e número', !errNomes.length, errNomes.join('; '));
confere('estante não muda com o tom escrito (Trompa em Mi♭ 2 = trompa 2)', Partitura.estante('Trompa 2 em Mib') === 'trompa 2' && Partitura.estante('Horn 2 in F') === 'trompa 2');
// percussão nunca ganha armadura (nem ao acrescentar a parte, nem ao mudar o tom)
const pp = P(Partitura.blank({ instrumentos: ['trompete', 'piano'], compassos: 2, fifths: -3 }));
pp.addPart('percussao'); const ip = pp.parts().length - 1;
const fifthsDe = (p, pi, n) => { const k = p.measure(pi, n).getElementsByTagName('fifths')[0]; return k ? k.textContent : null; };
confere('percussão acrescentada sem armadura', fifthsDe(pp, ip, 1) === '0', fifthsDe(pp, ip, 1));
pp.setKey(2, 'D'); confere('mudar o tom não põe armadura na percussão (e o trompete muda)', fifthsDe(pp, ip, 2) === '0' && fifthsDe(pp, 0, 2) === '4', fifthsDe(pp, ip, 2) + ' ' + fifthsDe(pp, 0, 2));
const gl = P(Partitura.blank({ instrumentos: ['glockenspiel', 'xilofone', 'marimba'], compassos: 1 }));
confere('glockenspiel e xilofone transpõem (soam 2 e 1 oitavas acima); marimba em 2 pautas', gl.transposeOf(0) === 24 && gl.transposeOf(1) === 12 && /<staves>2<\/staves>/.test(xml(gl)));

console.log(`\n${ok} ok, ${falhas.length} falhas`);
process.exit(falhas.length ? 1 : 0);
