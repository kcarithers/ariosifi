// Catalog QA tools (CAT-03, FM-05): validation report, quarantine, unpublish/republish, coverage report.
// Pure functions over a parsed catalog plus the app's registries, so they can be unit tested.

export const UNIT_FIELDS = ['energy', 'attention', 'melodicComplexity', 'rhythmicComplexity', 'percussion', 'variation', 'atmosphericDepth', 'brightness', 'warmth'];
export const REVIEW_STATES = ['pending', 'approved', 'quarantined'];
const TIERS = ['free', 'plus'];
const isPlayable = (t) => t.review !== 'quarantined' && t.published !== false;

/**
 * Validate a catalog against the registries. Returns { errors, warnings, stats } where each problem is
 * { id, field, message }. Errors break playback or references; warnings need an editor's look.
 */
export function validateCatalog(catalog, { stations = [], environments = [], presets = [], themes = [] } = {}) {
  const errors = [];
  const warnings = [];
  const err = (id, field, message) => errors.push({ id, field, message });
  const warn = (id, field, message) => warnings.push({ id, field, message });
  if (catalog?.schemaVersion !== 1 && catalog?.schemaVersion !== 2) err('catalog', 'schemaVersion', `unsupported schema ${catalog?.schemaVersion}`);
  const tracks = catalog?.tracks ?? [];
  const ambient = catalog?.ambient ?? [];
  const stationIds = new Set(stations.map((s) => s.id));
  const ambientIds = new Set(ambient.map((a) => a.id));
  const envIds = new Set(environments.map((e) => e.id));

  const seen = new Map();
  const titles = new Map();
  const urls = new Map();
  const hashes = new Map();
  for (const t of tracks) {
    const id = t.id ?? '(no id)';
    if (!t.id) err(id, 'id', 'missing id');
    else if (seen.has(t.id)) err(id, 'id', 'duplicate id');
    seen.set(t.id, true);
    if (!t.title?.trim()) err(id, 'title', 'missing title');
    else {
      const k = t.title.trim().toLowerCase();
      if (titles.has(k)) warn(id, 'title', `same title as ${titles.get(k)}`);
      else titles.set(k, id);
    }
    if (!t.url) err(id, 'url', 'missing media url');
    else if (urls.has(t.url)) err(id, 'url', `same media file as ${urls.get(t.url)}`);
    else urls.set(t.url, id);
    if (t.urlLow && t.urlLow === t.url) warn(id, 'urlLow', 'low-bandwidth rendition is the same file');
    if (!t.station) err(id, 'station', 'missing station');
    for (const s of [t.station, ...(t.stations ?? [])].filter(Boolean))
      if (stationIds.size && !stationIds.has(s)) err(id, 'station', `unknown station "${s}"`);
    if (!TIERS.includes(t.tier)) err(id, 'tier', `tier must be free or plus, got "${t.tier}"`);
    for (const f of UNIT_FIELDS) {
      const v = t[f];
      if (v === undefined && (f === 'energy' || f === 'attention')) err(id, f, 'missing Flow Map score');
      else if (v !== undefined && (typeof v !== 'number' || !(v >= 0 && v <= 1))) err(id, f, `${f} must be 0..1, got ${v}`);
    }
    if (t.bpm != null && (typeof t.bpm !== 'number' || t.bpm < 20 || t.bpm > 300)) warn(id, 'bpm', `unusual BPM ${t.bpm}`);
    if (!(t.durationSec > 0)) err(id, 'durationSec', 'missing or zero duration');
    else if (t.durationSec < 60 && t.provenance?.source !== undefined && !/fixture/.test(t.provenance.source)) warn(id, 'durationSec', `short track (${Math.round(t.durationSec)} s)`);
    if (t.review !== undefined && !REVIEW_STATES.includes(t.review)) err(id, 'review', `unknown review state "${t.review}"`);
    if (t.review === 'quarantined') warn(id, 'review', `quarantined${t.reviewNote ? `: ${t.reviewNote}` : ''}`);
    if (t.analysis?.vocalFrac > 0.05 && isPlayable(t)) err(id, 'vocals', `vocal screen ${Math.round(t.analysis.vocalFrac * 100)}% but track is playable`);
    else if (t.analysis?.vocalMax > 0.5 && isPlayable(t)) warn(id, 'vocals', 'brief voice-like moment detected; listen before approving');
    const sha = t.provenance?.sha256;
    if (sha) {
      if (hashes.has(sha)) warn(id, 'sha256', `same source audio as ${hashes.get(sha)} (duplicate)`);
      else hashes.set(sha, id);
    }
    for (const k of ['genres', 'moods', 'activities', 'instruments'])
      if (t[k] !== undefined && !Array.isArray(t[k])) err(id, k, `${k} must be a list`);
    if (!t.moods?.length) warn(id, 'moods', 'no moods; hidden from Moods');
    if (!t.activities?.length) warn(id, 'activities', 'no activities; hidden from Activities');
  }

  const aSeen = new Set();
  for (const a of ambient) {
    if (aSeen.has(a.id)) err(a.id, 'id', 'duplicate ambient id');
    aSeen.add(a.id);
    if (a.kind === 'loop') {
      if (!a.url) err(a.id, 'url', 'missing loop url');
      if (!(a.loopEnd > a.loopStart)) err(a.id, 'loop', 'loopEnd must be after loopStart');
    } else if (a.kind !== 'procedural') err(a.id, 'kind', `unknown ambient kind "${a.kind}"`);
  }

  for (const e of environments)
    for (const s of e.suggestedSounds ?? []) if (!ambientIds.has(s)) warn(e.id, 'suggestedSounds', `sound "${s}" isn't in the catalog yet`);
  for (const p of presets) {
    if (p.environment && !envIds.has(p.environment)) err(p.id, 'environment', `unknown environment "${p.environment}"`);
    for (const s of p.sounds ?? []) if (!ambientIds.has(s.id)) warn(p.id, 'sounds', `sound "${s.id}" isn't in the catalog yet`);
    if (p.music?.station && !stationIds.has(p.music.station)) err(p.id, 'music.station', `unknown station "${p.music.station}"`);
  }
  for (const th of themes) {
    for (const s of th.stations ?? []) if (!stationIds.has(s)) err(th.id, 'stations', `unknown station "${s}"`);
    for (const e of th.environments ?? []) if (!envIds.has(e)) warn(th.id, 'environments', `unknown environment "${e}"`);
  }

  const playable = tracks.filter(isPlayable);
  const live = stations.filter((s) => s.status === 'live');
  const perStation = Object.fromEntries(live.map((s) => [s.id, playable.filter((t) => [t.station, ...(t.stations ?? [])].includes(s.id)).length]));
  for (const [s, n] of Object.entries(perStation)) if (n === 0) warn(s, 'station', 'live station has no playable tracks');
  const stats = {
    tracks: tracks.length,
    playable: playable.length,
    quarantined: tracks.filter((t) => t.review === 'quarantined').length,
    unpublished: tracks.filter((t) => t.published === false).length,
    pending: tracks.filter((t) => (t.review ?? 'pending') === 'pending').length,
    approved: tracks.filter((t) => t.review === 'approved').length,
    hours: playable.reduce((s, t) => s + (t.durationSec || 0), 0) / 3600,
    perStation,
  };
  return { errors, warnings, stats };
}

/** Change tracks by id. Returns { changed, missing }. Never deletes a record, so references stay valid. */
function edit(catalog, ids, fn) {
  const byId = new Map(catalog.tracks.map((t) => [t.id, t]));
  const changed = [];
  const missing = [];
  for (const id of ids) {
    const t = byId.get(id);
    if (!t) missing.push(id);
    else if (fn(t)) changed.push(id);
  }
  return { changed, missing };
}

export const quarantine = (catalog, ids, note = '') =>
  edit(catalog, ids, (t) => {
    if (t.review === 'quarantined' && (t.reviewNote ?? '') === note) return false;
    t.review = 'quarantined';
    if (note) t.reviewNote = note;
    return true;
  });

/** Approve (or return to pending): lifts a quarantine. */
export const setReview = (catalog, ids, state) =>
  edit(catalog, ids, (t) => {
    if (t.review === state) return false;
    t.review = state;
    delete t.reviewNote;
    return true;
  });

/** Take down: the record stays (favorites/history resolve and show "no longer available"), playback skips it. */
export const unpublish = (catalog, ids) =>
  edit(catalog, ids, (t) => {
    if (t.published === false) return false;
    t.published = false;
    return true;
  });

export const republish = (catalog, ids) =>
  edit(catalog, ids, (t) => {
    if (t.published !== false) return false;
    delete t.published;
    return true;
  });

/**
 * Rename tracks: { id: newTitle }. The first original title is kept in provenance.geminiTitle so
 * restoreTitles can undo it. IDs, URLs, favorites and history are untouched.
 */
export function rename(catalog, titlesById) {
  return edit(catalog, Object.keys(titlesById), (t) => {
    const title = String(titlesById[t.id]).trim();
    if (!title || t.title === title) return false;
    t.provenance = { ...(t.provenance ?? {}) };
    if (t.provenance.geminiTitle === undefined) t.provenance.geminiTitle = t.title;
    t.title = title;
    return true;
  });
}

export const restoreTitles = (catalog, ids) =>
  edit(catalog, ids, (t) => {
    const orig = t.provenance?.geminiTitle;
    if (orig === undefined) return false;
    t.title = orig;
    delete t.provenance.geminiTitle;
    return true;
  });

/** Move tracks to another station: { id: stationId }. The first station is kept in provenance.originalStation. */
export const moveStation = (catalog, stationById) =>
  edit(catalog, Object.keys(stationById), (t) => {
    const to = String(stationById[t.id]);
    if (!to || t.station === to) return false;
    t.provenance = { ...(t.provenance ?? {}) };
    if (t.provenance.originalStation === undefined) t.provenance.originalStation = t.station;
    t.station = to;
    if (t.provenance.originalStation === to) delete t.provenance.originalStation;
    return true;
  });

export const restoreStations = (catalog, ids) =>
  edit(catalog, ids, (t) => {
    const orig = t.provenance?.originalStation;
    if (orig === undefined) return false;
    t.station = orig;
    delete t.provenance.originalStation;
    return true;
  });

export const LEVELS = ['low', 'mid', 'high'];
export const level = (v) => (v < 1 / 3 ? 'low' : v < 2 / 3 ? 'mid' : 'high');

/**
 * Coverage (FM-05): playable tracks per energy × attention cell (low/mid/high), overall and per group
 * (station or primary genre) and tier. Empty cells are listed so generation can target them.
 */
export function coverage(catalog, { by = 'station', stations = [] } = {}) {
  const cellKey = (t) => `${level(t.energy)}-${level(t.attention)}`;
  const blank = () => Object.fromEntries(LEVELS.flatMap((e) => LEVELS.map((a) => [`${e}-${a}`, 0])));
  const overall = blank();
  const groups = {};
  const playable = catalog.tracks.filter(isPlayable);
  const groupOf = (t) => (by === 'genre' ? [t.genre] : [t.station]);
  for (const s of stations.filter((x) => x.status === 'live')) if (by === 'station') groups[s.id] = { free: blank(), plus: blank(), total: 0 };
  for (const t of playable) {
    overall[cellKey(t)]++;
    for (const g of groupOf(t)) {
      groups[g] ??= { free: blank(), plus: blank(), total: 0 };
      groups[g][t.tier === 'plus' ? 'plus' : 'free'][cellKey(t)]++;
      groups[g].total++;
    }
  }
  const gaps = Object.entries(overall).filter(([, n]) => n === 0).map(([k]) => k);
  return { overall, groups, gaps, total: playable.length };
}

const cellLabel = (k) => {
  const [e, a] = k.split('-');
  return `${e} energy / ${a} attention`;
};

export function coverageMarkdown(cov, names = {}) {
  const grid = (cells) =>
    ['| Energy \\ Attention | low | mid | high |', '|---|---|---|---|', ...['high', 'mid', 'low'].map((e) => `| ${e} | ${LEVELS.map((a) => cells[`${e}-${a}`] || '·').join(' | ')} |`)].join('\n');
  const out = [`# Catalog coverage`, '', `${cov.total} playable tracks. Cells are thirds of each Flow Map axis.`, '', '## All tracks', '', grid(cov.overall), ''];
  out.push(cov.gaps.length ? `Empty cells: ${cov.gaps.map(cellLabel).join('; ')}.` : 'Every cell has at least one track.', '');
  out.push('## By group', '', '| Group | Tracks | Cells filled (of 9) | Empty cells (energy/attention) |', '|---|---|---|---|');
  for (const [g, v] of Object.entries(cov.groups).sort((a, b) => b[1].total - a[1].total)) {
    const both = Object.keys(v.free).map((k) => [k, v.free[k] + v.plus[k]]);
    const empty = both.filter(([, n]) => !n).map(([k]) => k);
    out.push(`| ${names[g] ?? g} | ${v.total} | ${9 - empty.length} | ${empty.length === 9 ? 'all' : empty.map((k) => k.replace('-', '/')).join(', ') || '—'} |`);
  }
  const hl = cov.overall['high-low'];
  out.push('', `High energy / low attention (steady, driving, unobtrusive): ${hl} track${hl === 1 ? '' : 's'}.`);
  return out.join('\n') + '\n';
}

export function validationMarkdown(r) {
  const s = r.stats;
  const out = [
    '# Catalog validation',
    '',
    `${s.tracks} tracks: ${s.playable} playable, ${s.approved} approved, ${s.pending} pending review, ${s.quarantined} quarantined, ${s.unpublished} unpublished. ${s.hours.toFixed(1)} playable hours.`,
    '',
    `**${r.errors.length} error${r.errors.length === 1 ? '' : 's'}, ${r.warnings.length} warning${r.warnings.length === 1 ? '' : 's'}.**`,
    '',
  ];
  const table = (rows) => ['| ID | Field | Problem |', '|---|---|---|', ...rows.map((p) => `| ${p.id} | ${p.field} | ${p.message.replace(/\|/g, '\\|')} |`)].join('\n');
  if (r.errors.length) out.push('## Errors', '', table(r.errors), '');
  if (r.warnings.length) out.push('## Warnings', '', table(r.warnings), '');
  out.push('## Playable tracks per live station', '', '| Station | Tracks |', '|---|---|', ...Object.entries(s.perStation).map(([k, n]) => `| ${k} | ${n} |`));
  return out.join('\n') + '\n';
}
