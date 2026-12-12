// Local server for store-media capture: serves the built app (dist/) and answers /r2/spike/* from disk,
// so screenshots and the demo video show the real 600+ track catalog without touching the bucket.
//   AUDIO_DIR  folder of the original Gemini MP3s (any depth); a track plays its own file when found there,
//              otherwise a fallback MP3 from that folder. Ambient loops come from public/media/ambient.
// Usage: AUDIO_DIR=~/zips node scripts/store-media/serve.mjs [port]
import { createReadStream, readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve } from 'node:path';

const web = resolve(import.meta.dirname, '../..');
const dist = join(web, 'dist');
const port = +(process.argv[2] || 4180);
const audioDir = process.env.AUDIO_DIR;

const catalog = JSON.parse(readFileSync(join(web, 'media/catalog.json'), 'utf8'));
const mp3s = new Map();
const walk = (d) => {
  for (const e of readdirSync(d, { withFileTypes: true })) {
    const p = join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.mp3$/i.test(e.name)) mp3s.set(e.name, p);
  }
};
if (audioDir) walk(audioDir);
const byUrl = new Map();
for (const t of catalog.tracks) {
  const f = t.provenance?.file && mp3s.get(t.provenance.file);
  if (f) byUrl.set(t.url, f);
}
const fallback = [...mp3s.values()][0];
console.log(`tracks with their own audio: ${byUrl.size}/${catalog.tracks.length}`);

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.m4a': 'audio/mp4', '.mp3': 'audio/mpeg', '.ico': 'image/x-icon' };

function send(req, res, file, type) {
  const size = statSync(file).size;
  const range = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
  const headers = { 'content-type': type || TYPES[extname(file)] || 'application/octet-stream', 'accept-ranges': 'bytes', 'cache-control': 'no-store' };
  if (range) {
    const start = range[1] ? +range[1] : 0;
    const end = range[2] ? Math.min(+range[2], size - 1) : size - 1;
    res.writeHead(206, { ...headers, 'content-range': `bytes ${start}-${end}/${size}`, 'content-length': end - start + 1 });
    createReadStream(file, { start, end }).pipe(res);
  } else {
    res.writeHead(200, { ...headers, 'content-length': size });
    createReadStream(file).pipe(res);
  }
}

createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (path === '/__store-media/have.json') {
    const ids = catalog.tracks.filter((t) => byUrl.has(t.url)).map((t) => t.id);
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(ids));
    return;
  }
  if (path === '/r2/spike/catalog.json') return send(req, res, join(web, 'media/catalog.json'));
  if (path.startsWith('/r2/spike/')) {
    const rel = path.slice('/r2/spike/'.length);
    if (rel.startsWith('media/ambient/')) {
      const f = join(web, 'public', rel);
      if (existsSync(f)) return send(req, res, f);
    }
    const f = byUrl.get(rel) || (rel.startsWith('media/music/') ? fallback : null);
    if (f) return send(req, res, f, 'audio/mpeg');
    res.writeHead(404).end();
    return;
  }
  let f = join(dist, path);
  if (!f.startsWith(dist) || !existsSync(f) || statSync(f).isDirectory()) f = join(dist, 'index.html');
  send(req, res, f);
}).listen(port, () => console.log(`store-media server on http://localhost:${port}`));
