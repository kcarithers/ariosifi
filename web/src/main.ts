import './style.css';
import { createEngine, MAX_LAYERS, type Mode, type PlaybackEngine } from './audio/contract';
import { facet, loadCatalog, type Catalog, type Track } from './catalog';
import { LatestCommit } from './flow/latest';
import { distance, matchesFilters, rank, type HardFilters, type MapPoint } from './flow/map';
import { FlowMap } from './ui/flowmap';
import { useNativeEngineIfAvailable } from './audio/native';

const FACETS = ['stations', 'genres', 'moods', 'activities', 'instruments'] as const;
type Facet = (typeof FACETS)[number];
const FACET_LABEL: Record<Facet, string> = { stations: 'station', genres: 'genre', moods: 'mood', activities: 'activity', instruments: 'instrument' };

interface Saved {
  v: 1;
  target: MapPoint;
  mode: Mode;
  /** One chosen value per facet ('' = any). Old saves had a single `genre`. */
  filters: Record<Facet, string>;
  genre?: string;
  layers: ({ id: string; gain: number; muted: boolean } | null)[];
  vol: { master: number; music: number; ambient: number };
  tier: 'free' | 'plus';
}

const KEY = 'ariosifi.session.v1';
const $ = <T extends HTMLElement>(s: string) => document.querySelector(s) as T;

function loadSaved(): Saved {
  const d: Saved = {
    v: 1,
    target: { attention: 0.4, energy: 0.35 },
    mode: 'fusion',
    filters: { stations: '', genres: '', moods: '', activities: '', instruments: '' },
    layers: [{ id: 'amb-rain-glass', gain: 0.55, muted: false }, null, null, null],
    vol: { master: 0.9, music: 0.85, ambient: 0.75 },
    tier: 'free',
  };
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (s?.v !== 1) return d;
    const out: Saved = { ...d, ...s, filters: { ...d.filters, ...(s.filters ?? {}) } };
    delete out.genre;
    return out;
  } catch {
    return d;
  }
}

async function main() {
  const saved = loadSaved();
  const save = () => localStorage.setItem(KEY, JSON.stringify(saved));
  let catalog: Catalog;
  try {
    catalog = await loadCatalog();
  } catch (e) {
    $('#status').textContent = `Catalog failed to load (${(e as Error).message}). Reload to try again.`;
    return;
  }
  let engine: PlaybackEngine | null = null;
  const recent: string[] = [];
  const status = (msg: string, kind = 'info') => {
    const el = $('#status');
    el.textContent = msg;
    el.dataset.kind = kind;
  };

  const hardFilters = (): HardFilters => {
    const f: HardFilters = {};
    for (const k of FACETS) if (saved.filters[k]) f[k] = [saved.filters[k]];
    return f;
  };
  const activeFilterText = () =>
    FACETS.filter((k) => saved.filters[k]).map((k) => `${FACET_LABEL[k]} "${labelOf(k, saved.filters[k])}"`).join(', ');
  const labelOf = (k: Facet, v: string) => (k === 'stations' ? catalog.stations.find((s) => s.id === v)?.name ?? v : v);

  const rankCtx = () => ({
    filters: hardFilters(),
    entitledTiers: saved.tier === 'plus' ? (['free', 'plus'] as const).slice() : (['free'] as const).slice(),
    recentIds: recent,
    current: engine?.current ?? null,
  });

  const pickNext = (): Track | null => {
    const r = rank(catalog.tracks, saved.target, rankCtx());
    if (!r.ranked.length) {
      status(`No tracks match ${activeFilterText()} yet. Use "Clear filters" or change one to keep listening.`, 'warn');
      return null;
    }
    const cur = engine?.current?.id;
    const pick = r.ranked.find((x) => x.track.id !== cur) ?? r.ranked[0];
    if (r.widened) status('Playing the closest available tracks to your target.', 'info');
    recent.unshift(pick.track.id);
    recent.length = Math.min(recent.length, 4);
    return pick.track;
  };

  /** Next n ranked tracks for the native queue, without touching playback state. */
  const upcomingList = (n: number): Track[] => {
    const cur = engine?.current?.id;
    return rank(catalog.tracks, saved.target, rankCtx()).ranked.map((r) => r.track).filter((t) => t.id !== cur).slice(0, n);
  };
  useNativeEngineIfAvailable(upcomingList);

  const ensureEngine = async () => {
    if (engine) return engine;
    engine = await createEngine({
      onTrackChange: (t) => {
        $('#now').textContent = t ? `${t.title} · ${t.station}` : 'Nothing playing';
        map.setActual(t ? { attention: t.attention, energy: t.energy } : null);
      },
      onStatus: status,
    });
    engine.nextProvider = pickNext;
    engine.setTier(saved.tier);
    engine.setMode(saved.mode);
    engine.setMaster(saved.vol.master);
    engine.setMusicVolume(saved.vol.music);
    engine.setAmbientVolume(saved.vol.ambient);
    (window as any).__ariosifi.engine = engine;
    return engine;
  };

  const wantsMusic = () => saved.mode !== 'soundscapes';
  const wantsAmbient = () => saved.mode !== 'music';

  const startListening = async () => {
    const e = await ensureEngine();
    await e.resume(saved.vol.master);
    if (wantsAmbient()) await restoreLayers();
    if (wantsMusic() && !e.current) {
      const t = pickNext();
      if (t) await e.transitionTo(t);
    }
    $('#play').textContent = 'Pause';
    status('Playing.', 'info');
  };

  const restoreLayers = async () => {
    const e = engine!;
    const snap = e.snapshot();
    for (let i = 0; i < MAX_LAYERS; i++) {
      const s = saved.layers[i];
      if (!s || snap.layers[i]?.id === s.id || i >= e.layerCap) continue;
      const a = catalog.ambient.find((x) => x.id === s.id);
      if (a && (await e.setLayer(i, a, s.gain))) e.setLayerMute(i, s.muted);
    }
  };

  // Steering: keep the current track stable, then move toward the target at the next safe boundary.
  let steerTimer: ReturnType<typeof setTimeout> | null = null;
  const steer = new LatestCommit<MapPoint>(async (p, isCurrent) => {
    saved.target = p;
    save();
    engine?.setUpcoming?.(upcomingList(5));
    const e = engine;
    if (!e || e.paused || !e.current) {
      // Idle view: a committed point explicitly starts radio (needs a gesture the first time).
      if (!e || !e.current) await startListening();
      return;
    }
    if (distance(e.current, p) < 0.12) return; // already close: next natural transition will follow the target
    if (steerTimer) clearTimeout(steerTimer);
    const beat = e.current.bpm ? 60 / e.current.bpm : 0.5;
    const boundary = Math.max(4, 16 * beat); // ~one musical phrase
    status(`Steering toward your target in about ${Math.round(boundary)} s.`, 'info');
    steerTimer = setTimeout(() => {
      if (!isCurrent() || !engine || engine.paused) return;
      const next = pickNext();
      if (next && next.id !== engine.current?.id) void engine.transitionTo(next);
    }, boundary * 1000);
  }, 250);

  const map = new FlowMap({
    root: $('#flowmap'),
    initial: saved.target,
    onInput: (p) => steer.request(p),
    onCommit: (p) => {
      steer.request(p);
      void steer.flush();
    },
  });

  // ---- transport, modes, tier ----
  $('#play').addEventListener('click', async () => {
    if (engine && !engine.paused && engine.snapshot().contextState === 'running') {
      await engine.pause();
      $('#play').textContent = 'Play';
      status('Paused.', 'info');
    } else await startListening();
  });
  $('#skip').addEventListener('click', () => engine?.skip());
  for (const r of document.querySelectorAll<HTMLInputElement>('input[name=mode]')) {
    r.checked = r.value === saved.mode;
    r.addEventListener('change', async () => {
      saved.mode = r.value as Mode;
      save();
      if (!engine) return;
      engine.setMode(saved.mode);
      if (!engine.paused) {
        if (wantsAmbient()) await restoreLayers();
        if (wantsMusic() && !engine.current) {
          const t = pickNext();
          if (t) await engine.transitionTo(t);
        }
      }
    });
  }
  const tierSel = $<HTMLSelectElement>('#tier');
  tierSel.value = saved.tier;
  tierSel.addEventListener('change', async () => {
    saved.tier = tierSel.value as Saved['tier'];
    save();
    engine?.setTier(saved.tier);
    renderLayers();
    if (engine && !engine.paused && wantsAmbient()) await restoreLayers();
  });
  // ---- discovery filters ----
  // Station, genre, mood, activity and instrument are independent, optional constraints. Changing them
  // never touches background sounds, scenery or the Map target; music moves at the next safe boundary.
  const fill = (k: Facet) => {
    const sel = $<HTMLSelectElement>(`#f-${k}`);
    let opts: { v: string; l: string }[];
    if (k === 'stations') opts = catalog.stations.filter((s) => s.status === 'live').map((s) => ({ v: s.id, l: s.name }));
    else opts = [...new Set(catalog.tracks.flatMap((t) => facet(t, k)))].sort().map((v) => ({ v, l: v }));
    sel.innerHTML = `<option value="">Any ${FACET_LABEL[k]}</option>` + opts.map((o) => `<option value="${o.v}">${o.l}</option>`).join('');
    sel.value = saved.filters[k];
    sel.addEventListener('change', () => {
      saved.filters[k] = sel.value;
      save();
      onFiltersChanged();
    });
  };
  const stationInfo = () => {
    const s = catalog.stations.find((x) => x.id === saved.filters.stations);
    $('#station-info').textContent = s ? `${s.name}: ${s.shortDescription ?? s.identity}` : '';
  };
  const onFiltersChanged = () => {
    stationInfo();
    engine?.setUpcoming?.(upcomingList(5));
    const r = rank(catalog.tracks, saved.target, rankCtx());
    if (!r.ranked.length) {
      status(`No tracks match ${activeFilterText()} yet. Use "Clear filters" or change one to keep listening.`, 'warn');
      return; // keep healthy playback; never drop the user's constraint silently
    }
    const cur = engine?.current;
    if (engine && !engine.paused && cur && !matchesFilters(cur, hardFilters())) {
      // Current track no longer fits: move at the next phrase boundary, same as Map steering.
      if (steerTimer) clearTimeout(steerTimer);
      status('Changing to match your selection in a few seconds.', 'info');
      steerTimer = setTimeout(() => {
        const next = pickNext();
        if (next && engine && !engine.paused) void engine.transitionTo(next);
      }, 4000);
    } else if (r.widened) status('Playing the closest available tracks to your target.', 'info');
    else status(activeFilterText() ? `Filtering by ${activeFilterText()}.` : 'All music.', 'info');
  };
  for (const k of FACETS) fill(k);
  stationInfo();
  $('#f-clear').addEventListener('click', () => {
    for (const k of FACETS) {
      saved.filters[k] = '';
      $<HTMLSelectElement>(`#f-${k}`).value = '';
    }
    save();
    onFiltersChanged();
  });
  const params = new URLSearchParams(location.search);
  const qs = params.get('station');
  if (qs && catalog.stations.some((s) => s.id === qs)) {
    saved.filters.stations = qs;
    $<HTMLSelectElement>('#f-stations').value = qs;
    stationInfo();
  }

  // ---- quick mixer ----
  const bindVol = (sel: string, key: keyof Saved['vol'], fn: (e: PlaybackEngine, v: number) => void) => {
    const s = $<HTMLInputElement>(sel);
    s.value = String(saved.vol[key]);
    s.addEventListener('input', () => {
      saved.vol[key] = +s.value;
      save();
      if (engine && !engine.paused) fn(engine, +s.value);
    });
  };
  bindVol('#vol-master', 'master', (e, v) => e.setMaster(v));
  bindVol('#vol-music', 'music', (e, v) => e.setMusicVolume(v));
  bindVol('#vol-ambient', 'ambient', (e, v) => e.setAmbientVolume(v));

  // ---- layer slots ----
  const layersEl = $('#layers');
  const renderLayers = () => {
    const cap = saved.tier === 'plus' ? 4 : 1;
    layersEl.innerHTML = '';
    for (let i = 0; i < MAX_LAYERS; i++) {
      const s = saved.layers[i];
      const locked = i >= cap;
      const row = document.createElement('div');
      row.className = 'layer' + (locked ? ' locked' : '');
      row.innerHTML = `
        <label>Layer ${i + 1}${locked ? ' <span class="badge">Plus</span>' : ''}
          <select ${locked ? 'disabled' : ''}><option value="">None</option>${catalog.ambient
            .map((a) => `<option value="${a.id}" ${s?.id === a.id ? 'selected' : ''}>${a.title}</option>`)
            .join('')}</select></label>
        <label class="vol">Volume <input type="range" min="0" max="1" step="0.01" value="${s?.gain ?? 0.5}" ${locked ? 'disabled' : ''}></label>
        <label class="mute"><input type="checkbox" ${s?.muted ? 'checked' : ''} ${locked ? 'disabled' : ''}> Mute</label>`;
      const [sel, vol, mute] = row.querySelectorAll('select, input') as unknown as [HTMLSelectElement, HTMLInputElement, HTMLInputElement];
      sel.addEventListener('change', async () => {
        const a = catalog.ambient.find((x) => x.id === sel.value);
        saved.layers[i] = a ? { id: a.id, gain: +vol.value, muted: mute.checked } : null;
        save();
        if (!engine || engine.paused) return;
        if (a) await engine.setLayer(i, a, +vol.value);
        else engine.clearLayer(i);
      });
      vol.addEventListener('input', () => {
        if (saved.layers[i]) saved.layers[i]!.gain = +vol.value;
        save();
        engine?.setLayerGain(i, +vol.value);
      });
      mute.addEventListener('change', () => {
        if (saved.layers[i]) saved.layers[i]!.muted = mute.checked;
        save();
        engine?.setLayerMute(i, mute.checked);
      });
      layersEl.append(row);
    }
  };
  renderLayers();

  // ---- status panel (skipped while hidden: no visual work in the background) ----
  setInterval(() => {
    if (document.hidden || !engine) return;
    const s = engine.snapshot();
    $('#debug').textContent = JSON.stringify(
      {
        context: s.contextState,
        transitions: s.transitions,
        stalls: s.stalls,
        failedLoads: s.failedLoads,
        music: s.music.map((m) => (m.id ? `${m.id} @${m.time.toFixed(1)}s gain ${m.gain.toFixed(2)}` : '—')),
        layers: s.layers.map((l) =>
          l ? `${l.id} playhead ${l.playhead.toFixed(2)}s starts ${l.startCount}${l.muted ? ' muted' : ''}${l.suspendedByTier ? ' (Plus)' : ''}` : '—',
        ),
      },
      null,
      1,
    );
  }, 500);

  (window as any).__ariosifi = { engine, catalog, saved, map, steer, startListening, pickNext };
  $('#now').textContent = 'Press Play to start (or tap the map).';
}

void main();
