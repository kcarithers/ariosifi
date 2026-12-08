// Ingest station tracks generated in Gemini (Carbon music model) into the catalog and the R2 bucket.
//
// Input folder layout (a copy of Desktop\ariosifi on Kyle's PC):
//   <folder>/<Station Name>/<anything>.mp3     MP3s saved from Gemini ("Download track > Audio only")
//   <folder>/_loose/<anything>.mp3             optional: files not yet sorted into a station folder
//   <folder>/manifest.json                     optional: { "<relative path>": mtimeMs } to order unmatched files
// Track numbers and metadata come from scripts/gemini-meta/<station-id>.json, read from each station's chat:
//   vids:   [[trackNo, geminiFileName, "m:ss", replyTitle], ...]  (the generated audio, in chat order)
//   tracks: { trackNo: { t, c, g, m, i, b, k, a, s:[E,AD,MC,RC,PI,MV,ATD,BR,WR], x } }  (the station spec)
//   specTrusted: whether spec numbering lines up with the "Generate track NN" prompts
// Each MP3 is matched to a track by Gemini's file name, then (for files Gemini named "output") by download
// order. It is transcoded to AAC (.m4a, like the rest of the catalog), uploaded under spike/media/music/<station>/,
// and added to public/catalog.json with review "pending". Placeholder fixtures of a station are dropped once it
// has a real track. Already-ingested files (same SHA-256) are skipped, so the script can run repeatedly.
//
// Usage: node scripts/ingest-gemini.mjs <folder> [--dry-run] [--no-upload]
import { S3Client, PutObjectCommand, HeadObjectCommand } from '@aws-sdk/client-s3';
import { readFileSync, writeFileSync, readdirSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { join, basename, relative } from 'node:path';
import { tmpdir } from 'node:os';

const pub = new URL('../public/', import.meta.url).pathname;
const metaDir = new URL('./gemini-meta/', import.meta.url).pathname;

// Station-level fallbacks (0..100) when a track has no parsed spec scores: [energy, attention].
const STATION_DEFAULTS = {
  'neural-drift': [25, 15], 'after-hours': [35, 20], 'velvet-room': [40, 25], 'digital-current': [50, 18],
  'cloud-drift': [18, 12], 'ivory-hours': [18, 15], 'quiet-groove': [50, 22], 'nordic-stillness': [15, 10],
  'pacific-flow': [30, 15], 'clear-skies': [28, 15], 'ancient-kingdoms': [30, 18], 'morning-current': [45, 18],
  'orbital-silence': [12, 8],
};

const list = (s) => (s ? String(s).split(/,|;/).map((x) => x.trim()).filter(Boolean) : []);
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const unit = (v) => (typeof v === 'number' ? Math.round(v) / 100 : undefined);
export const slug = (s) => basename(s).replace(/\.(mp3|mp4|m4a)$/i, '').replace(/\s*\(\d+\)$/, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
const titleFromFile = (f) => {
  const s = slug(f);
  if (!s || s === 'output') return null;
  const small = new Set(['a', 'an', 'and', 'at', 'in', 'of', 'on', 'the', 'to', 'for']);
  return s.split('_').map((w, i) => (i && small.has(w) ? w : cap(w))).join(' ').replace(/\bA\.m\b/i, 'A.M.');
};
const stationIdOf = (dirName, stations) =>
  stations.find((s) => s.name.toLowerCase() === dirName.toLowerCase() || s.id === dirName.toLowerCase())?.id;

/** Builds a catalog track from the chat metadata for track n of a station. */
export function toTrack(station, n, meta, durationSec, file, sha256) {
  const nn = String(n).padStart(2, '0');
  const id = `trk-${station}-${nn}`;
  const vid = (meta.vids ?? []).find((v) => v[0] === n) ?? [];
  const spec = meta.specTrusted ? meta.tracks?.[n] ?? {} : {};
  const title = titleFromFile(file) ?? titleFromFile(vid[1] ?? '') ?? vid[3] ?? spec.t ?? meta.titles?.[n] ?? `Track ${nn}`;
  const [main, sub] = (spec.g ?? '').split('/').map((x) => x.trim());
  const genres = [main, ...(sub ? sub.split(/&|,/).map((x) => x.trim()) : [])].filter(Boolean);
  const s = spec.s ?? [];
  const [dE, dA] = STATION_DEFAULTS[station] ?? [30, 20];
  const category = spec.c ?? meta.categories?.find(([, a, b]) => n >= a && n <= b)?.[0];
  const t = {
    id,
    title,
    station,
    genre: main || undefined,
    genres: genres.length ? [...new Set(genres)] : undefined,
    moods: list(spec.m).map(cap),
    activities: list(spec.a).map(cap),
    instruments: list(spec.i).map(cap),
    bpm: spec.b ? parseInt(spec.b, 10) || null : null,
    key: spec.k ? spec.k.split('|')[0].trim() || null : null,
    energy: unit(s[0]) ?? dE / 100,
    attention: unit(s[1]) ?? dA / 100,
    melodicComplexity: unit(s[2]),
    rhythmicComplexity: unit(s[3]),
    percussion: unit(s[4]),
    variation: unit(s[5]),
    atmosphericDepth: unit(s[6]),
    brightness: unit(s[7]),
    warmth: unit(s[8]),
    durationSec,
    url: `media/music/${station}/${id}.m4a`,
    tier: 'free',
    category,
    civilization: spec.x?.Civilization || undefined,
    period: spec.x?.Era || spec.x?.Period || undefined,
    provenance: { source: 'gemini-carbon', file: basename(file), specTitle: spec.t, sha256, tags: s.length ? 'spec' : 'station-default' },
    review: 'pending',
  };
  for (const k of Object.keys(t)) if (t[k] === undefined || (Array.isArray(t[k]) && !t[k].length)) delete t[k];
  for (const k of Object.keys(t.provenance)) if (t.provenance[k] === undefined) delete t.provenance[k];
  if (!t.genre) t.genre = 'Instrumental';
  return t;
}

/** Matches the MP3s of one station to track numbers. Returns [{ n, path }] and the unmatched paths. */
export function matchFiles(meta, files, mtimes = {}) {
  const vids = meta.vids ?? [];
  const taken = new Set();
  const out = [];
  const rest = [];
  for (const f of files) {
    const v = vids.find((x) => slug(x[1]) === slug(f) && slug(f) !== 'output' && !taken.has(x[0]));
    if (v) { taken.add(v[0]); out.push({ n: v[0], path: f }); } else rest.push(f);
  }
  // Files Gemini named "output": assign to the remaining numbers in chat order, oldest download first.
  rest.sort((a, b) => (mtimes[a] ?? 0) - (mtimes[b] ?? 0) || a.localeCompare(b));
  const open = vids.filter((v) => !taken.has(v[0]) && slug(v[1]) === 'output').map((v) => v[0]);
  const unmatched = [];
  for (const f of rest) {
    if (slug(f) === 'output' && open.length) out.push({ n: open.shift(), path: f });
    else unmatched.push(f);
  }
  return { matched: out, unmatched };
}

async function main() {
  const args = process.argv.slice(2);
  const dir = args.find((a) => !a.startsWith('--'));
  const dry = args.includes('--dry-run');
  const upload = !args.includes('--no-upload') && !dry;
  if (!dir) throw new Error('usage: ingest-gemini.mjs <folder> [--dry-run] [--no-upload]');

  const catalogPath = join(pub, 'catalog.json');
  const catalog = JSON.parse(readFileSync(catalogPath, 'utf8'));
  const stations = JSON.parse(readFileSync(join(pub, 'catalog/stations.json'), 'utf8'));
  const mtimes = existsSync(join(dir, 'manifest.json')) ? JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')) : {};
  const seen = new Set(catalog.tracks.map((t) => t.provenance?.sha256).filter(Boolean));

  let s3, bucket;
  if (upload) {
    const envFile = new URL('../../.env.local', import.meta.url);
    if (existsSync(envFile))
      for (const line of readFileSync(envFile, 'utf8').split('\n')) {
        const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
        if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
      }
    const { R2_ACCOUNT_ENDPOINT, R2_BUCKET, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY } = process.env;
    if (!R2_ACCOUNT_ENDPOINT || !R2_BUCKET || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY) throw new Error('R2_* env vars missing');
    bucket = R2_BUCKET;
    s3 = new S3Client({ region: 'auto', endpoint: R2_ACCOUNT_ENDPOINT, credentials: { accessKeyId: R2_ACCESS_KEY_ID, secretAccessKey: R2_SECRET_ACCESS_KEY } });
  }

  // Group MP3s by station: station folders first, then loose files matched by Gemini file name.
  const byStation = {};
  const metas = {};
  for (const s of stations) {
    const p = join(metaDir, `${s.id}.json`);
    if (existsSync(p)) metas[s.id] = JSON.parse(readFileSync(p, 'utf8'));
  }
  const mp3s = (d) => (existsSync(d) ? readdirSync(d).filter((f) => /\.mp3$/i.test(f)).map((f) => join(d, f)) : []);
  for (const d of readdirSync(dir)) {
    if (!statSync(join(dir, d)).isDirectory() || d === '_loose') continue;
    const id = stationIdOf(d, stations);
    if (!id) { console.warn('unknown station folder', d); continue; }
    (byStation[id] ??= []).push(...mp3s(join(dir, d)));
  }
  for (const f of mp3s(join(dir, '_loose'))) {
    const hits = Object.entries(metas).filter(([, m]) => (m.vids ?? []).some((v) => slug(v[1]) === slug(f) && slug(f) !== 'output'));
    if (hits.length === 1) (byStation[hits[0][0]] ??= []).push(f);
    else console.warn(`loose file ${basename(f)}: ${hits.length ? 'matches several stations' : 'no station match'}, skipped`);
  }

  const out = join(tmpdir(), 'ariosifi-ingest');
  mkdirSync(out, { recursive: true });
  const index = new Map(catalog.tracks.map((t, i) => [t.id, i]));
  const report = { added: [], updated: [], skipped: [], unmatched: [] };
  const touched = new Set();
  for (const [station, files] of Object.entries(byStation)) {
    const meta = metas[station] ?? { vids: [], tracks: {} };
    const rel = (f) => relative(dir, f).replaceAll('\\', '/');
    const fresh = files.filter((f) => !seen.has(createHash('sha256').update(readFileSync(f)).digest('hex')));
    report.skipped.push(...files.filter((f) => !fresh.includes(f)).map(rel));
    const mt = Object.fromEntries(fresh.map((f) => [f, mtimes[rel(f)] ?? statSync(f).mtimeMs]));
    const { matched, unmatched } = matchFiles(meta, fresh, mt);
    report.unmatched.push(...unmatched.map(rel));
    for (const { n, path } of matched) {
      const sha256 = createHash('sha256').update(readFileSync(path)).digest('hex');
      const id = `trk-${station}-${String(n).padStart(2, '0')}`;
      const m4a = join(out, `${id}.m4a`);
      execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', path, '-vn', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', m4a]);
      const durationSec = Math.round(parseFloat(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', m4a]).toString()) * 10) / 10;
      const track = toTrack(station, n, meta, durationSec, path, sha256);
      if (upload) {
        const body = readFileSync(m4a);
        await s3.send(new PutObjectCommand({ Bucket: bucket, Key: 'spike/' + track.url, Body: body, ContentType: 'audio/mp4', CacheControl: 'public, max-age=86400' }));
      }
      if (index.has(id)) {
        const prev = catalog.tracks[index.get(id)];
        catalog.tracks[index.get(id)] = { ...track, review: prev.provenance?.source === 'gemini-carbon' ? prev.review : track.review };
        report.updated.push(`${id} ${track.title}`);
      } else {
        index.set(id, catalog.tracks.push(track) - 1);
        report.added.push(`${id} ${track.title}`);
      }
      seen.add(sha256);
      touched.add(station);
    }
  }

  const before = catalog.tracks.length;
  catalog.tracks = catalog.tracks.filter((t) => !(touched.has(t.station) && t.provenance?.source?.startsWith('synthetic')));
  const dropped = before - catalog.tracks.length;
  catalog.tracks.sort((a, b) => a.station.localeCompare(b.station) || a.id.localeCompare(b.id));
  console.log(JSON.stringify({ ...report, placeholdersDropped: dropped, total: catalog.tracks.length }, null, 1));
  if (dry || (!report.added.length && !report.updated.length && !dropped)) return;
  writeFileSync(catalogPath, JSON.stringify(catalog, null, 2) + '\n');
  if (upload) {
    await s3.send(new PutObjectCommand({ Bucket: bucket, Key: 'spike/catalog.json', Body: readFileSync(catalogPath), ContentType: 'application/json', CacheControl: 'public, max-age=60' }));
    console.log('uploaded spike/catalog.json');
  }
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
