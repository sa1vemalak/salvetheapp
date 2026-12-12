#!/usr/bin/env node
/* salvetheapp, modo local (Mac Intel/Apple e Windows).
   node servidor.js            -> serves the app on this computer's network (no internet needed) and passes Logic's position to the iPads
   node servidor.js atualizar  -> downloads the latest app, scores, audio and Logic alignment from the internet (run with internet)
   Needs only Node.js, no other installs. */
'use strict';
const http = require('http'), https = require('https'), fs = require('fs'), path = require('path'), os = require('os'), crypto = require('crypto');

const HERE = __dirname;
const SITE = path.join(HERE, 'site');
const DATA = path.join(HERE, 'dados.json');
const PORT = +(process.env.PORT || 8080);
const ORIGIN = process.env.ORIGIN || 'https://salvetheapp-3cceb.web.app';
const FS_API = 'https://firestore.googleapis.com/v1/projects/salvetheapp-3cceb/databases/(default)/documents';
const API_KEY = 'AIzaSyDItCDsH2QN_DCVHfnK27qkQTVu0WJcf90';  // public web key of the app (read-only by the database rules)
const COLLECTIONS = ['songs', 'layout', 'logic', 'ann'];

/* ---------------- atualizar (needs internet) ---------------- */
function get(url, asBuffer) {
  return new Promise((ok, bad) => {
    (url.startsWith('http:') ? http : https).get(url, res => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) { res.resume(); return get(new URL(res.headers.location, url).href, asBuffer).then(ok, bad); }
      if (res.statusCode !== 200) { res.resume(); return bad(new Error(url + ' -> ' + res.statusCode)); }
      const parts = []; res.on('data', c => parts.push(c)); res.on('end', () => { const b = Buffer.concat(parts); ok(asBuffer ? b : b.toString('utf8')); });
    }).on('error', bad);
  });
}
function unv(v) {
  const [k, x] = Object.entries(v)[0];
  if (k === 'mapValue') return Object.fromEntries(Object.entries(x.fields || {}).map(([a, b]) => [a, unv(b)]));
  if (k === 'arrayValue') return (x.values || []).map(unv);
  if (k === 'integerValue') return Number(x);
  if (k === 'nullValue') return null;
  return x;
}
// the online database keeps arrays-inside-arrays as { __a: [...] }
const dec = v => Array.isArray(v) ? v.map(dec) : v && typeof v === 'object' ? (Object.keys(v).length === 1 && Array.isArray(v.__a) ? dec(v.__a) : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, dec(x)]))) : v;

async function atualizar() {
  console.log('Baixando os dados (músicas, alinhamento com a DAW)…');
  // the band's data is private now: it comes from the app (Banda › Modo local › Baixar dados deste show)
  if (fs.existsSync(DATA) && JSON.parse(fs.readFileSync(DATA, 'utf8')).show) {
    console.log('  usando o dados.json baixado do app (' + JSON.parse(fs.readFileSync(DATA, 'utf8')).show.name + ').');
    await baixarArquivos(true);
    return baixarBanda();
  }
  const all = {};
  for (const col of COLLECTIONS) {
    all[col] = {};
    let token = '';
    do {
      const j = JSON.parse(await get(`${FS_API}/${col}?pageSize=300&key=${API_KEY}${token ? '&pageToken=' + encodeURIComponent(token) : ''}`));
      for (const d of j.documents || []) all[col][d.name.split('/').pop()] = dec(Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, unv(v)])));
      token = j.nextPageToken || '';
    } while (token);
  }
  delete (all.logic || {}).live; delete (all.logic || {}).debug;
  fs.writeFileSync(DATA, JSON.stringify(all));
  console.log('  ok:', Object.entries(all).map(([k, v]) => `${Object.keys(v).length} ${k}`).join(', '));
  return baixarArquivos();
}
async function baixarArquivos(banda) {
  console.log('Baixando o app, partituras e áudios (a primeira vez demora: ~700 MB)…');
  const man = JSON.parse(await get(`${ORIGIN}/local/manifest.json?${Date.now()}`));
  let n = 0, got = 0, bytes = 0;
  for (const f of man.files) {
    const dest = path.join(SITE, f.to || f.path);
    n++;
    const have = fs.existsSync(dest) && fs.statSync(dest).size === f.size &&
      (!f.md5 || crypto.createHash('md5').update(fs.readFileSync(dest)).digest('hex') === f.md5);
    if (have) continue;
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    const b = await get(`${ORIGIN}/${f.path.split('/').map(encodeURIComponent).join('/')}`, true);
    fs.writeFileSync(dest, b); got++; bytes += b.length;
    process.stdout.write(`\r  ${n}/${man.files.length} arquivos · baixados ${got} (${Math.round(bytes / 1e6)} MB)   `);
  }
  // remove files that are no longer part of the app
  const keep = new Set(man.files.map(f => path.join(SITE, f.to || f.path)));
  const walk = d => fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]) : [];
  walk(SITE).filter(f => !keep.has(f) && !f.startsWith(BANDA + path.sep)).forEach(f => fs.unlinkSync(f));   // banda/: baixarBanda
  // the program itself (this file) also gets the new version: new things for the show (the conductor's commands)
  // arrive with "Atualizar", without downloading the .zip again
  try {
    const novo = await get(`${ORIGIN}/local/servidor.js?${Date.now()}`);
    const compila = t => { try { new (require('vm').Script)(t.replace(/^#!.*/, ''), { filename: 'servidor.js' }); return true; } catch { return false; } };
    if (novo.startsWith('#!/usr/bin/env node') && novo.includes('salvetheapp, modo local') && novo !== fs.readFileSync(__filename, 'utf8') && compila(novo)) {
      fs.writeFileSync(__filename + '.novo', novo); fs.renameSync(__filename + '.novo', __filename);
      console.log('\n  o programa do modo local também foi atualizado (se ele estiver aberto, feche e abra de novo).');
    }
  } catch { /* the old program keeps working */ }
  console.log(banda ? `\n  app na versão ${man.version}.` : `\nPronto. Versão ${man.version}. Agora pode usar sem internet.`);
}

// the band's own files (PDFs, study audio, the editable score) live in the app's online storage, and dados.json only has
// their addresses: they come to this computer too, and dados.json points to the copies, so the show opens with no internet
const BANDA = path.join(SITE, 'banda');
const ARQ = /^https?:\/\/[^/]+\/v0\/b\/[^/]+\/o\/([^?#]+)/;   // a download address of the online storage
const fora = d => { const n = new Set(); const achar = v => { if (typeof v === 'string') { if (ARQ.test(v)) n.add(v); } else if (v && typeof v === 'object') Object.values(v).forEach(achar); }; achar(d); return n; };
const copia = u => {   // the name of an address's copy on this computer
  let ext = path.extname(decodeURIComponent(ARQ.exec(u)[1])).toLowerCase();
  if (!/^\.[a-z0-9]{1,8}$/.test(ext)) ext = '.bin';
  return crypto.createHash('sha1').update(u).digest('hex').slice(0, 20) + ext;
};
const troca = (v, novo) => typeof v === 'string' ? (novo.get(v) || v) : Array.isArray(v) ? v.map(x => troca(x, novo)) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, troca(x, novo)])) : v;
async function baixarBanda() {
  const d = JSON.parse(fs.readFileSync(DATA, 'utf8'));
  const urls = [...fora(d)], novo = new Map();
  console.log(`Baixando as partituras e os áudios da banda (${urls.length} arquivos)…`);
  fs.mkdirSync(BANDA, { recursive: true });
  let got = 0, bytes = 0, falhas = 0;
  for (const [i, u] of urls.entries()) {
    const nome = copia(u), dest = path.join(BANDA, nome);
    try {
      if (!fs.existsSync(dest)) { const b = await get(u, true); fs.writeFileSync(dest + '.parte', b); fs.renameSync(dest + '.parte', dest); got++; bytes += b.length; }
      novo.set(u, '/banda/' + nome);
    } catch { falhas++; }
    process.stdout.write(`\r  ${i + 1}/${urls.length} arquivos · baixados ${got} (${Math.round(bytes / 1e6)} MB)   `);
  }
  // dados.json now points to the copies on this computer (written whole, then swapped, so a cut never leaves it broken)
  const d2 = troca(d, novo);
  fs.writeFileSync(DATA + '.novo', JSON.stringify(d2)); fs.renameSync(DATA + '.novo', DATA);
  // copies no song uses any more go away
  const usados = new Set(); const achar = v => { if (typeof v === 'string') { if (v.startsWith('/banda/')) usados.add(v.slice(7)); } else if (v && typeof v === 'object') Object.values(v).forEach(achar); }; achar(d2);
  fs.readdirSync(BANDA).filter(f => !usados.has(f)).forEach(f => fs.unlinkSync(path.join(BANDA, f)));
  if (falhas) { console.log(`\n  ${falhas} arquivo(s) da banda não baixaram. Sem internet eles não abrem: confira a internet e abra o Atualizar de novo.`); process.exitCode = 1; }
  else console.log('\nPronto. As partituras e os áudios da banda também estão neste computador. Agora pode usar sem internet.');
}

/* ---------------- servidor local (no internet needed) ---------------- */
// the conductor's command, as any device of the band's network may send it: only these fields, with sane values
function regente(d) {
  if (!d || typeof d !== 'object' || Array.isArray(d)) return null;
  const song = d.song, bar = d.bar == null ? null : d.bar, t = d.t;
  if (typeof song !== 'string' || !song || song.length > 120) return null;
  if (bar !== null && !(Number.isInteger(bar) && bar >= 0 && bar <= 100000)) return null;
  if (!Number.isFinite(t) || t <= 0) return null;
  const txt = (v, n) => typeof v === 'string' ? v.slice(0, n) : '';
  const out = { song, bar, by: txt(d.by, 64), nome: txt(d.nome, 80), t: Math.round(t) };
  // the count (the pages turn by themselves): where the band is in the song's time line, its tempo and how far to go
  const inteiro = v => Number.isInteger(v) && v >= 0 && v <= 20000;
  if (d.idx != null) { if (!inteiro(d.idx)) return null; out.idx = d.idx; }
  if (d.ritmo != null) { if (!(Number.isFinite(d.ritmo) && d.ritmo >= 0.1 && d.ritmo <= 5)) return null; out.ritmo = d.ritmo; }
  if (d.ate != null) { if (!inteiro(d.ate)) return null; out.ate = d.ate; }
  if (d.pos != null) { if (!(Number.isFinite(d.pos) && d.pos >= 0 && d.pos <= 100000)) return null; out.pos = d.pos; }
  if (d.tempos != null) { if (!(Number.isInteger(d.tempos) && d.tempos >= 0 && d.tempos <= 32)) return null; out.tempos = d.tempos; }
  return out;
}
function ips() {
  return Object.values(os.networkInterfaces()).flat().filter(i => i && i.family === 'IPv4' && !i.internal).map(i => i.address);
}
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.pdf': 'application/pdf',
  '.mp4': 'video/mp4', '.m4a': 'audio/mp4', '.wav': 'audio/wav', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg', '.flac': 'audio/flac', '.ogg': 'audio/ogg', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.musicxml': 'application/vnd.recordare.musicxml+xml', '.xml': 'application/xml', '.mxl': 'application/vnd.recordare.musicxml' };

function serve() {
  if (!fs.existsSync(path.join(SITE, 'index.html')) || !fs.existsSync(DATA)) {
    console.log('\nAinda não há uma cópia do app neste computador. Com internet, abra primeiro "Atualizar salvetheapp".\n');
    process.exit(1);
  }
  let db = JSON.parse(fs.readFileSync(DATA, 'utf8'));
  delete db.regente;
  // dados.json swapped without "Atualizar": the files this computer already has are used; only the others are missing
  const tem = new Map([...fora(db)].filter(u => fs.existsSync(path.join(BANDA, copia(u)))).map(u => [u, '/banda/' + copia(u)]));
  if (tem.size) db = troca(db, tem);
  const faltam = fora(db).size;
  if (faltam) console.log(`\n  Atenção: ${faltam} partitura(s) ou áudio(s) da banda ainda não estão neste computador e não abrem sem internet.\n  Com internet, abra o "Atualizar salvetheapp" uma vez (depois de trocar o dados.json).`);   // the conductor's last bar is only for the show that is happening
  const clients = new Set();
  let saveT = null;
  const save = () => { clearTimeout(saveT); saveT = setTimeout(() => {
    const keep = JSON.parse(JSON.stringify(db)); if (keep.logic) { delete keep.logic.live; delete keep.logic.debug; } delete keep.regente;
    fs.writeFile(DATA, JSON.stringify(keep), () => {});
  }, 2000); };
  const broadcast = m => { const line = `data: ${JSON.stringify(m)}\n\n`; clients.forEach(res => res.write(line)); };

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    const p = decodeURIComponent(url.pathname);
    if (p === '/api/data') { res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); return res.end(JSON.stringify(db)); }
    if (p === '/api/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
      res.write('retry: 1000\n\n'); clients.add(res);
      req.on('close', () => clients.delete(res));
      return;
    }
    if (p === '/api/doc' && req.method === 'POST') {
      // only the Mac itself may change things; the other devices of the band's network only send the conductor's bar
      // (Regente: song + bar, nothing else, never saved in dados.json)
      const local = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
      let body = ''; req.on('data', c => { body += c; if (body.length > (local ? 5e6 : 4e3)) req.destroy(); });
      req.on('end', () => {
        try {
          let { col, id, data } = JSON.parse(body);
          if (typeof col !== 'string' || typeof id !== 'string') throw new Error('bad');
          if (col === 'regente') { if (id !== 'agora' || !(data = regente(data))) throw new Error('bad'); }
          else if (!local) { res.writeHead(403); return res.end(); }
          db[col] = db[col] || {};
          if (data === null) delete db[col][id]; else db[col][id] = data;
          broadcast({ col, id, data });
          if (!(col === 'logic' && (id === 'live' || id === 'debug')) && col !== 'regente') save();
          res.writeHead(200); res.end('{}');
        } catch { res.writeHead(400); res.end(); }
      });
      return;
    }
    // files
    let f = path.normalize(path.join(SITE, p === '/' ? 'index.html' : p));
    if (!f.startsWith(SITE)) { res.writeHead(403); return res.end(); }
    fs.stat(f, (err, st) => {
      if (err || !st.isFile()) { res.writeHead(404); return res.end('não encontrado'); }
      const type = TYPES[path.extname(f).toLowerCase()] || 'application/octet-stream';
      const range = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
      const head = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': /\.(mp4|pdf|wav)$/.test(f) ? 'max-age=3600' : 'no-cache' };
      if (range) {
        const s = range[1] ? +range[1] : Math.max(0, st.size - +range[2]);
        const e = range[1] && range[2] ? Math.min(+range[2], st.size - 1) : st.size - 1;
        res.writeHead(206, { ...head, 'Content-Range': `bytes ${s}-${e}/${st.size}`, 'Content-Length': e - s + 1 });
        return fs.createReadStream(f, { start: s, end: e }).pipe(res);
      }
      res.writeHead(200, { ...head, 'Content-Length': st.size });
      fs.createReadStream(f).pipe(res);
    });
  });
  setInterval(() => clients.forEach(res => res.write(': ok\n\n')), 15000);
  server.listen(PORT, '0.0.0.0', () => {
    const list = ips();
    console.log('\n  salvetheapp · modo local ligado\n');
    console.log(`  Neste computador (Chrome ou Edge):  http://localhost:${PORT}`);
    list.forEach(ip => console.log(`  Nos iPads e celulares:             http://${ip}:${PORT}`));
    if (!list.length) console.log('  (este computador ainda não está em nenhuma rede Wi-Fi)');
    console.log('\n  Deixe esta janela aberta durante o ensaio. Para desligar, feche a janela.\n');
    if (!process.env.NO_OPEN) {
      const url = `http://localhost:${PORT}`, cp = require('child_process');
      if (process.platform === 'darwin') cp.exec(`open -a "Google Chrome" ${url} || open ${url}`);
      else if (process.platform === 'win32') cp.exec(`start "" chrome ${url} || start "" msedge ${url} || start "" ${url}`);
      else cp.exec(`xdg-open ${url}`);
    }
  });
}

if (process.argv[2] === 'atualizar') atualizar().catch(e => { console.error('\nNão consegui atualizar:', e.message, /403/.test(e.message) ? '\nOs dados da banda agora são privados. No app, toque em Banda › Modo local › "Baixar dados deste show", coloque o dados.json nesta pasta e rode o Atualizar de novo.' : '\nConfira a internet e tente de novo.'); process.exit(1); });
else serve();
