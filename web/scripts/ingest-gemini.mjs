// Ingest station tracks generated in Gemini (Carbon music model) into the catalog and the R2 bucket.
//
// Gemini ignored the per-track plans in the station chats, so tags are NOT taken from those plans:
//  - title: Gemini's song name, from the MP3 file name
//  - station-level tags: genres, typical instruments and activities from the station brief (STATION_TAGS)
//  - per-track placement: measured from the audio by scripts/analyze_audio.py (tempo, loudness, onset rate,
//    percussive share, spectral centroid, harmonic movement, loudness variation). Energy, attention and the
//    0..1 descriptors are percentile ranks across every Gemini track in the catalog, so they re-balance as
//    stations grow. Raw measurements are kept on each track under `analysis`.
//  - review: "pending" until Kyle approves a track
// Tracks the vocal screen flags (YAMNet speech/singing classes in more than 5% of frames) are never imported;
// tracks with only a brief voice-like moment are imported as review "quarantined" (not played) for a listen.
//
// Input: <stage>/<Station Name>/<Song_Name>.mp3 and <analysis.json> from analyze_audio.py.
// Output: AAC .m4a at spike/media/music/<station>/<id>.m4a in R2, entries in media/catalog.json (the live
// catalog, uploaded as the bucket's spike/catalog.json). Placeholder fixtures of a station are dropped once it has real tracks.
// Re-running is safe: files already imported (same SHA-256) are skipped.
//
// Usage: node scripts/ingest-gemini.mjs <stage> <analysis.json> [--dry-run] [--no-upload] [--vocal-threshold=0.05]
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { readFileSync, writeFileSync, readdirSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const pub = new URL('../public/', import.meta.url).pathname;
// The live catalog served from the bucket. public/catalog.json stays the local fixture catalog for dev and tests.
const liveCatalog = new URL('../media/catalog.json', import.meta.url).pathname;

/** Station-level tags from each station's brief (genre, typical instruments, suited activities). */
export const STATION_TAGS = {
  'neural-drift': { genres: ['Ambient Electronic', 'Downtempo'], instruments: ['Analog synth pads', 'Sub bass', 'Soft pulses'], activities: ['Deep work', 'Coding', 'Research'] },
  'after-hours': { genres: ['Lo-fi Hip-Hop', 'Downtempo'], instruments: ['Electric piano', 'Mellow drums', 'Bass'], activities: ['Studying', 'Writing', 'Late-night work'] },
  'velvet-room': { genres: ['Jazz', 'Cool Jazz'], instruments: ['Piano', 'Upright bass', 'Brushed drums', 'Saxophone'], activities: ['Reading', 'Writing', 'Creative work'] },
  'digital-current': { genres: ['Minimal Techno', 'Progressive Electronic'], instruments: ['Synthesizers', 'Drum machine', 'Bass'], activities: ['Coding', 'Engineering', 'Analytical work'] },
  'cloud-drift': { genres: ['Ambient', 'Atmospheric'], instruments: ['Pads', 'Felt piano', 'Strings'], activities: ['Reading', 'Reflection', 'Deep work'] },
  'ivory-hours': { genres: ['Modern Classical', 'Solo Piano'], instruments: ['Piano'], activities: ['Reading', 'Writing', 'Studying'] },
  'quiet-groove': { genres: ['Funk', 'Soul', 'Jazz-Funk'], instruments: ['Electric piano', 'Bass guitar', 'Drums', 'Guitar'], activities: ['Routine work', 'Design', 'Admin'] },
  'nordic-stillness': { genres: ['Nordic Folk', 'Acoustic Ambient'], instruments: ['Acoustic guitar', 'Strings', 'Piano', 'Pads'], activities: ['Reading', 'Deep work', 'Reflection'] },
  'pacific-flow': { genres: ['Tropical', 'Organic Downtempo'], instruments: ['Nylon guitar', 'Electric piano', 'Light percussion'], activities: ['Creative work', 'Planning', 'Relaxed work'] },
  'clear-skies': { genres: ['Indie Folk', 'Acoustic'], instruments: ['Acoustic guitar', 'Piano', 'Strings'], activities: ['Writing', 'Routine work', 'Morning focus'] },
  'ancient-kingdoms': { genres: ['Historical World', 'Cinematic Ambient'], instruments: ['Harp', 'Wooden flutes', 'Lute', 'Hand percussion'], activities: ['Deep work', 'Strategy', 'Reading'] },
  'morning-current': { genres: ['Melodic Electronic', 'Uplifting Downtempo'], instruments: ['Synthesizers', 'Electric piano', 'Light drums'], activities: ['Starting the day', 'Coding', 'Design'] },
  'orbital-silence': { genres: ['Space Ambient', 'Drone'], instruments: ['Synth pads', 'Drones', 'Textures'], activities: ['Deep work', 'Research', 'Reading'] },
  unbroken: { genres: ['Minimalism', 'Repetitive Music'], instruments: ['Piano', 'Mallets', 'Synth pulses'], activities: ['Deep work', 'Coding', 'Flow'] },
  'soft-analog': { genres: ['Vintage Synth', 'Synthwave Ambient'], instruments: ['Analog synthesizers', 'Drum machine'], activities: ['Creative work', 'Coding', 'Evening work'] },
  'sakura-rain': { genres: ['Japanese Instrumental', 'Ambient Fusion'], instruments: ['Koto', 'Shakuhachi', 'Piano', 'Pads'], activities: ['Reading', 'Writing', 'Calm focus'] },
  'amber-meridian': { genres: ['Middle Eastern Fusion', 'North African', 'Persian'], instruments: ['Oud', 'Ney', 'Hand percussion', 'Strings'], activities: ['Creative work', 'Planning', 'Deep work'] },
  'quiet-wonder': { genres: ['Cinematic Indie Folk', 'Chamber Music'], instruments: ['Piano', 'Strings', 'Acoustic guitar'], activities: ['Writing', 'Reflection', 'Creative work'] },
  'open-roads': { genres: ['Instrumental Indie Rock', 'Alternative'], instruments: ['Electric guitar', 'Bass', 'Drums'], activities: ['Routine work', 'Energy boost', 'Admin'] },
  'bossa-breeze': { genres: ['Bossa Nova', 'Latin Jazz'], instruments: ['Nylon guitar', 'Piano', 'Brushed percussion', 'Bass'], activities: ['Relaxed work', 'Writing', 'Afternoon focus'] },
};

export const slug = (s) => s.replace(/\.(mp3|mp4|m4a)$/i, '').replace(/\s*\(\d+\)$/, '').replace(/#U00f8/gi, 'o').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
export function titleFromFile(f) {
  const base = f.replace(/\.(mp3|mp4|m4a)$/i, '').replace(/\s*\(\d+\)$/, '').replace(/#U00f8/gi, 'ø').replace(/_s_/g, "'s_");
  const small = new Set(['a', 'an', 'and', 'at', 'in', 'of', 'on', 'the', 'to', 'for', 'from', 'over', 'by']);
  return base
    .split(/[_\s]+/)
    .filter(Boolean)
    .map((w, i) => (i && small.has(w.toLowerCase()) ? w.toLowerCase() : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(' ');
}

/** Percentile rank of v within xs, mapped to 0.05..0.95. */
const rank = (xs, v) => {
  if (xs.length < 2) return 0.5;
  const below = xs.filter((x) => x < v).length + xs.filter((x) => x === v).length / 2;
  return Math.round((0.05 + 0.9 * (below / xs.length)) * 100) / 100;
};
const zscore = (xs, v) => {
  const m = xs.reduce((a, b) => a + b, 0) / xs.length;
  const sd = Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / xs.length) || 1;
  return (v - m) / sd;
};

/** Sets the measured tags of every Gemini track from the raw analysis of all of them. */
export function placeAll(tracks) {
  const A = tracks.map((t) => t.analysis);
  const col = (k) => A.map((a) => a[k]);
  const beat = (a) => (a.pulse >= 0.12 ? a.tempo : 60);
  const c = { loud: col('loud'), onsetRate: col('onsetRate'), perc: col('perc'), tempo: A.map(beat), chromaFlux: col('chromaFlux'), loudVar: col('loudVar'), centroid: col('centroid') };
  const energyRaw = A.map((a) => 0.35 * zscore(c.loud, a.loud) + 0.25 * zscore(c.onsetRate, a.onsetRate) + 0.2 * zscore(c.perc, a.perc) + 0.2 * zscore(c.tempo, beat(a)));
  const attnRaw = A.map((a) => 0.4 * zscore(c.chromaFlux, a.chromaFlux) + 0.3 * zscore(c.loudVar, a.loudVar) + 0.3 * zscore(c.onsetRate, a.onsetRate));
  tracks.forEach((t, i) => {
    const a = A[i];
    t.energy = rank(energyRaw, energyRaw[i]);
    t.attention = rank(attnRaw, attnRaw[i]);
    t.brightness = rank(c.centroid, a.centroid);
    t.warmth = Math.round((1 - t.brightness) * 100) / 100;
    t.percussion = rank(c.perc, a.perc);
    t.rhythmicComplexity = rank(c.onsetRate, a.onsetRate);
    t.melodicComplexity = rank(c.chromaFlux, a.chromaFlux);
    t.variation = rank(c.loudVar, a.loudVar);
    t.bpm = a.pulse >= 0.12 ? Math.round(a.tempo) : null;
    const moods = [t.energy < 0.35 ? 'Calm' : t.energy > 0.7 ? 'Energetic' : 'Steady'];
    if (t.brightness > 0.65) moods.push('Bright');
    else if (t.brightness < 0.35) moods.push('Warm');
    if (t.percussion < 0.3) moods.push('Spacious');
    if (t.attention < 0.3) moods.push('Unobtrusive');
    t.moods = moods;
  });
}

export function toTrack(station, file, a, sha256) {
  const tags = STATION_TAGS[station] ?? { genres: ['Instrumental'], instruments: [], activities: [] };
  const id = `trk-${station}-${slug(file)}`;
  return {
    id,
    title: titleFromFile(file),
    station,
    genre: tags.genres[0],
    genres: tags.genres,
    activities: tags.activities,
    instruments: tags.instruments,
    bpm: null,
    energy: 0.5,
    attention: 0.5,
    durationSec: a.dur,
    url: `media/music/${station}/${id}.m4a`,
    tier: 'free',
    analysis: { tempo: a.tempo, pulse: a.pulse, loud: a.loud, onsetRate: a.onsetRate, perc: a.perc, centroid: a.centroid, chromaFlux: a.chromaFlux, loudVar: a.loudVar, vocalFrac: a.vocalFrac, vocalMax: a.vocalMax },
    provenance: { source: 'gemini-carbon', file, sha256, tags: 'station + audio analysis' },
    // A brief voice-like moment (score > 0.5 in any ~1 s frame) holds the track back until someone listens.
    review: a.vocalMax > 0.5 ? 'quarantined' : 'pending',
  };
}

async function main() {
  const args = process.argv.slice(2);
  const [dir, analysisPath] = args.filter((a) => !a.startsWith('--'));
  const dry = args.includes('--dry-run');
  const upload = !args.includes('--no-upload') && !dry;
  const vocalMax = parseFloat((args.find((a) => a.startsWith('--vocal-threshold=')) ?? '=0.05').split('=')[1]);
  if (!dir || !analysisPath) throw new Error('usage: ingest-gemini.mjs <stage> <analysis.json> [--dry-run] [--no-upload]');
  const analysis = JSON.parse(readFileSync(analysisPath, 'utf8'));
  const catalogPath = existsSync(liveCatalog) ? liveCatalog : join(pub, 'catalog.json');
  const catalog = JSON.parse(readFileSync(catalogPath, 'utf8'));
  const stations = JSON.parse(readFileSync(join(pub, 'catalog/stations.json'), 'utf8'));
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

  const out = join(tmpdir(), 'ariosifi-ingest');
  mkdirSync(out, { recursive: true });
  const report = { added: [], skippedVocals: [], skippedSeen: [], notAnalyzed: [], unknownStation: [] };
  const touched = new Set();
  const ids = new Set(catalog.tracks.map((t) => t.id));
  for (const folder of readdirSync(dir).sort()) {
    if (!statSync(join(dir, folder)).isDirectory()) continue;
    const station = stations.find((s) => s.name.toLowerCase() === folder.toLowerCase())?.id;
    if (!station) { report.unknownStation.push(folder); continue; }
    for (const file of readdirSync(join(dir, folder)).filter((f) => /\.mp3$/i.test(f)).sort()) {
      const key = `${folder}/${file}`;
      const a = analysis[key];
      if (!a) { report.notAnalyzed.push(key); continue; }
      if (a.vocalFrac > vocalMax) { report.skippedVocals.push(`${key} (${Math.round(a.vocalFrac * 100)}% of frames, ${a.vocalTop[0]})`); continue; }
      const path = join(dir, folder, file);
      const sha256 = createHash('sha256').update(readFileSync(path)).digest('hex');
      if (seen.has(sha256)) { report.skippedSeen.push(key); continue; }
      const track = toTrack(station, file, a, sha256);
      let n = 2;
      while (ids.has(track.id)) { track.id = `trk-${station}-${slug(file)}-${n++}`; track.url = `media/music/${station}/${track.id}.m4a`; }
      ids.add(track.id);
      const m4a = join(out, `${track.id}.m4a`);
      if (!dry && !existsSync(m4a)) execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', path, '-vn', '-map_metadata', '-1', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', m4a]);
      if (upload) await s3.send(new PutObjectCommand({ Bucket: bucket, Key: 'spike/' + track.url, Body: readFileSync(m4a), ContentType: 'audio/mp4', CacheControl: 'public, max-age=86400' }));
      catalog.tracks.push(track);
      seen.add(sha256);
      touched.add(station);
      report.added.push(`${track.id}  ${track.title}`);
    }
  }

  catalog.tracks = catalog.tracks.filter((t) => !(touched.has(t.station) && t.provenance?.source?.startsWith('synthetic')));
  placeAll(catalog.tracks.filter((t) => t.provenance?.source === 'gemini-carbon' && t.analysis));
  catalog.tracks.sort((a, b) => a.station.localeCompare(b.station) || a.title.localeCompare(b.title));
  console.log(JSON.stringify({ ...report, added: report.added.length, addedList: report.added, total: catalog.tracks.length }, null, 1));
  if (dry) return;
  writeFileSync(liveCatalog, JSON.stringify(catalog, null, 2) + '\n');
  if (upload) {
    await s3.send(new PutObjectCommand({ Bucket: bucket, Key: 'spike/catalog.json', Body: readFileSync(liveCatalog), ContentType: 'application/json', CacheControl: 'public, max-age=60' }));
    console.log('uploaded spike/catalog.json');
  }
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
