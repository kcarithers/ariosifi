import './style.css';
import { MAX_LAYERS, type Mode, type PlaybackEngine } from './audio/contract';
import { createEngine } from './audio/create';
import { facet, loadCatalog, type Catalog, type Track } from './catalog';
import { LatestCommit } from './flow/latest';
import { distance, matchesFilters, rank, type HardFilters, type MapPoint } from './flow/map';
import { FlowMap } from './ui/flowmap';
import { useNativeEngineIfAvailable } from './audio/native';

const FACETS = ['stations', 'genres', 'moods', 'activities', 'instruments'] as const;
type Facet = (typeof FACETS)[number];
const FACET_LABEL: Record<Facet, string> = { stations: 'station', genres: 'genre', moods: 'mood', activities: 'activity', instruments: 'instrument' };

type Tab = Facet | 'flow';

interface Saved {
  v: 1;
  /** Which Discover option is showing. Only one is active at a time. */
  tab: Tab;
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
    tab: 'stations',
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
    // Discover uses one option at a time: keep only the first filter from older saves.
    const first = FACETS.find((k) => out.filters[k]);
    for (const k of FACETS) if (k !== first) out.filters[k] = '';
    if (!out.tab) out.tab = first ?? 'stations';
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

  const PLAY_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4v16l13-8z"/></svg>';
  const PAUSE_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4h4v16H6zM14 4h4v16h-4z"/></svg>';
  let shownPlaying: boolean | null = null;
  const setPlayIcon = (playing: boolean) => {
    if (playing === shownPlaying) return;
    shownPlaying = playing;
    const b = $('#play');
    b.innerHTML = playing ? PAUSE_SVG : PLAY_SVG;
    b.setAttribute('aria-label', playing ? 'Pause' : 'Play');
    b.title = playing ? 'Pause' : 'Play';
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

  // Played tracks, newest last; the last entry is the current track. Back walks this list.
  const history: Track[] = [];
  let goingBack = false;
  const stationName = (id: string) => catalog.stations.find((s) => s.id === id)?.name ?? id;

  const ensureEngine = async () => {
    if (engine) return engine;
    engine = await createEngine({
      onTrackChange: (t) => {
        $('#now').textContent = t ? t.title : 'Nothing playing';
        $('#now-sub').textContent = t ? stationName(t.station) : '';
        map.setActual(t ? { attention: t.attention, energy: t.energy } : null);
        if (t && !goingBack && history[history.length - 1]?.id !== t.id) {
          history.push(t);
          if (history.length > 50) history.shift();
        }
        goingBack = false;
        renderPosition();
      },
      onStatus: status,
      onPrevious: () => void back(),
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

  /** Start or resume. With `first`, switch to that track right away (a confirmed Discover choice). */
  const startListening = async (first?: Track) => {
    const e = await ensureEngine();
    await e.resume(saved.vol.master);
    if (wantsAmbient()) await restoreLayers();
    if (wantsMusic() && first) await e.transitionTo(first, e.current ? 1.5 : undefined);
    else if (wantsMusic() && !e.current) {
      const t = pickNext();
      if (t) await e.transitionTo(t);
    }
    setPlayIcon(true);
    status('Playing.', 'info');
  };

  /** Back: restart the track if it's a few seconds in, otherwise return to the previous track. */
  const back = async () => {
    const e = engine;
    if (!e || !e.current) return;
    const pos = e.position();
    if (pos.time > 3 && e.seek) {
      e.seek(0);
      renderPosition();
      return;
    }
    if (history.length < 2) {
      e.seek?.(0);
      return;
    }
    history.pop();
    const prev = history[history.length - 1];
    goingBack = true;
    const r = await e.transitionTo(prev, 2.5);
    if (r === 'failed') goingBack = false;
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
      setPlayIcon(false);
      status('Paused.', 'info');
    } else await startListening();
  });
  $('#skip').addEventListener('click', () => {
    if (!engine?.current) void startListening();
    else engine.skip();
  });
  $('#prev').addEventListener('click', () => void back());

  // ---- position bar ----
  const seekEl = $<HTMLInputElement>('#seek');
  let dragging = false;
  const fmt = (sec: number) => {
    const s = Math.max(0, Math.floor(sec));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  };
  function renderPosition() {
    setPlayIcon(!!engine && !engine.paused);
    const p = engine?.current ? engine.position() : { time: 0, duration: 0 };
    seekEl.max = String(p.duration || 0);
    seekEl.disabled = !engine?.current || !engine.seek || !p.duration;
    if (!dragging) {
      seekEl.value = String(p.time);
      $('#pos-time').textContent = fmt(p.time);
    }
    $('#pos-dur').textContent = fmt(p.duration);
    seekEl.style.setProperty('--fill', p.duration ? `${(100 * +seekEl.value) / p.duration}%` : '0%');
  }
  seekEl.addEventListener('input', () => {
    dragging = true;
    $('#pos-time').textContent = fmt(+seekEl.value);
    seekEl.style.setProperty('--fill', `${(100 * +seekEl.value) / (+seekEl.max || 1)}%`);
  });
  seekEl.addEventListener('change', () => {
    dragging = false;
    engine?.seek?.(+seekEl.value);
    renderPosition();
  });
  setInterval(() => {
    if (!document.hidden) renderPosition();
  }, 250);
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
  // ---- Discover: one option at a time ----
  // Stations, genres, moods, activities, instruments and the Flow Map are alternative ways to choose
  // music. Picking a value in one clears the others. Changing them never touches background sounds;
  // music moves at the next safe boundary.
  const chipsEl = $('#dc-chips');
  const mapEl = $('#flowmap');
  const valuesOf = (k: Facet): { v: string; l: string }[] =>
    k === 'stations'
      ? catalog.stations.filter((s) => s.status === 'live').map((s) => ({ v: s.id, l: s.name }))
      : [...new Set(catalog.tracks.flatMap((t) => facet(t, k)))].sort().map((v) => ({ v, l: v }));
  const esc = (x: string) => x.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  const renderDiscover = () => {
    for (const b of document.querySelectorAll<HTMLButtonElement>('.dc-tabs [data-tab]')) {
      const on = b.dataset.tab === saved.tab;
      b.setAttribute('aria-selected', String(on));
      b.classList.toggle('active', on);
    }
    const tab = saved.tab;
    mapEl.hidden = tab !== 'flow';
    chipsEl.hidden = tab === 'flow';
    if (tab === 'flow') {
      stationInfo();
      return;
    }
    const cur = saved.filters[tab];
    chipsEl.innerHTML =
      `<button class="chip${cur ? '' : ' active'}" data-facet="${tab}" data-value="" aria-pressed="${!cur}">Any ${FACET_LABEL[tab]}</button>` +
      valuesOf(tab)
        .map((o) => `<button class="chip${cur === o.v ? ' active' : ''}" data-facet="${tab}" data-value="${esc(o.v)}" aria-pressed="${cur === o.v}">${esc(o.l)}</button>`)
        .join('');
    stationInfo();
  };
  const setFilter = (k: Facet | null, v: string) => {
    for (const f of FACETS) saved.filters[f] = f === k ? v : '';
    save();
    renderDiscover();
    onFiltersChanged();
  };
  // Picking a Discover option asks first, then switches straight away on OK.
  const dlg = $<HTMLDialogElement>('#confirm');
  let pending: { k: Facet; v: string } | null = null;
  const choiceLabel = (k: Facet, v: string) => (v ? labelOf(k, v) : `any ${FACET_LABEL[k]}`);
  chipsEl.addEventListener('click', (ev) => {
    const b = (ev.target as HTMLElement).closest<HTMLButtonElement>('button[data-facet]');
    if (!b) return;
    const k = b.dataset.facet as Facet;
    const v = b.dataset.value ?? '';
    if (saved.filters[k] === v && FACETS.every((f) => f === k || !saved.filters[f])) return; // already playing this
    pending = { k, v };
    $('#confirm-msg').textContent = k === 'stations' && v ? `Switch to ${choiceLabel(k, v)}?` : `Switch to ${choiceLabel(k, v)} music?`;
    dlg.showModal();
  });
  // Runs inside the OK tap, so the first Play can start audio on iPad/iPhone too.
  $('#confirm-ok').addEventListener('click', (ev) => {
    ev.preventDefault();
    dlg.close('ok');
    const p = pending;
    pending = null;
    if (p) void switchNow(p.k, p.v);
  });
  dlg.addEventListener('close', () => {
    pending = null;
  });
  const switchNow = async (k: Facet, v: string) => {
    for (const f of FACETS) saved.filters[f] = f === k ? v : '';
    save();
    renderDiscover();
    if (steerTimer) clearTimeout(steerTimer);
    engine?.setUpcoming?.(upcomingList(5));
    const next = wantsMusic() ? pickNext() : null; // pickNext explains when nothing matches
    if (wantsMusic() && !next) return;
    await startListening(next ?? undefined);
    status(`Now playing ${choiceLabel(k, v)}.`, 'info');
  };
  for (const b of document.querySelectorAll<HTMLButtonElement>('.dc-tabs [data-tab]')) {
    b.addEventListener('click', () => {
      saved.tab = b.dataset.tab as Tab;
      save();
      renderDiscover();
    });
  }
  // Using the Map makes it the active Discover option.
  mapEl.addEventListener('pointerdown', () => {
    if (FACETS.some((k) => saved.filters[k])) setFilter(null, '');
  });
  mapEl.addEventListener('change', () => {
    if (FACETS.some((k) => saved.filters[k])) setFilter(null, '');
  });
  const stationInfo = () => {
    const s = catalog.stations.find((x) => x.id === saved.filters.stations);
    $('#station-info').textContent =
      s && saved.tab === 'stations' ? `${s.name}: ${s.shortDescription ?? s.identity}` : saved.tab === 'flow' ? 'Drag the dot to choose how much energy and attention the music has.' : '';
  };
  const onFiltersChanged = () => {
    stationInfo();
    engine?.setUpcoming?.(upcomingList(5));
    const r = rank(catalog.tracks, saved.target, rankCtx());
    if (!r.ranked.length) {
      status(`No tracks match ${activeFilterText()} yet. Pick another option to keep listening.`, 'warn');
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
    else status(activeFilterText() ? `Playing ${activeFilterText()}.` : 'All music.', 'info');
  };
  const params = new URLSearchParams(location.search);
  const qs = params.get('station');
  if (qs && catalog.stations.some((s) => s.id === qs)) {
    for (const f of FACETS) saved.filters[f] = f === 'stations' ? qs : '';
    saved.tab = 'stations';
  }
  renderDiscover();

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

  (window as any).__ariosifi = { engine, catalog, saved, map, steer, startListening, pickNext, history };
  $('#now').textContent = 'Press Play to start';
  setPlayIcon(false);
  renderPosition();
}

void main();
