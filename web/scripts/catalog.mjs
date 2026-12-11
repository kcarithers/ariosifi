// Catalog QA command line (CAT-03, FM-05). Works on the live catalog (media/catalog.json) by default.
//
//   node scripts/catalog.mjs validate  [--catalog=path] [--out=report.md] [--json]
//   node scripts/catalog.mjs coverage  [--by=station|genre] [--out=report.md]
//   node scripts/catalog.mjs quarantine <id...> [--note="why"]
//   node scripts/catalog.mjs approve    <id...>
//   node scripts/catalog.mjs unpublish  <id...>
//   node scripts/catalog.mjs republish  <id...>
//   node scripts/catalog.mjs rename     --file=renames.json   ({ "<track id>": "New title", ... })
//   node scripts/catalog.mjs restore-title <id...>            (back to the original Gemini title)
//   node scripts/catalog.mjs move       --file=moves.json      ({ "<track id>": "<station id>", ... })
//   node scripts/catalog.mjs restore-station <id...>          (back to the station it was imported into)
//
// Edits rewrite the catalog file in place (records are never deleted, so favorites and history stay valid).
// Upload the result with `node scripts/r2-sync.mjs`. `validate` exits 1 when there are errors, so it can gate an upload.
import { readFileSync, writeFileSync } from 'node:fs';
import { coverage, coverageMarkdown, moveStation, quarantine, rename, republish, restoreStations, restoreTitles, setReview, unpublish, validateCatalog, validationMarkdown } from './lib/catalog-tools.mjs';

const argv = process.argv.slice(2);
const cmd = argv[0];
const opt = Object.fromEntries(argv.filter((a) => a.startsWith('--')).map((a) => { const [k, ...v] = a.slice(2).split('='); return [k, v.length ? v.join('=') : true]; }));
const ids = argv.slice(1).filter((a) => !a.startsWith('--'));
const path = opt.catalog || new URL('../media/catalog.json', import.meta.url).pathname;
const reg = (f) => JSON.parse(readFileSync(new URL(`../public/catalog/${f}.json`, import.meta.url), 'utf8'));
const registries = { stations: reg('stations'), environments: reg('environments'), presets: reg('presets'), themes: reg('themes') };
const catalog = JSON.parse(readFileSync(path, 'utf8'));
const emit = (text) => (opt.out ? (writeFileSync(opt.out, text), console.log(`wrote ${opt.out}`)) : process.stdout.write(text));

const edits = { quarantine: () => quarantine(catalog, ids, opt.note || ''), approve: () => setReview(catalog, ids, 'approved'), unpublish: () => unpublish(catalog, ids), republish: () => republish(catalog, ids),
  rename: () => rename(catalog, JSON.parse(readFileSync(opt.file, 'utf8'))), 'restore-title': () => restoreTitles(catalog, ids),
  move: () => moveStation(catalog, JSON.parse(readFileSync(opt.file, 'utf8'))), 'restore-station': () => restoreStations(catalog, ids) };

if (cmd === 'validate') {
  const r = validateCatalog(catalog, registries);
  emit(opt.json ? JSON.stringify(r, null, 1) + '\n' : validationMarkdown(r));
  process.exitCode = r.errors.length ? 1 : 0;
} else if (cmd === 'coverage') {
  const names = Object.fromEntries(registries.stations.map((s) => [s.id, s.name]));
  emit(coverageMarkdown(coverage(catalog, { by: opt.by || 'station', stations: registries.stations }), names));
} else if (edits[cmd]) {
  if (!ids.length && !((cmd === 'rename' || cmd === 'move') && opt.file)) throw new Error(`usage: catalog.mjs ${cmd} <track id...>`);
  const { changed, missing } = edits[cmd]();
  if (missing.length) console.error(`not in catalog: ${missing.join(', ')}`);
  if (changed.length) writeFileSync(path, JSON.stringify(catalog, null, 2) + '\n');
  console.log(`${cmd}: ${changed.length} changed${changed.length ? ` (${changed.join(', ')})` : ''}. ${changed.length ? 'Run scripts/r2-sync.mjs to publish.' : ''}`);
  if (missing.length) process.exitCode = 1;
} else {
  console.log(readFileSync(new URL(import.meta.url), 'utf8').split('\n').filter((l) => l.startsWith('//')).map((l) => l.slice(3)).join('\n'));
  process.exitCode = cmd ? 1 : 0;
}
