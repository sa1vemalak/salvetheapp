// Modo local (sem internet) com uma banda do app: o "Atualizar" baixa também as partituras, áudios e a partitura
// editável da banda (que ficam no armazenamento online) e o dados.json passa a apontar para as cópias do computador.
// Sem Firebase: um servidor falso faz o papel do site (manifest) e do armazenamento online.
//   node testes/modo_local_banda.js
'use strict';
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path'), { spawn } = require('child_process');
let ok = 0, falhou = 0;
const confere = (nome, cond, extra) => { if (cond) { ok++; console.log('  ok  ', nome); } else { falhou++; console.log('  FALHA', nome, extra || ''); } };
const run = (args, env) => new Promise(res => {
  const p = spawn(process.execPath, args, { env: { ...process.env, ...env } }); let out = '';
  p.stdout.on('data', d => out += d); p.stderr.on('data', d => out += d); p.on('close', code => res({ code, out }));
});

(async () => {
  const PDF = Buffer.from('%PDF-1.4 partitura de teste\n%%EOF'), M4A = Buffer.from('audio de teste'), XML = Buffer.from('<score-partwise/>');
  let pedidos = 0;
  const loja = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/local/manifest.json') { res.writeHead(200); return res.end(JSON.stringify({ version: 'teste', files: [{ path: 'index.html', size: 6 }] })); }
    if (u.pathname === '/index.html') { res.writeHead(200); return res.end('<html>'); }
    const m = /^\/v0\/b\/bkt\/o\/(.+)$/.exec(u.pathname);
    if (m && u.searchParams.get('alt') === 'media') {
      pedidos++;
      const nome = decodeURIComponent(m[1]);
      const b = nome.endsWith('.pdf') ? PDF : nome.endsWith('.m4a') ? M4A : nome.endsWith('.musicxml') ? XML : null;
      if (!b || nome.includes('sumiu')) { res.writeHead(404); return res.end(); }
      res.writeHead(200); return res.end(b);
    }
    res.writeHead(404); res.end();
  });
  await new Promise(r => loja.listen(0, '127.0.0.1', r));
  const L = `http://127.0.0.1:${loja.address().port}`;
  const url = (p, tk = 'a') => `${L}/v0/b/bkt/o/${encodeURIComponent(p)}?alt=media&token=${tk}`;

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'modo-local-banda-'));
  fs.copyFileSync(path.join(__dirname, '..', 'modo-local', 'servidor.js'), path.join(dir, 'servidor.js'));
  const dados = {
    show: { band: 'Banda de Teste', name: 'Show de Teste' },
    songs: {
      ceu: { title: 'Céu Azul', parts: [{ key: 'trompete', name: 'Trompete', src: url('bands/b1/uploads/ceu - Trompete.pdf') }, { key: 'sax', name: 'Sax', src: url('bands/b1/uploads/ceu - Sax.pdf') }],
        player: { mixes: { all: url('bands/b1/player/ceu.m4a') } }, partitura: { xml: url('bands/b1/uploads/ceu-v2.musicxml') } },
      paris: { title: 'Paris', parts: [{ key: 'trombone', name: 'Trombone', src: url('bands/b1/uploads/sumiu.pdf') }] },
      turne: { title: 'Da turnê', parts: [{ key: 'trompete', name: 'Trompete', src: 'scores/x.pdf' }] },
    },
    layout: {}, logic: {}, ann: {},
  };
  fs.writeFileSync(path.join(dir, 'dados.json'), JSON.stringify(dados));

  console.log('Atualizar com o dados.json baixado do app');
  let r = await run([path.join(dir, 'servidor.js'), 'atualizar'], { ORIGIN: L });
  const d1 = JSON.parse(fs.readFileSync(path.join(dir, 'dados.json'), 'utf8'));
  const tp = d1.songs.ceu.parts[0].src;
  confere('a parte do trompete aponta para a cópia do computador', /^\/banda\/[0-9a-f]{20}\.pdf$/.test(tp), tp);
  confere('o arquivo da cópia é o PDF da banda', fs.existsSync(path.join(dir, 'site', tp)) && fs.readFileSync(path.join(dir, 'site', tp)).equals(PDF));
  confere('o áudio de estudo também veio', /^\/banda\/.+\.m4a$/.test(d1.songs.ceu.player.mixes.all));
  confere('a partitura editável também veio', /^\/banda\/.+\.musicxml$/.test(d1.songs.ceu.partitura.xml));
  confere('o arquivo que não baixou fica com o endereço da internet', d1.songs.paris.parts[0].src.startsWith(L));
  confere('e o Atualizar avisa e termina com erro', r.code !== 0 && /1 arquivo\(s\) da banda não baixaram/.test(r.out), r.out.slice(-300));
  confere('o resto do show fica como estava', d1.songs.turne.parts[0].src === 'scores/x.pdf' && d1.show.name === 'Show de Teste');
  confere('a cópia do app continua lá', fs.existsSync(path.join(dir, 'site', 'index.html')));

  console.log('Atualizar de novo (o dono baixou os dados de novo: endereços da internet outra vez)');
  fs.writeFileSync(path.join(dir, 'dados.json'), JSON.stringify(dados));
  const antes = pedidos;
  r = await run([path.join(dir, 'servidor.js'), 'atualizar'], { ORIGIN: L });
  confere('só tenta o que falta (nada baixado de novo, só o que falhou)', pedidos - antes === 1, pedidos - antes);
  // a part that changed in the app (new file): the new one comes, the old copy goes away
  const velho = path.join(dir, 'site', JSON.parse(fs.readFileSync(path.join(dir, 'dados.json'), 'utf8')).songs.ceu.parts[1].src);
  dados.songs.ceu.parts[1].src = url('bands/b1/uploads/ceu - Sax v2.pdf');
  delete dados.songs.paris;
  fs.writeFileSync(path.join(dir, 'dados.json'), JSON.stringify(dados));
  r = await run([path.join(dir, 'servidor.js'), 'atualizar'], { ORIGIN: L });
  const d3 = JSON.parse(fs.readFileSync(path.join(dir, 'dados.json'), 'utf8'));
  confere('parte nova baixada e Pronto no fim', /^\/banda\//.test(d3.songs.ceu.parts[1].src) && r.code === 0 && /Agora pode usar sem internet/.test(r.out), r.out.slice(-300));
  confere('a cópia antiga que ninguém usa foi apagada', !fs.existsSync(velho));
  confere('o app da pasta site não foi apagado', fs.existsSync(path.join(dir, 'site', 'index.html')));

  console.log('Sem internet: o servidor entrega a cópia');
  const porta = 18000 + Math.floor(Math.random() * 1000);
  const srv = spawn(process.execPath, [path.join(dir, 'servidor.js')], { env: { ...process.env, PORT: String(porta), NO_OPEN: '1' } });
  let log = ''; srv.stdout.on('data', x => log += x);
  await new Promise(r2 => setTimeout(r2, 800));
  loja.close();   // a internet "cai"
  const got = await new Promise(res => http.get(`http://127.0.0.1:${porta}${d3.songs.ceu.parts[0].src}`, rr => { const b = []; rr.on('data', c => b.push(c)); rr.on('end', () => res({ s: rr.statusCode, t: rr.headers['content-type'], b: Buffer.concat(b) })); }));
  confere('o PDF abre pelo computador do palco', got.s === 200 && got.t === 'application/pdf' && got.b.equals(PDF), JSON.stringify({ s: got.s, t: got.t }));
  confere('sem aviso de arquivo faltando', !/ainda não estão neste computador/.test(log), log);
  srv.kill();

  console.log('dados.json trocado sem rodar o Atualizar: usa as cópias que já tem e avisa do resto');
  dados.songs.nova = { title: 'Música nova', parts: [{ key: 'trompete', name: 'Trompete', src: url('bands/b1/uploads/nova.pdf') }] };
  fs.writeFileSync(path.join(dir, 'dados.json'), JSON.stringify(dados));
  const srv2 = spawn(process.execPath, [path.join(dir, 'servidor.js')], { env: { ...process.env, PORT: String(porta + 1), NO_OPEN: '1' } });
  let log2 = ''; srv2.stdout.on('data', x => log2 += x);
  await new Promise(r2 => setTimeout(r2, 800));
  const api = await new Promise(res => http.get(`http://127.0.0.1:${porta + 1}/api/data`, rr => { let b = ''; rr.on('data', c => b += c); rr.on('end', () => res(JSON.parse(b))); }));
  srv2.kill();
  confere('as músicas que já estavam no computador abrem das cópias', api.songs.ceu.parts.every(p => p.src.startsWith('/banda/')) && api.songs.ceu.player.mixes.all.startsWith('/banda/'));
  confere('avisa que falta 1 arquivo e manda abrir o Atualizar', /1 partitura\(s\) ou áudio\(s\) da banda ainda não estão neste computador/.test(log2) && /Atualizar salvetheapp/.test(log2), log2);

  fs.rmSync(dir, { recursive: true, force: true });
  console.log(`\n${ok} ok, ${falhou} falha(s)`);
  process.exit(falhou ? 1 : 0);
})();
