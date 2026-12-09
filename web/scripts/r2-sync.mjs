// Upload catalog.json and media/** to the Cloudflare R2 bucket (S3 API).
// Credentials come from ../.env.local or the environment; never commit them.
// Usage: node scripts/r2-sync.mjs [--dry-run] [--list]
import { S3Client, PutObjectCommand, ListObjectsV2Command, HeadObjectCommand } from '@aws-sdk/client-s3';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, relative } from 'node:path';

const envFile = new URL('../../.env.local', import.meta.url);
if (existsSync(envFile))
  for (const line of readFileSync(envFile, 'utf8').split('\n')) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
  }
const { R2_ACCOUNT_ENDPOINT, R2_BUCKET, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY } = process.env;
if (!R2_ACCOUNT_ENDPOINT || !R2_BUCKET || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY) throw new Error('R2_* env vars missing');
const s3 = new S3Client({ region: 'auto', endpoint: R2_ACCOUNT_ENDPOINT, credentials: { accessKeyId: R2_ACCESS_KEY_ID, secretAccessKey: R2_SECRET_ACCESS_KEY } });
const args = new Set(process.argv.slice(2));

if (args.has('--list')) {
  const r = await s3.send(new ListObjectsV2Command({ Bucket: R2_BUCKET, MaxKeys: 1000 }));
  console.log(`${R2_BUCKET}: ${r.KeyCount ?? 0} objects`);
  for (const o of r.Contents ?? []) console.log(`  ${o.Key}  ${o.Size}`);
  process.exit(0);
}

const pub = new URL('../public/', import.meta.url).pathname;
const walk = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
// The bucket's catalog.json is the live one (media/catalog.json, written by ingest-gemini.mjs), never the
// local fixture catalog in public/.
const live = new URL('../media/catalog.json', import.meta.url).pathname;
const files = [existsSync(live) ? live : join(pub, 'catalog.json'), ...walk(join(pub, 'media'))];
const type = (k) => (k.endsWith('.json') ? 'application/json' : k.endsWith('.m4a') ? 'audio/mp4' : k.endsWith('.opus') ? 'audio/ogg' : 'application/octet-stream');
// Media is immutable by convention (new content = new file name); the manifest is short-lived.
const cache = (k) => (k.endsWith('.json') ? 'public, max-age=60' : 'public, max-age=31536000, immutable');
const prefix = 'spike/';
let up = 0, skip = 0;
for (const f of files) {
  const key = prefix + (f.endsWith('catalog.json') ? 'catalog.json' : relative(pub, f));
  const body = readFileSync(f);
  const md5 = createHash('md5').update(body).digest('hex');
  try {
    const h = await s3.send(new HeadObjectCommand({ Bucket: R2_BUCKET, Key: key }));
    if (h.ETag?.replaceAll('"', '') === md5) { skip++; continue; }
  } catch { /* not there yet */ }
  if (args.has('--dry-run')) { console.log('would upload', key); continue; }
  await s3.send(new PutObjectCommand({ Bucket: R2_BUCKET, Key: key, Body: body, ContentType: type(key), CacheControl: cache(key) }));
  up++;
  console.log('uploaded', key, body.length);
}
console.log(`done: ${up} uploaded, ${skip} unchanged`);
