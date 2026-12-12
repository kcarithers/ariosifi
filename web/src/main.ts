import './handoff';
import './style.css';
import { MAX_LAYERS, SKIP_FADE_SEC, type Mode, type PlaybackEngine } from './audio/contract';
import { createEngine } from './audio/create';
import { facet, loadCatalog, type Catalog, type Environment, type Preset, type Track } from './catalog';
import { LatestCommit } from './flow/latest';
import { mindPhrase } from './state/mind';
import { FULLSCREEN_ENABLED, SCENES_ENABLED } from './features';
import { Onboarding } from './ui/onboarding';
import { distance, eligible, ENERGY_BANDS, energyBand, hullOf, isPlayable, matchesFilters, nearCount, rank, regionCenter, setBlocked, setOffStations, type HardFilters, type MapPoint } from './flow/map';
import { FlowMap, MAP_NAME, shapeIcon, type Region } from './ui/flowmap';
import { StarSky } from './ui/sky';
import { FacetField } from './ui/facetfield';
import { savedLook } from './ui/flowmap';
import { cleanPoints, Constellations } from './state/constellations';
import { useNativeEngineIfAvailable } from './audio/native';
import { Listens } from './state/listens';
import { breakdown, taste, type Dimension } from './state/insights';
import { Favorites } from './state/favorites';
import { DEFAULT_STAGE_PREFS, DISPLAY_MODES, modeAfterToggle, normalizeStagePrefs, Stage, type StagePrefs } from './ui/stage';
import { Visualizer, VISUALIZERS, type AudioFeed, type VisualizerId } from './ui/visualizers';
import { NetworkWatch, RetryPolicy } from './state/reliability';
import { hasRecipe, renderStill } from './ui/scenes/view';
import { Account } from './account';
import { AccountUI } from './ui/account';

// Discover options. Each is an independent way to choose music; only one is active at a time.
const FACETS = ['stations', 'genres', 'moods', 'energy', 'activities', 'instruments', 'environments', 'favorites'] as const;
type Facet = (typeof FACETS)[number];
const FACET_LABEL: Record<Facet, string> = {
  stations: 'station', genres: 'genre', moods: 'mood', energy: 'energy level', activities: 'activity',
  instruments: 'instrument', environments: 'environment', favorites: 'favorites',
};

type Tab = Exclude<Facet, 'favorites'> | 'flow' | 'shapes';
type FacetTab = Exclude<Tab, 'flow' | 'shapes'>;
/** All music and Shapes both show the plain map (no facet coloring). */
const isFlow = (t: Tab): t is 'flow' | 'shapes' => t === 'flow' || t === 'shapes';
const VIEWS = ['home', 'music', 'ambiance', 'mixer', 'scenes', 'sound'] as const;
type View = (typeof VIEWS)[number];
/** Old names still open the right section (saved sessions, `?view=discover` links). */
const toView = (v: unknown): View | null =>
  v === 'discover' || (v === 'scenes' && !SCENES_ENABLED) ? 'music' : VIEWS.includes(v as View) ? (v as View) : null;
/** Phones have no Home button (Kyle 2026-12-11): Home is the PC landing page, reached from the logo. */
const isPhone = () => matchMedia('(max-width: 699px)').matches;
type Bus = 'master' | 'music' | 'ambient';

interface Saved {
  v: 1;
  view: View;
  /** Which Discover option is showing. Only one is active at a time. */
  tab: Tab;
  target: MapPoint;
  mode: Mode;
  /** One chosen value per facet ('' = any). Old saves had a single `genre`. */
  filters: Record<Facet, string>;
  genre?: string;
  layers: ({ id: string; gain: number; muted: boolean } | null)[];
  vol: { master: number; music: number; ambient: number };
  /** Muted from the Mixer (tap a name). Volume is kept so unmuting restores it. */
  busMuted?: Partial<Record<Bus, boolean>>;
  /** Always 'plus' for now: there are no plans until accounts and payments exist. */
  tier: 'free' | 'plus';
  /** A shape drawn on the Starmap: only the stars inside it play. Cleared by any other Discover choice. */
  region: Region | null;
  /** Repeat the playing track when it ends. */
  repeat?: boolean;
  /** Visual environment (visual state only). '' = none. */
  scene: string;
  stage: StagePrefs;
  /** Last track heard, so Resume picks up where you left off. */
  lastTrack: string;
  /** Where in that track you were (seconds), so Resume picks up mid-song. */
  lastPos?: number;
}

const KEY = 'ariosifi.session.v1';
const $ = <T extends HTMLElement>(s: string) => document.querySelector(s) as T;
const emptyFilters = (): Record<Facet, string> => Object.fromEntries(FACETS.map((k) => [k, ''])) as Record<Facet, string>;

function loadSaved(): Saved {
  const d: Saved = {
    v: 1,
    view: 'home',
    target: { attention: 0.4, energy: 0.35 },
    tab: 'stations',
    mode: 'fusion',
    filters: emptyFilters(),
    layers: [{ id: 'amb-rain-glass', gain: 0.55, muted: false }, null, null, null],
    vol: { master: 0.9, music: 0.85, ambient: 0.75 },
    tier: 'plus',
    region: null,
    scene: '',
    stage: { ...DEFAULT_STAGE_PREFS },
    lastTrack: '',
  };
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (s?.v !== 1) return d;
    const out: Saved = { ...d, ...s, filters: { ...d.filters, ...(s.filters ?? {}) }, stage: normalizeStagePrefs(s.stage) };
    delete out.genre;
    for (const k of Object.keys(out.filters)) if (!(FACETS as readonly string[]).includes(k)) delete (out.filters as Record<string, string>)[k];
    // Discover uses one option at a time: keep only the first filter from older saves.
    const first = FACETS.find((k) => out.filters[k]);
    for (const k of FACETS) if (k !== first) out.filters[k] = '';
    out.view = toView(out.view) ?? 'home';
    if (!out.tab || out.tab === ('favorites' as string)) out.tab = first && first !== 'favorites' ? first : 'stations';
    // Kyle 2026-12-11: no Free/Plus picker. Everything is open until accounts and payments exist.
    out.tier = 'plus';
    const pts = first ? null : cleanPoints(out.region?.points);
    out.region = pts ? { kind: out.region!.kind === 'box' ? 'box' : 'lasso', points: pts, id: out.region!.id, name: out.region!.name } : null;
    return out;
  } catch {
    return d;
  }
}

/** A stable hue per station for its card while there's no artwork. */
const hueOf = (id: string) => [...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
const esc = (x: string) => x.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

async function main() {
  const saved = loadSaved();
  /** A bus volume as heard: zero while muted from the Mixer. */
  const busVol = (k: Bus) => (saved.busMuted?.[k] ? 0 : saved.vol[k]);
  const save = () => {
    try {
      localStorage.setItem(KEY, JSON.stringify(saved));
    } catch {
      /* private mode / full storage: keep going in memory */
    }
  };
  const favs = new Favorites();
  const listens = new Listens();
  // Accounts + Plus. Does nothing (no button, no clock, no paywall) until the keys are set; see docs/accounts-setup.md.
  const account = new Account();
  const accountUI = new AccountUI(account, $('header.top'));
  void account.init();
  (window as any).__ariosifiAccount = account;
  setBlocked(favs.data.blocked);
  setOffStations(favs.data.offStations);
  let catalog: Catalog;
  try {
    catalog = await loadCatalog();
  } catch (e) {
    $('#status').textContent = `Catalog failed to load (${(e as Error).message}). Check your connection and reload to try again.`;
    return;
  }
  let engine: PlaybackEngine | null = null;
  const recent: string[] = [];
  // The line under the logo shows the listener's state of mind while music plays; other messages
  // show for a few seconds and then give the line back to it.
  let mind = '';
  let statusTimer = 0;
  const showMind = () => {
    const el = $('#status');
    if (!mind) return;
    el.dataset.kind = 'mind';
    if (el.textContent !== mind) {
      el.textContent = mind;
      el.classList.remove('mind-in');
      void el.offsetWidth; // restart the fade
      el.classList.add('mind-in');
    }
  };
  const status = (msg: string, kind = 'info') => {
    const el = $('#status');
    clearTimeout(statusTimer);
    if (msg === 'Playing.' && mind) return showMind();
    el.classList.remove('mind-in');
    el.textContent = msg;
    el.title = msg; // the full text when a phone cuts it short
    el.dataset.kind = kind;
    if (kind === 'info' && mind) statusTimer = window.setTimeout(showMind, 5000);
  };
  const setMind = (t: Track | null, playing: boolean) => {
    mind = t && playing ? mindPhrase(t) : '';
    const el = $('#status');
    if (mind && (el.dataset.kind === 'mind' || el.dataset.kind === 'info')) {
      clearTimeout(statusTimer);
      showMind();
    } else if (!mind && el.dataset.kind === 'mind') el.textContent = '';
  };

  const PLAY_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4v16l13-8z"/></svg>';
  const PAUSE_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4h4v16H6zM14 4h4v16h-4z"/></svg>';
  let onboarding: Onboarding | null = null; // first-run help, made once the page is built
  let shownPlaying: boolean | null = null;
  const setPlayIcon = (playing: boolean) => {
    if (playing === shownPlaying) return;
    shownPlaying = playing;
    const b = $('#play');
    b.innerHTML = playing ? PAUSE_SVG : PLAY_SVG;
    if (playing) onboarding?.played();
    b.setAttribute('aria-label', playing ? 'Pause' : 'Play');
    b.title = playing ? 'Pause' : 'Play';
    stage?.update();
    renderContinue();
  };

  const stationName = (id: string) => catalog.stations.find((s) => s.id === id)?.name ?? id;
  const themeOf = (id: string) => catalog.themes.find((t) => t.id === id);
  const envOf = (id: string) => catalog.environments.find((e) => e.id === id) ?? null;
  const trackOf = (id: string) => catalog.tracks.find((t) => t.id === id);

  /** The hard filter for one Discover option. */
  const filterFor = (k: Facet, v: string): HardFilters => {
    if (!v) return {};
    switch (k) {
      case 'energy':
        return { energy: [v] };
      case 'environments':
        return { stations: themeOf(v)?.stations ?? [] };
      case 'favorites':
        return { ids: favs.data.tracks };
      default:
        return { [k]: [v] };
    }
  };
  const activeFacet = (): Facet | null => FACETS.find((k) => saved.filters[k]) ?? null;
  /** The Discover choice without any drawn shape: what the Starmap shows as stars. */
  const baseFilters = (): HardFilters => {
    const k = activeFacet();
    return k ? filterFor(k, saved.filters[k]) : {};
  };
  const hardFilters = (): HardFilters => (saved.region && !activeFacet() ? { ...baseFilters(), region: saved.region.points } : baseFilters());
  const regionName = () => saved.region?.name ?? (saved.region?.kind === 'box' ? 'your box' : 'your shape');
  const labelOf = (k: Facet, v: string) =>
    k === 'stations' ? stationName(v) : k === 'environments' ? themeOf(v)?.name ?? v : k === 'energy' ? `${v} energy` : k === 'favorites' ? 'your favorite tracks' : v;
  const choiceLabel = (k: Facet, v: string) => (v ? labelOf(k, v) : `any ${FACET_LABEL[k]}`);
  const activeFilterText = () => {
    if (saved.region && !activeFacet()) return `the music in ${regionName()}`;
    const k = activeFacet();
    return k ? (k === 'favorites' ? 'your favorite tracks' : `${FACET_LABEL[k]} "${labelOf(k, saved.filters[k])}"`) : '';
  };
  const entitled = () => (saved.tier === 'plus' ? (['free', 'plus'] as ('free' | 'plus')[]) : (['free'] as ('free' | 'plus')[]));

  // ---- reliability: failed loads, retry with backoff, slow connections ----
  const retry = new RetryPolicy();
  const net = new NetworkWatch((low) => {
    engine?.setLowBandwidth?.(low);
    $('#net-note').textContent = low ? 'Slow connection: Ariosifi waits longer for each track and uses smaller files where they exist.' : '';
  });

  const rankCtx = () => ({
    filters: hardFilters(),
    entitledTiers: entitled(),
    recentIds: recent,
    current: engine?.current ?? null,
  });
  /** Ranked tracks minus ones that just failed to load (they get another chance later). */
  const ranked = () => {
    const r = rank(catalog.tracks, saved.target, rankCtx());
    const ok = r.ranked.filter((x) => !retry.isFailed(x.track.id));
    return { ...r, ranked: ok.length ? ok : r.ranked };
  };

  const pickNext = (): Track | null => {
    const r = ranked();
    if (!r.ranked.length) {
      status(`No tracks match ${activeFilterText()} yet. Pick another option, or All music under Browse by.`, 'warn');
      return null;
    }
    const cur = engine?.current?.id;
    const pick = r.ranked.find((x) => x.track.id !== cur) ?? r.ranked[0];
    if (r.widened) status('Playing the closest available tracks to your target.', 'info');
    recent.unshift(pick.track.id);
    recent.length = Math.min(recent.length, saved.region ? 20 : 4); // a shape shuffles: remember more
    return pick.track;
  };

  /** Next n ranked tracks for the native queue, without touching playback state. */
  const upcomingList = (n: number, moveOn = false): Track[] => {
    if (saved.repeat && !moveOn && engine?.current) return Array<Track>(n).fill(engine.current); // Repeat: the same track again
    const cur = engine?.current?.id;
    return ranked().ranked.map((r) => r.track).filter((t) => t.id !== cur).slice(0, n);
  };
  useNativeEngineIfAvailable(upcomingList);

  // Played tracks, newest last; the last entry is the current track. Back walks this list.
  const history: Track[] = [];
  let goingBack = false;

  let bufferTimers: ReturnType<typeof setTimeout>[] = [];
  const onBuffering = (waiting: boolean) => {
    for (const t of bufferTimers) clearTimeout(t);
    bufferTimers = [];
    $('.player').classList.toggle('buffering', waiting);
    if (!waiting) return;
    net.noteStall();
    bufferTimers.push(
      setTimeout(() => status('Slow connection: still loading the music. Background sounds keep playing.', 'warn'), 6000),
      // A track stuck for this long rarely recovers on its own: move on to the next one.
      setTimeout(() => {
        if (engine && !engine.paused && navigator.onLine !== false) {
          status('This track stopped loading, so moving to the next one.', 'warn');
          engine.setUpcoming?.(upcomingList(5, true));
          engine.skip();
        }
      }, 20000),
    );
  };

  const onLoadFailed = (t: Track, reason: string) => {
    const next = retry.failed(t.id, navigator.onLine === false);
    if (next.backoffMs) showRetry(next.backoffMs);
    else {
      status(`Couldn't load "${t.title}" (${reason}). Trying another track.`, 'warn');
      // Nothing is playing yet (first track failed): try the next one now. During playback the
      // current track keeps going and the next safe boundary picks a different track.
      if (engine && !engine.current && !engine.paused && wantsMusic()) setTimeout(() => void playNextNow(), 300);
    }
  };

  let retryTick: ReturnType<typeof setInterval> | null = null;
  const showRetry = (ms: number) => {
    const until = Date.now() + ms;
    queueMicrotask(renderNowIdle);
    const box = $('#retry');
    box.hidden = false;
    const paint = () => {
      const s = Math.max(0, Math.ceil((until - Date.now()) / 1000));
      $('#retry-msg').textContent =
        navigator.onLine === false
          ? `You're offline. Background sounds keep playing; music comes back when you reconnect (checking in ${s} s).`
          : `Can't reach the music right now. Trying again in ${s} s.`;
      if (s === 0) void retryNow();
    };
    if (retryTick) clearInterval(retryTick);
    retryTick = setInterval(paint, 1000);
    paint();
  };
  const hideRetry = () => {
    if (retryTick) clearInterval(retryTick);
    retryTick = null;
    $('#retry').hidden = true;
  };
  const retryNow = async () => {
    if (retryTick) clearInterval(retryTick);
    retryTick = null;
    retry.allowNow();
    $('#retry-msg').textContent = 'Trying again…';
    if (!engine || engine.paused || !wantsMusic()) return hideRetry();
    const cur = engine.current;
    const p = cur ? engine.position() : null;
    // Only interrupt when music has run out; otherwise the next boundary uses the fresh state.
    if (!cur || !p || (p.duration && p.duration - p.time < 8)) await playNextNow();
    else hideRetry();
  };
  $('#retry-now').addEventListener('click', () => void retryNow());
  window.addEventListener('online', () => {
    if (!$('#retry').hidden) void retryNow();
    else if (engine && !engine.paused) status('Back online.', 'info');
  });
  window.addEventListener('offline', () => status("You're offline. Background sounds keep playing; music resumes when you reconnect.", 'warn'));

  const playNextNow = async () => {
    const e = engine;
    if (!e) return;
    const t = pickNext();
    if (t) await e.transitionTo(t, e.current ? SKIP_FADE_SEC : undefined);
  };

  const ensureEngine = async () => {
    if (engine) return engine;
    engine = await createEngine({
      onTrackChange: (t) => {
        $('#now').textContent = t ? t.title : 'Nothing playing';
        const ns = $<HTMLButtonElement>('#now-sub');
        ns.hidden = !t;
        ns.textContent = t ? stationName(t.station) : '';
        ns.dataset.station = t?.station ?? '';
        ns.setAttribute('aria-label', t ? `Play the station ${stationName(t.station)}` : '');
        map.setActual(t ? { attention: t.attention, energy: t.energy } : null);
        renderHomeFlow();
        if (t) {
          if (retry.succeeded()) status('Music is back.', 'info');
          hideRetry();
          if (saved.lastTrack !== t.id) saved.lastPos = 0;
          saved.lastTrack = t.id;
          save();
        }
        listens.start(t?.id ?? null);
        setMind(t, !!t && !engine?.paused);
        if (t && !goingBack && history[history.length - 1]?.id !== t.id) {
          history.push(t);
          if (history.length > 50) history.shift();
        }
        goingBack = false;
        renderPosition();
        renderFavButton();
        renderContinue();
        stage.update();
      },
      onStatus: status,
      onPrevious: () => void back(),
      onBuffering,
      onLoadFailed,
    });
    // While backing off after repeated failures, don't hammer the network at every boundary.
    // Repeat plays the same track again when it ends; a skip still moves on.
    engine.nextProvider = () => (retry.blocked() ? null : saved.repeat && !engine!.skipping && engine!.current ? engine!.current : pickNext());
    engine.setTier(saved.tier);
    engine.setMode(saved.mode);
    engine.setMaster(busVol('master'));
    engine.setMusicVolume(busVol('music'));
    engine.setAmbientVolume(busVol('ambient'));
    engine.setLowBandwidth?.(net.low);
    (window as any).__ariosifi.engine = engine;
    return engine;
  };

  const wantsMusic = () => saved.mode !== 'soundscapes';
  const wantsAmbient = () => saved.mode !== 'music';

  /** The last track, if it's still playable under the current choice: Resume continues with it. */
  const resumeTrack = (): Track | null => {
    const t = trackOf(saved.lastTrack);
    if (!t) return null;
    return eligible([t], { entitledTiers: entitled(), filters: hardFilters() }).length ? t : null;
  };

  /** Start or resume. With `first`, switch to that track right away (a confirmed Discover choice). */
  const startListening = async (first?: Track) => {
    // Kyle 2026-12-11: full use for 7 days, then nothing without Plus.
    if (!account.access.canPlay) return accountUI.paywall();
    const e = await ensureEngine();
    await e.resume(busVol('master'));
    if (wantsAmbient()) await applyLayers();
    if (wantsMusic() && !e.current) $('#now').textContent = 'Starting music…';
    if (wantsMusic() && first) await e.transitionTo(first, e.current ? SKIP_FADE_SEC : undefined);
    else if (wantsMusic() && !e.current) {
      const r = resumeTrack();
      const t = r ?? pickNext();
      const at = r ? saved.lastPos ?? 0 : 0;
      if (t) await e.transitionTo(t);
      // Pick up where you left off in the song (Kyle 2026-12-11). The element may still be loading, so keep
      // trying for a few seconds until the jump sticks.
      if (t && r && at > 3 && at < (t.durationSec || Infinity) - 8 && e.seek) {
        const until = Date.now() + 4000;
        const jump = () => {
          if (e.current?.id !== t.id) return;
          if (e.position().time >= at - 1) return;
          e.seek!(at);
          if (Date.now() < until) setTimeout(jump, 250);
        };
        jump();
      }
    }
    setPlayIcon(true);
    setMind(engine?.current ?? null, true);
    // Only say "Playing" when something is: a song failed to load (its message stays) or is still loading.
    if (!retry.blocked() && (e.current || !wantsMusic())) status('Playing.', 'info');
    renderNowIdle();
  };
  /** With no song yet: "Starting music…" while the radio is trying, otherwise the Press Play hint. */
  function renderNowIdle() {
    if (engine?.current) return;
    const trying = !!engine && !engine.paused && wantsMusic();
    $('#now').textContent = trying ? (retry.blocked() ? "Can't reach the music. Retrying…" : 'Starting music…') : 'Press Play to start';
  }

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
    const r = await e.transitionTo(prev, SKIP_FADE_SEC);
    if (r === 'failed') goingBack = false;
  };

  /**
   * Bring the engine's layers in line with the saved mix, touching only slots that differ. Empty saved
   * slots are cleared only when `clear` is set (loading a complete environment replaces the mix).
   */
  const applyLayers = async (clear = false) => {
    const e = engine!;
    const snap = e.snapshot();
    for (let i = 0; i < MAX_LAYERS; i++) {
      const s = saved.layers[i];
      const cur = snap.layers[i];
      if (!s) {
        if (cur && clear) e.clearLayer(i);
        continue;
      }
      if (i >= e.layerCap) continue;
      if (cur?.id === s.id) {
        if (!clear) continue;
        e.setLayerGain(i, s.gain);
        e.setLayerMute(i, s.muted);
        continue;
      }
      const a = catalog.ambient.find((x) => x.id === s.id);
      if (a && (await e.setLayer(i, a, s.gain))) e.setLayerMute(i, s.muted);
    }
  };

  // Steering: keep the current track stable, then move toward the target at the next safe boundary.
  let steerTimer: ReturnType<typeof setTimeout> | null = null;
  let steerNow = false; // set by a click / pointer up, cleared by each commit
  const steer = new LatestCommit<MapPoint>(async (p, isCurrent) => {
    const now = steerNow;
    steerNow = false;
    saved.target = p;
    save();
    engine?.setUpcoming?.(upcomingList(5));
    renderContinue();
    const e = engine;
    if (!e || e.paused || !e.current) {
      // Idle view: a committed point explicitly starts radio (needs a gesture the first time).
      if (!e || !e.current) await startListening();
      return;
    }
    if (steerTimer) clearTimeout(steerTimer);
    if (now) {
      // A click or a released drag on the map is a request to hear that spot: change the song right away
      // with the short manual fade, instead of waiting a musical phrase and a full crossfade.
      if (distance(e.current, p) < 0.04) return;
      const next = pickNext();
      if (next && next.id !== e.current.id) void e.transitionTo(next, SKIP_FADE_SEC);
      return;
    }
    if (distance(e.current, p) < 0.12) return; // already close: next natural transition will follow the target
    const beat = e.current.bpm ? 60 / e.current.bpm : 0.5;
    const boundary = Math.max(4, 16 * beat); // ~one musical phrase
    status(`Steering toward your target in about ${Math.round(boundary)} s.`, 'info');
    steerTimer = setTimeout(() => {
      if (!isCurrent() || !engine || engine.paused) return;
      const next = pickNext();
      if (next && next.id !== engine.current?.id) void engine.transitionTo(next);
    }, boundary * 1000);
  }, 250);

  const constellations = new Constellations();
  const map = new FlowMap({
    root: $('#flowmap'),
    initial: saved.target,
    onInput: (p) => {
      steer.request(p);
      renderHomeFlow();
    },
    onCommit: (p) => {
      onboarding?.steered();
      // Point clears every other choice (Kyle 2026-12-11): no station, group or shape; the spot alone steers.
      if (FACETS.some((f) => saved.filters[f]) || saved.tab !== 'flow') {
        for (const f of FACETS) saved.filters[f] = '';
        saved.tab = 'flow';
        save();
        renderDiscover();
      }
      steer.request(p);
      steerNow = true;
      void steer.flush();
    },
    coverage: (p) => nearCount(catalog.tracks, p, { entitledTiers: entitled(), filters: baseFilters() }),
    countIn: (poly) => eligible(catalog.tracks, { entitledTiers: entitled(), filters: { ...baseFilters(), region: poly } }).length,
    constellations,
    onRegion: (r) => {
      // Every drawn shape is kept (Kyle couldn't find shapes he never "saved"): it gets a name now and
      // shows under Tool, ready to pick again. Rename or delete it from the same list.
      if (r && !r.id) {
        const c = constellations.add('', r.kind, r.points);
        r = { ...r, id: c.id, name: c.name };
        map.setRegion(r);
      }
      const same = !!r && !!saved.region && JSON.stringify(r.points) === JSON.stringify(saved.region.points);
      saved.region = r;
      if (r) {
        // A drawn shape is its own choice: it replaces any station, genre... pick.
        for (const f of FACETS) saved.filters[f] = '';
        saved.tab = 'shapes';
      }
      queueMicrotask(() => renderDiscover());
      if (r && !same) {
        saved.target = regionCenter(r.points);
        map.setValue(saved.target);
      }
      save();
      renderHomeFlow();
      renderContinue();
      if (same) return; // saved or renamed: the music doesn't change
      if (!r) {
        status('Shape cleared. Steering by your target again.', 'info');
        engine?.setUpcoming?.(upcomingList(5));
        return;
      }
      if (!engine || !engine.current || engine.paused) {
        void playRegion();
        return;
      }
      onFiltersChanged();
    },
    onPlayRegion: () => void playRegion(),
    onLook: (s) => homeSky.setStyle(s),
    onPickGroup: (v) => {
      onboarding?.steered();
      const k = saved.tab;
      if (isFlow(k)) return;
      if (saved.filters[k] === v && !saved.region) return; // already the choice
      void switchNow(k, v);
    },
  });
  map.setRegion(saved.region);
  /** Switch to a track inside the shape now (a tap, so it can start audio on phones too). */
  async function playRegion() {
    if (!saved.region) return;
    if (steerTimer) clearTimeout(steerTimer);
    engine?.setUpcoming?.(upcomingList(5));
    const t = wantsMusic() ? pickNext() : null;
    if (wantsMusic() && !t) return;
    await startListening(t ?? undefined);
    status(`Now playing ${activeFilterText()}.`, 'info');
  }
  const clearRegion = () => {
    if (!saved.region) return;
    saved.region = null;
    map.setRegion(null);
    renderHomeFlow();
  };
  // Home's small Flow Map: shows the target and the playing track, and opens the full map.
  const renderHomeFlow = () => {
    const place = (el: HTMLElement, q: MapPoint) => {
      el.style.left = `${q.attention * 100}%`;
      el.style.top = `${(1 - q.energy) * 100}%`;
    };
    const t = map.value;
    place($('#hf-target'), t);
    const cur = engine?.current;
    const act = $('#hf-actual');
    act.hidden = !cur;
    if (cur) place(act, { attention: cur.attention, energy: cur.energy });
    $('#hf-target').hidden = !!saved.region;
    $('#hf-region').setAttribute('d', saved.region ? saved.region.points.map((p, i) => `${i ? 'L' : 'M'}${(p.attention * 100).toFixed(2)} ${((1 - p.energy) * 100).toFixed(2)}`).join(' ') + ' Z' : '');
    homeSky.setRegion(saved.region?.points ?? null);
    syncField(true);
    $('#hf-readout').textContent = saved.region
      ? `Playing from ${regionName()}`
      : `Energy ${Math.round(t.energy * 100)}% · Attention ${Math.round(t.attention * 100)}%`;
    const list = constellations.list.slice(0, 6);
    $('#hf-consts').hidden = !list.length;
    $('#hf-consts').innerHTML = list
      .map((c) => `<button class="cst${saved.region?.id === c.id ? ' active' : ''}" data-cst="${c.id}" aria-pressed="${saved.region?.id === c.id}">${shapeIcon(c.points)}<span>${esc(c.name)}</span></button>`)
      .join('');
  };
  /** A station's dot color on the map: one clear hue per station. */
  const stationColor = (id: string) => `hsl(${hueOf(id)} 75% 68%)`;
  /** Keep both maps moving with what plays: beat pulse at the playing track, lines to the next picks. */
  function syncField(withNext = false) {
    const cur = engine?.current ?? null;
    const playing = !!cur && !!engine && !engine.paused;
    const at = cur ? { attention: cur.attention, energy: cur.energy } : null;
    const next = withNext && cur && !saved.region && !saved.repeat ? upcomingList(3).map((t) => ({ attention: t.attention, energy: t.energy })) : null;
    const heard = cur ? history.slice(0, history[history.length - 1]?.id === cur.id ? -1 : undefined).map((t) => ({ attention: t.attention, energy: t.energy })) : [];
    const pos = cur && engine ? engine.position() : null;
    for (const sky of [map.sky, homeSky, facetField.sky]) {
      sky.setPulse(at, cur?.bpm ?? null, playing);
      sky.setTrail(heard);
      sky.setProgress(pos && pos.duration ? pos.time / pos.duration : 0);
      sky.setTarget(saved.target);
      if (next || withNext) sky.setNext(next ?? []);
    }
  }
  const homeSky = new StarSky($<HTMLCanvasElement>('#hf-sky'), { small: true, style: savedLook() });
  constellations.onChange(() => renderHomeFlow());
  $('#hf-consts').addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-cst]');
    if (!b) return;
    for (const f of FACETS) saved.filters[f] = '';
    map.selectConstellation(b.dataset.cst!);
    void playRegion();
    renderDiscover();
  });
  const openFlow = () => {
    showView('music');
    saved.tab = 'flow';
    save();
    renderDiscover();
    document.querySelector<HTMLElement>('#flowmap .fm-plot')?.focus({ preventScroll: true });
  };
  $('#go-flow').addEventListener('click', openFlow);
  $('#hf-mini').addEventListener('click', openFlow);
  /** Stars for what the current choice can play. A chosen station shows the whole sky, with its own stars lit and outlined. */
  const renderMapPoints = () => {
    const tab = saved.tab;
    const k: Facet | null = isFlow(tab) ? (saved.filters.stations ? 'stations' : null) : tab;
    const sel = k ? saved.filters[k] : '';
    // In a mode, every track is shown, colored by its value in that mode; the chosen value's tracks are lit.
    const all = k ? eligible(catalog.tracks, { entitledTiers: entitled() }) : eligible(catalog.tracks, { entitledTiers: entitled(), filters: baseFilters() });
    const valueColor = (v: string): string => {
      if (!k || k === 'stations') return stationColor(v);
      if (k === 'energy') return ({ Low: '#7cc6ff', Medium: '#9be37a', High: '#ffb86b' } as Record<string, string>)[v] ?? '#dfe6ff';
      return `hsl(${hueOf(v)} ${k === 'environments' ? 70 : 72}% 66%)`;
    };
    const groupColor = (t: Track): string => {
      if (!k || k === 'stations') return stationColor(t.station);
      if (k === 'energy') return valueColor(energyBand(t.energy));
      if (k === 'environments') {
        const th = catalog.themes.find((x) => x.stations.includes(t.station));
        return th ? valueColor(th.id) : '#5a6670';
      }
      const v = facet(t, k)[0];
      return v ? valueColor(v) : '#5a6670';
    };
    const selF = k && sel ? filterFor(k, sel) : null;
    const pts = all.map((t) => ({ attention: t.attention, energy: t.energy, hi: !!selF && matchesFilters(t, selF), color: groupColor(t), id: t.id, fav: favs.has('tracks', t.id), tags: [...facet(t, 'instruments'), ...facet(t, 'moods')] }));
    map.setPoints(pts);
    homeSky.setPoints(pts);
    const st = k === 'stations' ? sel : '';
    const area = st ? { name: stationName(st), points: hullOf(pts.filter((p) => p.hi), 0.025), color: stationColor(st) } : selF ? { name: labelOf(k!, sel), points: hullOf(pts.filter((p) => p.hi), 0.025), color: '#ffffff' } : null;
    map.setStationArea(area && area.points.length >= 3 ? area : null);
    map.setChoice(!!selF);
    // Group names on the map for the Browse-by mode (Kyle 2026-12-11); hold one for a second to pick it.
    const gk = isFlow(tab) ? null : tab;
    map.setGroups(
      gk
        ? valuesOf(gk).map((o) => {
            const f = filterFor(gk, o.v);
            return { v: o.v, label: o.l, color: valueColor(o.v), points: all.filter((t) => matchesFilters(t, f)).map((t) => ({ attention: t.attention, energy: t.energy })) };
          })
        : [],
      gk ? saved.filters[gk] : '',
    );
    $('#hf-station').setAttribute('d', area && area.points.length >= 3 ? area.points.map((p, i) => `${i ? 'L' : 'M'}${(p.attention * 100).toFixed(2)} ${((1 - p.energy) * 100).toFixed(2)}`).join(' ') + ' Z' : '');
  };


  // ---- transport, modes, tier ----
  const togglePlay = async () => {
    if (engine && !engine.paused && engine.snapshot().contextState === 'running') {
      await engine.pause();
      setPlayIcon(false);
      setMind(null, false);
      status('Paused.', 'info');
      renderNowIdle();
    } else await startListening();
  };
  // The 7 days can end mid-song (or play can start from the lock screen): stop and show the paywall.
  account.subscribe((a) => {
    if (a.access.canPlay || !engine || engine.paused) return;
    void engine.pause().then(() => {
      setPlayIcon(false);
      setMind(null, false);
      renderNowIdle();
      accountUI.paywall();
    });
  });
  const next = () => {
    if (!engine?.current) void startListening();
    else {
      engine.setUpcoming?.(upcomingList(5, true));
      engine.skip();
    }
  };
  $('#play').addEventListener('click', () => void togglePlay());
  $('#skip').addEventListener('click', next);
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
    if (stage?.isOpen) stage.setPosition(p.time, p.duration, !seekEl.disabled);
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
  // Count listening time for My Sound (also while the screen is off).
  let lastTick = Date.now();
  setInterval(() => {
    const now = Date.now();
    const dt = (now - lastTick) / 1000;
    lastTick = now;
    const cur = engine?.current;
    if (cur && engine && !engine.paused) {
      listens.tick(cur.id, dt, now);
      const pos = engine.position().time;
      if (cur.id === saved.lastTrack && pos > 0 && Math.abs(pos - (saved.lastPos ?? 0)) >= 3) {
        saved.lastPos = Math.floor(pos); // saved every few seconds of play
        save();
      }
    }
    if (!document.hidden) {
      renderPosition();
      syncField();
    }
  }, 250);
  addEventListener('pagehide', () => listens.save());
  document.addEventListener('visibilitychange', () => document.hidden && listens.save());
  for (const r of document.querySelectorAll<HTMLInputElement>('input[name=mode]')) {
    r.checked = r.value === saved.mode;
    r.addEventListener('change', async () => {
      saved.mode = r.value as Mode;
      save();
      renderContinue();
      document.dispatchEvent(new Event('ariosifi:mode')); // the Mixer shows Music / Ambiance muted to match
      if (!engine) return;
      engine.setMode(saved.mode);
      if (!engine.paused) {
        if (wantsAmbient()) await applyLayers();
        if (wantsMusic() && !engine.current) {
          const t = pickNext();
          if (t) await engine.transitionTo(t);
        }
      }
    });
  }

  // ---- views ----
  // The fixed Music screen leaves room for the player dock, whatever its height.
  const dockEl = document.querySelector<HTMLElement>('.dock')!;
  const setDockH = () => document.documentElement.style.setProperty('--dock-h', `${dockEl.offsetHeight}px`);
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(setDockH).observe(dockEl);
  setDockH();
  const showView = (v: View) => {
    saved.view = v;
    save();
    for (const b of document.querySelectorAll<HTMLButtonElement>('.views [data-view]')) {
      const on = b.dataset.view === v;
      b.classList.toggle('active', on);
      if (on) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    }
    for (const s of document.querySelectorAll<HTMLElement>('section[data-view]')) s.hidden = s.dataset.view !== v;
    document.body.classList.toggle('v-music', v === 'music');
    document.body.classList.toggle('v-fit', v === 'music' || !!document.querySelector(`section[data-view="${v}"].fit-view`));
    scrollTo(0, 0); // a tab never opens part-way down (the logo bar stays in view)
    syncPreview();
    if (v === 'sound') renderSound();
    if (v === 'music') onboarding?.maybeStart();
  };
  for (const b of document.querySelectorAll<HTMLButtonElement>('.views [data-view]'))
    b.addEventListener('click', () => {
      if (stage.isOpen) stage.close(); // a tab in full screen leaves it for that tab
      showView(b.dataset.view as View);
    });
  $('#go-discover').addEventListener('click', () => showView('music'));
  $('#go-ambiance').addEventListener('click', () => showView('ambiance'));
  $('#go-home').addEventListener('click', () => showView('home'));
  $('#mix-add').addEventListener('click', () => showView('ambiance'));
  $('#go-scenes').addEventListener('click', () => showView('scenes'));

  // ---- Discover: one option at a time ----
  // Stations, genres, moods, energy, activities, instruments, environment themes and the Flow Map are
  // alternative ways to choose music. Picking a value in one clears the others. Changing them never
  // touches background sounds or the scene; music moves at the next safe boundary.
  const chipsEl = $('#dc-chips');
  const mapEl = $('#flowmap');
  let mapLent = false;
  let stageMap: Comment | null = null; // marks where the map goes back after full screen
  let stageTop: Comment | null = null; // same for the logo bar
  let stageDock: Comment | null = null; // and the player dock
  const fsBtn = $('#fullscreen');
  const FS_ENTER = fsBtn.innerHTML;
  const FS_EXIT = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 4h2v6H4V8h4zM14 4h2v4h4v2h-6zM4 14h6v6H8v-4H4zM14 14h6v2h-4v4h-2z" /></svg>';
  const countFor = (k: Facet, v: string) => eligible(catalog.tracks, { entitledTiers: entitled(), filters: filterFor(k, v) }).length;
  const valuesOf = (k: FacetTab): { v: string; l: string; title?: string }[] => {
    if (k === 'stations') return catalog.stations.filter((s) => s.status === 'live').map((s) => ({ v: s.id, l: favs.data.offStations.includes(s.id) ? `${s.name} (off)` : s.name }));
    if (k === 'energy') return ENERGY_BANDS.map((b) => ({ v: b, l: `${b} energy` }));
    if (k === 'environments') return catalog.themes.map((t) => ({ v: t.id, l: t.name, title: t.description }));
    return [...new Set(catalog.tracks.filter(isPlayable).flatMap((t) => facet(t, k)))].sort().map((v) => ({ v, l: v }));
  };
  const renderEmpty = () => {
    const k = activeFacet();
    const n = k ? countFor(k, saved.filters[k]) : 1;
    const box = $('#dc-empty');
    box.hidden = n > 0;
    if (n === 0)
      $('#dc-empty-msg').textContent = `No tracks match ${activeFilterText()} yet. Pick another option or show all music.`;
  };
  // Each Discover tab gets its own live map: tracks colored by that tab's choices.
  const facetField = new FacetField($('#dc-field'), (v) => {
    const k = saved.tab;
    if (!isFlow(k)) askSwitch(k, v);
  });
  const renderFacetField = (k: FacetTab) => {
    const pool = eligible(catalog.tracks, { entitledTiers: entitled() });
    const points = pool.map((t) => ({ attention: t.attention, energy: t.energy }));
    const groups = valuesOf(k).map((o) => {
      const f = filterFor(k, o.v);
      const members: number[] = [];
      pool.forEach((t, i) => {
        if (matchesFilters(t, f)) members.push(i);
      });
      return { v: o.v, label: o.l, members, color: k === 'stations' ? stationColor(o.v) : undefined };
    });
    facetField.render(points, groups, saved.filters[k]);
  };
  const chipValue = (e: Event) => (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-facet]')?.dataset.value ?? null;
  chipsEl.addEventListener('pointerover', (e) => {
    const v = chipValue(e);
    if (v) facetField.setFocus(v);
  });
  chipsEl.addEventListener('pointerleave', () => facetField.setFocus(null));
  chipsEl.addEventListener('focusin', (e) => {
    const v = chipValue(e);
    if (v) facetField.setFocus(v);
  });
  chipsEl.addEventListener('focusout', () => facetField.setFocus(null));
  // Music is one screen (Kyle 2026-12-11): Browse by (mode) → Choice (which station, genre...) → Look → Tool,
  // over a single map that stays put. Ripple and Sonar light up the chosen group's dots.
  const modeSel = $<HTMLSelectElement>('#mu-mode');
  const pickSel = $<HTMLSelectElement>('#mu-pick');
  const renderDiscover = () => {
    const tab = saved.tab;
    modeSel.value = tab;
    if (tab === 'shapes') {
      $('#mu-pick-l').textContent = 'Shape';
      const zones = constellations.list;
      const k = activeFacet();
      pickSel.innerHTML =
        (k ? `<option value="keep">${esc(labelOf(k, saved.filters[k]))}</option>` : '') +
        (zones.length ? '<option value="">Pick a shape…</option>' : '<option value="">No shapes yet: pick Box or Free to draw one</option>') +
        (saved.region && !saved.region.id ? `<option value="shape">Your shape</option>` : '') +
        zones.map((z) => `<option value="zone:${esc(z.id)}">${esc(z.name)}</option>`).join('');
      pickSel.value = k ? 'keep' : saved.region?.id ? `zone:${saved.region.id}` : saved.region ? 'shape' : '';
    } else if (tab === 'flow') {
      $('#mu-pick-l').textContent = 'Choice';
      const k = activeFacet();
      const cur = k ? 'keep' : saved.region ? 'keep' : 'all';
      pickSel.innerHTML =
        (k ? `<option value="keep">${esc(labelOf(k, saved.filters[k]))}</option>` : saved.region ? `<option value="keep">${esc(regionName())}</option>` : '') +
        `<option value="all">Everything (steer anywhere)</option>`;
      pickSel.value = cur;
    } else {
      $('#mu-pick-l').textContent = { stations: 'Station', genres: 'Genre', moods: 'Mood', energy: 'Energy', activities: 'Activity', instruments: 'Instrument', environments: 'Environment' }[tab];
      const other = activeFacet();
      const keep = (other && other !== tab) || (!other && saved.region);
      const cur = keep ? '__keep' : saved.filters[tab];
      pickSel.innerHTML =
        (keep ? `<option value="__keep">Choose ${FACET_LABEL[tab]}…</option>` : '') +
        `<option value="">Any ${FACET_LABEL[tab]}</option>` +
        valuesOf(tab)
          .map((o) => {
            const n = countFor(tab, o.v);
            return `<option value="${esc(o.v)}"${n ? '' : ' disabled'}>${esc(o.l[0].toUpperCase() + o.l.slice(1))} (${n})</option>`;
          })
          .join('');
      pickSel.value = cur;
    }
    renderMapPoints();
    renderTool();
    // Chips for the full-screen Radio sheet (it borrows them, with search): the mode's choices, or stations.
    const ct: FacetTab = isFlow(tab) ? 'stations' : tab;
    const cc = saved.filters[ct];
    chipsEl.innerHTML =
      `<button class="chip${cc ? '' : ' active'}" data-facet="${ct}" data-value="" aria-pressed="${!cc}">Any ${FACET_LABEL[ct]}</button>` +
      valuesOf(ct)
        .map((o) => {
          const n = countFor(ct, o.v);
          const chip = `<button class="chip${cc === o.v ? ' active' : ''}${n ? '' : ' none'}" data-facet="${ct}" data-value="${esc(o.v)}" aria-pressed="${cc === o.v}">${esc(o.l)} <span class="count" aria-label="${n} tracks">${n}</span></button>`;
          if (ct !== 'stations') return chip;
          const fav = favs.has('stations', o.v);
          return `<span class="chip-pair">${chip}<button class="chip-fav" data-fav-station="${esc(o.v)}" aria-pressed="${fav}" aria-label="${fav ? 'Remove' : 'Add'} ${esc(o.l)} ${fav ? 'from' : 'to'} favorites" title="Favorite">${fav ? '♥' : '♡'}</button></span>`;
        })
        .join('');
  };
  modeSel.addEventListener('change', () => {
    saved.tab = modeSel.value as Tab;
    save();
    renderDiscover(); // only the map's colors change until you pick something
  });
  pickSel.addEventListener('change', () => {
    const v = pickSel.value;
    const tab = saved.tab;
    if (!isFlow(tab)) {
      if (v === '__keep') return;
      void switchNow(tab, v);
      return;
    }
    if (v === 'keep' || v === '' || v === 'shape') return;
    if (v === 'all') {
      clearRegion();
      setFilter(null, '');
    } else if (v.startsWith('zone:')) {
      for (const f of FACETS) saved.filters[f] = '';
      map.selectConstellation(v.slice(5));
      void playRegion();
    }
    renderDiscover();
  });
  const lookSel = $<HTMLSelectElement>('#mu-look');
  lookSel.value = map.sky.style;
  lookSel.addEventListener('change', () => mapEl.querySelector<HTMLButtonElement>(`.fm-looks [data-look="${lookSel.value}"]`)?.click());
  const toolSel = $<HTMLSelectElement>('#mu-tool');
  /** Draw (Kyle 2026-12-11): Point / Box / Free, then Save current… and Delete current for the shape in use. */
  function renderTool() {
    const r = saved.region;
    toolSel.innerHTML =
      `<option value="steer">Point</option><option value="box">Box</option><option value="lasso">Free</option>` +
      (r ? `<optgroup label="${esc(r.name ?? 'This shape')}"><option value="save">Save current…</option>${r.id ? '<option value="delete">Delete current</option>' : ''}</optgroup>` : '');
    toolSel.value = map.mode;
  }
  toolSel.addEventListener('change', () => {
    const v = toolSel.value;
    const r = saved.region;
    if (v === 'save' && r) {
      const name = (prompt('Name this shape', r.name ?? '') ?? '').trim();
      if (name) {
        if (r.id) constellations.rename(r.id, name);
        const c = r.id ? constellations.get(r.id)! : constellations.add(name, r.kind, r.points);
        saved.region = { ...r, id: c.id, name: c.name };
        map.setRegion(saved.region);
        save();
        status(`Saved "${c.name}". Find it under Shapes.`, 'info');
      }
      renderDiscover();
      return;
    }
    if (v === 'delete' && r?.id) {
      askFirst(`Delete the shape "${r.name ?? 'Shape'}"?`, () => {
        constellations.remove(r.id!);
        saved.region = { ...r, id: undefined, name: undefined };
        map.setRegion(saved.region);
        save();
        status('Shape deleted. It stays on the map until you pick something else.', 'info');
        renderDiscover();
      });
      renderTool();
      return;
    }
    map.setMode(v as 'steer' | 'box' | 'lasso');
  });
  const setFilter = (k: Facet | null, v: string) => {
    for (const f of FACETS) saved.filters[f] = f === k ? v : '';
    if (k) clearRegion();
    save();
    renderDiscover();
    onFiltersChanged();
  };
  // Picking a Discover option (or a station card on Home) asks first, then switches straight away on OK.
  const dlg = $<HTMLDialogElement>('#confirm');
  let pending: { k: Facet; v: string } | null = null;
  let pendingDo: (() => void) | null = null; // any other question the same dialog asks
  const askFirst = (msg: string, yes: () => void) => {
    pending = null;
    pendingDo = yes;
    $('#confirm-msg').textContent = msg;
    dlg.showModal();
  };
  const askSwitch = (k: Facet, v: string) => {
    if (!saved.region && saved.filters[k] === v && FACETS.every((f) => f === k || !saved.filters[f]) && engine?.current && !engine.paused) {
      status(`Already playing ${choiceLabel(k, v)}.`, 'info');
      return;
    }
    pending = { k, v };
    pendingDo = null;
    $('#confirm-msg').textContent =
      k === 'favorites' ? 'Play your favorite tracks?' : (k === 'stations' || k === 'environments') && v ? `Switch to ${choiceLabel(k, v)}?` : `Switch to ${choiceLabel(k, v)} music?`;
    dlg.showModal();
  };
  chipsEl.addEventListener('click', (ev) => {
    const fv = (ev.target as HTMLElement).closest<HTMLButtonElement>('[data-fav-station]');
    if (fv) {
      const on = favs.toggle('stations', fv.dataset.favStation!);
      status(on ? `Saved ${stationName(fv.dataset.favStation!)} to favorites.` : `Removed ${stationName(fv.dataset.favStation!)} from favorites.`, 'info');
      return;
    }
    const b = (ev.target as HTMLElement).closest<HTMLButtonElement>('button[data-facet]');
    if (!b) return;
    askSwitch(b.dataset.facet as Facet, b.dataset.value ?? '');
  });
  // Runs inside the OK tap, so the first Play can start audio on iPad/iPhone too.
  $('#confirm-ok').addEventListener('click', (ev) => {
    ev.preventDefault();
    dlg.close('ok');
    const p = pending;
    const d = pendingDo;
    pending = null;
    pendingDo = null;
    if (d) d();
    else if (p) void switchNow(p.k, p.v);
  });
  dlg.addEventListener('close', () => {
    pending = null;
  });
  // Tap the station under the song name: play that station. The song keeps going; what follows comes from it.
  $('#now-sub').addEventListener('click', () => {
    const id = $('#now-sub').dataset.station;
    if (!id) return;
    if (saved.filters.stations === id && !saved.region) {
      status(`Already playing ${stationName(id)}.`, 'info');
      return;
    }
    for (const f of FACETS) saved.filters[f] = f === 'stations' ? id : '';
    saved.tab = 'stations'; // the first dropdown says what is driving the music
    clearRegion();
    saved.tab = 'stations';
    save();
    renderDiscover();
    renderContinue();
    renderStations();
    renderMapPoints();
    if (steerTimer) clearTimeout(steerTimer);
    engine?.setUpcoming?.(upcomingList(5));
    syncField(true);
    status(`Playing ${stationName(id)}. The next songs come from this station.`, 'info');
  });
  const switchNow = async (k: Facet, v: string) => {
    for (const f of FACETS) saved.filters[f] = f === k ? v : '';
    if (k !== 'favorites') saved.tab = k;
    clearRegion();
    save();
    renderDiscover();
    renderContinue();
    renderStations();
    if (steerTimer) clearTimeout(steerTimer);
    engine?.setUpcoming?.(upcomingList(5));
    renderMapPoints();
    syncField(true);
    // The playing song already fits the new choice: keep it; what follows comes from the choice (Kyle 2026-12-11).
    const cur = engine?.current;
    if (cur && engine && !engine.paused && matchesFilters(cur, hardFilters())) {
      status(`Playing ${choiceLabel(k, v)}. This song fits, so it keeps going.`, 'info');
      return;
    }
    const nextT = wantsMusic() ? pickNext() : null; // pickNext explains when nothing matches
    if (wantsMusic() && !nextT) return;
    await startListening(nextT ?? undefined);
    status(`Now playing ${choiceLabel(k, v)}.`, 'info');
  };
  $('#dc-relax').addEventListener('click', () => {
    clearRegion();
    setFilter(null, '');
    status('Showing all music.', 'info');
  });
  const stationInfo = () => {
    const s = catalog.stations.find((x) => x.id === saved.filters.stations);
    const th = themeOf(saved.filters.environments);
    $('#station-info').textContent =
      s && saved.tab === 'stations'
        ? `${s.name}: ${s.shortDescription ?? s.identity}`
        : th && saved.tab === 'environments'
          ? `${th.name}: ${th.description ?? ''} Music from ${th.stations.map(stationName).join(', ')}. Your scene stays as it is.`
          : saved.tab === 'energy'
            ? 'Energy is how driving the music feels, from calm (low) to lively (high).'
            : isFlow(saved.tab)
              ? `Every dot is a track you can hear, colored by station. It pulses with what's playing; dashed lines show what comes next. Point with the ring, or draw a shape.`
              : '';
  };
  const onFiltersChanged = () => {
    stationInfo();
    renderMapPoints();
    renderContinue();
    renderStations();
    engine?.setUpcoming?.(upcomingList(5));
    const r = rank(catalog.tracks, saved.target, rankCtx());
    if (!r.ranked.length) {
      status(`No tracks match ${activeFilterText()} yet. Pick another option, or All music under Browse by.`, 'warn');
      return; // keep healthy playback; never drop the user's constraint silently
    }
    const cur = engine?.current;
    if (engine && !engine.paused && cur && !matchesFilters(cur, hardFilters())) {
      // Current track no longer fits: move at the next phrase boundary, same as Map steering.
      if (steerTimer) clearTimeout(steerTimer);
      status('Changing to match your selection in a few seconds.', 'info');
      steerTimer = setTimeout(() => {
        const n = pickNext();
        if (n && engine && !engine.paused) void engine.transitionTo(n);
      }, 4000);
    } else if (r.widened) status('Playing the closest available tracks to your target.', 'info');
    else status(activeFilterText() ? `Playing ${activeFilterText()}.` : 'All music.', 'info');
  };
  const params = new URLSearchParams(location.search);
  const qv = toView(params.get('view'));
  if (qv) saved.view = qv;
  else if (saved.view === 'home' && isPhone()) saved.view = 'music';
  const qs = params.get('station');
  if (qs && catalog.stations.some((s) => s.id === qs)) {
    for (const f of FACETS) saved.filters[f] = f === 'stations' ? qs : '';
    clearRegion();
    saved.tab = 'stations';
  }

  // ---- Mixer: one row per sound (All, Music, Ambiance, then each background sound), Perchy-style ----
  const setBus = (k: Bus, v: number) => {
    if (!engine) return;
    if (k === 'master') engine.setMaster(v);
    else if (k === 'music') engine.setMusicVolume(v);
    else engine.setAmbientVolume(v);
  };
  const busPaint: Partial<Record<Bus, () => void>> = {};
  for (const row of document.querySelectorAll<HTMLElement>('#mix-rows [data-bus]')) {
    const k = row.dataset.bus as Bus;
    const pill = row.querySelector<HTMLButtonElement>('.mix-pill')!;
    const s = row.querySelector<HTMLInputElement>('input')!;
    s.value = String(saved.vol[k]);
    const paint = () => {
      const m = !!saved.busMuted?.[k];
      pill.setAttribute('aria-pressed', String(!m));
      row.classList.toggle('muted', m);
    };
    paint();
    s.addEventListener('input', () => {
      saved.vol[k] = +s.value;
      if (saved.busMuted?.[k]) {
        saved.busMuted[k] = false; // moving a muted slider brings it back
        paint();
      }
      save();
      if (engine && !engine.paused) setBus(k, busVol(k));
    });
    pill.addEventListener('click', () => {
      // Music or Ambiance always stays on (same rule as the toggles); All mutes everything.
      const other = k === 'music' ? 'ambient' : k === 'ambient' ? 'music' : null;
      if (other && !saved.busMuted?.[k] && saved.busMuted?.[other]) {
        status('Music or Ambiance stays on.');
        return;
      }
      saved.busMuted = { ...saved.busMuted, [k]: !saved.busMuted?.[k] };
      save();
      paint();
      if (engine && !engine.paused) setBus(k, busVol(k));
      if (k !== 'master') modeFromMixer();
    });
    busPaint[k] = paint;
  }
  /** The Mixer mirrors what plays: Music mutes Ambiance, Ambiance mutes Music, Fusion has both on. */
  function mixerFromMode() {
    const m = saved.mode;
    saved.busMuted = { ...saved.busMuted, music: m === 'soundscapes', ambient: m === 'music' };
    save();
    for (const k of ['music', 'ambient'] as const) {
      busPaint[k]?.();
      if (engine && !engine.paused) setBus(k, busVol(k));
    }
  }
  /** And the other way: unmuting or muting Music / Ambiance in the Mixer picks the matching mode. */
  function modeFromMixer() {
    const mu = !saved.busMuted?.music;
    const am = !saved.busMuted?.ambient;
    const want: Mode | null = mu && am ? 'fusion' : mu ? 'music' : am ? 'soundscapes' : null;
    if (!want || want === saved.mode) return;
    const r = document.querySelector<HTMLInputElement>(`input[name=mode][value="${want}"]`);
    if (!r) return;
    r.checked = true;
    r.dispatchEvent(new Event('change', { bubbles: true }));
  }
  document.addEventListener('ariosifi:mode', mixerFromMode);
  // Music and Ambiance toggles (Kyle 2026-12-11: no Fusion); one always stays on.
  const paintToggles = () => {
    for (const b of document.querySelectorAll<HTMLElement>('.mode-togs [data-tog]'))
      b.setAttribute('aria-pressed', String(b.dataset.tog === 'music' ? saved.mode !== 'soundscapes' : saved.mode !== 'music'));
  };
  document.addEventListener('ariosifi:mode', paintToggles);
  paintToggles();
  document.querySelector('.mode-togs')?.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-tog]');
    const m = b && modeAfterToggle(saved.mode, b.dataset.tog as 'music' | 'ambient');
    const r = m && document.querySelector<HTMLInputElement>(`input[name=mode][value="${m}"]`);
    if (!r) return;
    r.checked = true;
    r.dispatchEvent(new Event('change', { bubbles: true }));
  });
  mixerFromMode();

  const paintFill = (r: HTMLInputElement) => r.style.setProperty('--fill', `${+r.value * 100}%`);
  for (const box of ['#mix-rows', '#amb-slots'])
    $(box).addEventListener('input', (ev) => {
      if ((ev.target as HTMLElement).matches('input[type=range]')) paintFill(ev.target as HTMLInputElement);
    });
  const paintFills = () => document.querySelectorAll<HTMLInputElement>('.mix-row input[type=range]').forEach(paintFill);

  // ---- Ambiance: tap sounds to layer them (up to 4); the Mixer gets a row for each ----
  const AMB_ICONS: [RegExp, string][] = [
    [/rain/, '🌧️'], [/fan/, '🌀'], [/ocean|wave/, '🌊'], [/fire|hearth/, '🔥'], [/desert/, '🏜️'], [/wind|breeze/, '🍃'],
    [/stream|river|brook/, '💧'], [/room/, '🛋️'], [/noise-brown/, '🟤'], [/noise-pink/, '🌸'], [/noise/, '〰️'], [/bird/, '🐦'], [/thunder|storm/, '⛈️'],
  ];
  const ambIcon = (id: string) => AMB_ICONS.find(([r]) => r.test(id))?.[1] ?? '🔉';
  const slotsEl = $('#amb-slots');
  /** Pick (or clear) the sound in one slot, keeping its level. */
  const setSlot = async (i: number, id: string, gain: number) => {
    const a = catalog.ambient.find((x) => x.id === id);
    saved.layers[i] = a ? { id: a.id, gain, muted: false } : null;
    // Choosing a sound means you want to hear sounds: leave "Music only".
    if (a && saved.mode === 'music') {
      saved.mode = 'fusion';
      for (const r of document.querySelectorAll<HTMLInputElement>('input[name=mode]')) r.checked = r.value === saved.mode;
      engine?.setMode(saved.mode);
      document.dispatchEvent(new Event('ariosifi:mode'));
    }
    save();
    renderLayers();
    renderContinue();
    if (!engine || engine.paused) {
      if (a) await startListening(); // the choice is the gesture that starts audio
      return;
    }
    if (a) {
      await engine.setLayer(i, a, gain);
      engine.setLayerMute(i, false);
    } else engine.clearLayer(i);
  };
  // Ambiance: pre-mix up to 4 sounds, each a dropdown and its own level. The Mixer then has one Ambiance row.
  const renderLayers = () => {
    slotsEl.innerHTML = '';
    for (let i = 0; i < MAX_LAYERS; i++) {
      const s = saved.layers[i];
      const used = new Set(saved.layers.filter((l, j) => l && j !== i).map((l) => l!.id));
      const row = document.createElement('div');
      row.className = 'mix-row amb-slot' + (s ? '' : ' vacant') + (s?.muted ? ' muted' : '');
      row.innerHTML = `<label class="mix-pill amb-pick"><span aria-hidden="true">${s ? ambIcon(s.id) : '＋'}</span><select aria-label="Sound ${i + 1}"><option value="">${s ? 'None' : 'Add a sound'}</option>${catalog.ambient
        .filter((a) => !used.has(a.id))
        .map((a) => `<option value="${esc(a.id)}" ${s?.id === a.id ? 'selected' : ''}>${esc(a.title)}</option>`)
        .join('')}</select></label><input type="range" min="0" max="1" step="0.01" value="${s?.gain ?? 0.55}" aria-label="Sound ${i + 1} level" ${s ? '' : 'disabled'}>`;
      const sel = row.querySelector('select')!;
      const vol = row.querySelector<HTMLInputElement>('input')!;
      sel.addEventListener('change', () => void setSlot(i, sel.value, +vol.value));
      vol.addEventListener('input', () => {
        const l = saved.layers[i];
        if (!l) return;
        l.gain = +vol.value;
        save();
        engine?.setLayerGain(i, l.gain);
      });
      slotsEl.append(row);
    }
    const n = saved.layers.filter(Boolean).length;
    $('#amb-note').textContent = n ? `${n} of ${MAX_LAYERS} sounds in your mix. Set the overall Ambiance level in the Mixer.` : 'No background sounds. Music plays on its own.';
    paintFills();
  };

  // ---- My Sound: what you listen to, love and skip, and how it maps to stations, genres and the field ----
  let soundDim: Dimension = 'stations';
  let soundRange: 'today' | 'all' = 'all';
  let soundShow: 'map' | 'breakdown' | 'top' | 'stations' = 'map';
  const DIM_LABEL: Record<Dimension, string> = { stations: 'Stations', genres: 'Genres', moods: 'Moods', instruments: 'Instruments', activities: 'Activities', energy: 'Energy' };
  const dimLabel = (d: Dimension, v: string) => (d === 'stations' ? stationName(v) : d === 'energy' ? `${v[0].toUpperCase()}${v.slice(1)} energy` : v);
  const fmtDur = (sec: number) => {
    const m = Math.round(sec / 60);
    return m < 60 ? `${m} min` : `${Math.floor(m / 60)}h ${m % 60}m`;
  };
  function renderSound() {
    const st = listens.tracksFor(soundRange);
    const fav = new Set(favs.data.tracks);
    const nope = new Set(favs.data.blocked);
    const known = catalog.tracks;
    const total = Object.values(st).reduce((a, s) => a + s.sec, 0);
    const heard = known.filter((t) => (st[t.id]?.sec ?? 0) >= 5);
    const today = listens.data.days[new Date().toLocaleDateString('en-CA')] ?? 0;
    $<HTMLSelectElement>('#ms-range').value = soundRange;
    $('#ms-tiles').innerHTML = [
      [fmtDur(total), soundRange === 'today' ? 'today' : 'listened'],
      ...(soundRange === 'all' ? [[fmtDur(today), 'today']] : []),
      [String(heard.length), 'songs'],
      [String(fav.size), 'faves'],
      [String(nope.size), 'not for me'],
    ]
      .map(([n, l]) => `<span class="ms-tile"><b>${n}</b> ${l}</span>`)
      .join('');

    // Where your taste sits: heard tracks sized by time, favorites ringed, "not for me" crossed.
    const tz = taste(known, st, fav, nope);
    const maxSec = Math.max(1, ...heard.map((t) => st[t.id].sec));
    const X = (t: { attention: number }) => (t.attention * 100).toFixed(2);
    const Y = (t: { energy: number }) => ((1 - t.energy) * 62.5).toFixed(2);
    const dots: string[] = [];
    for (const t of known) {
      const sec = st[t.id]?.sec ?? 0;
      const f = fav.has(t.id);
      const n = nope.has(t.id);
      if (n) dots.push(`<path class="ms-nope" d="M${+X(t) - 1.2} ${+Y(t) - 1.2}l2.4 2.4m0 -2.4l-2.4 2.4"/>`);
      else if (sec >= 5 || f) {
        const r = 0.7 + 2.3 * Math.sqrt(sec / maxSec);
        dots.push(`<circle cx="${X(t)}" cy="${Y(t)}" r="${r.toFixed(2)}" fill="${stationColor(t.station)}" opacity=".8"><title>${esc(t.title)} · ${esc(stationName(t.station))}${sec ? ` · ${fmtDur(sec)}` : ''}</title></circle>`);
        if (f) dots.push(`<circle class="ms-fav" cx="${X(t)}" cy="${Y(t)}" r="${(r + 1).toFixed(2)}"/>`);
      }
    }
    const mark = (p: { attention: number; energy: number } | null, cls: string, label: string) =>
      p ? `<g class="${cls}"><circle cx="${X(p)}" cy="${Y(p)}" r="2.6"/><text x="${X(p)}" y="${(+Y(p) - 4).toFixed(2)}">${label}</text></g>` : '';
    $('#ms-map').innerHTML = `<svg viewBox="0 0 100 62.5" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Your listening on the energy and attention map">
      <path class="ms-grid" d="M50 0V62.5M0 31.25H100"/>${dots.join('')}
      ${heard.length ? mark(tz.heard, 'ms-c heard', 'You listen') : ''}${mark(tz.fav, 'ms-c fav', 'You love')}${mark(tz.nope, 'ms-c nope', 'Not for you')}
      <text class="ms-ax" x="1.5" y="4">Lively</text><text class="ms-ax" x="1.5" y="61">Calm</text><text class="ms-ax end" x="98.5" y="61">Engaging →</text></svg>`;
    const pct = (v: number) => `${Math.round(v * 100)}%`;
    $('#ms-taste').textContent = tz.heard && heard.length
      ? `What you hear averages ${pct(tz.heard.energy)} energy and ${pct(tz.heard.attention)} attention.` +
        (tz.fav ? ` Your favorites sit at ${pct(tz.fav.energy)} energy, ${pct(tz.fav.attention)} attention.` : '') +
        (tz.nope ? ` Tracks you turned down average ${pct(tz.nope.energy)} energy, ${pct(tz.nope.attention)} attention.` : '')
      : 'Play some music and this fills in with what you hear, love and skip.';

    // Breakdown for the chosen dimension.
    $<HTMLSelectElement>('#ms-by').value = soundDim;
    $<HTMLSelectElement>('#ms-show').value = soundShow;
    $('#ms-by-wrap').hidden = soundShow !== 'breakdown';
    for (const el of document.querySelectorAll<HTMLElement>('#view-sound [data-pane]')) el.hidden = el.dataset.pane !== soundShow;
    $('#ms-taste').hidden = soundShow !== 'map';
    renderStationSwitches(st);
    const rows = breakdown(known, st, fav, nope, soundDim);
    const top = Math.max(0.0001, ...rows.map((r) => r.share));
    $('#ms-rows').innerHTML = rows.length
      ? rows
          .slice(0, 14)
          .map(
            (r) => `<li class="ms-row"${soundDim === 'stations' ? ` style="--c:${stationColor(r.value)}"` : ''}>
            <span class="ms-name">${esc(dimLabel(soundDim, r.value))}</span>
            <span class="ms-bar"><i style="width:${((r.share / top) * 100).toFixed(1)}%"></i></span>
            <span class="ms-num">${r.sec ? fmtDur(r.sec) : '–'}</span>
            <span class="ms-meta">${r.plays} play${r.plays === 1 ? '' : 's'}${r.skips ? ` · ${r.skips} skipped` : ''}${r.fav ? ` · <b class="ms-heart">♥ ${r.fav}</b>` : ''}${r.nope ? ` · <b class="ms-x">✕ ${r.nope}</b>` : ''}</span>
          </li>`,
          )
          .join('')
      : `<li class="hint">Nothing yet for ${DIM_LABEL[soundDim].toLowerCase()}.</li>`;

    // Most played songs.
    const topTracks = heard.sort((a, b) => st[b.id].sec - st[a.id].sec).slice(0, 8);
    $('#ms-top').innerHTML = topTracks.length
      ? topTracks
          .map((t) => `<li><span class="ms-name">${fav.has(t.id) ? '♥ ' : ''}${esc(t.title)}</span><span class="hint">${esc(stationName(t.station))} · ${fmtDur(st[t.id].sec)} · ${st[t.id].plays} play${st[t.id].plays === 1 ? '' : 's'}</span></li>`)
          .join('')
      : '<li class="hint">Your most played songs show up here.</li>';
    $('#ms-since').textContent = soundRange === 'today' ? 'Today so far, on this device only. Favorites count all time.' : `Counting since ${new Date(listens.data.since).toLocaleDateString()}, on this device only.`;
  }
  $('#ms-by').addEventListener('change', (e) => {
    soundDim = (e.target as HTMLSelectElement).value as Dimension;
    renderSound();
  });
  $('#ms-range').addEventListener('change', (e) => {
    soundRange = (e.target as HTMLSelectElement).value as typeof soundRange;
    renderSound();
  });
  $('#ms-show').addEventListener('change', (e) => {
    soundShow = (e.target as HTMLSelectElement).value as typeof soundShow;
    renderSound();
  });
  /** Stations on / off: a switched-off station never plays unless you pick it directly in Music. */
  function renderStationSwitches(st: typeof listens.data.tracks) {
    const off = new Set(favs.data.offStations);
    const secOf = new Map<string, number>();
    for (const t of catalog.tracks) secOf.set(t.station, (secOf.get(t.station) ?? 0) + (st[t.id]?.sec ?? 0));
    const live = catalog.stations.filter((x) => x.status === 'live');
    $('#ms-stations').innerHTML =
      `<p class="hint ms-st-note">${off.size ? `${off.size} station${off.size === 1 ? ' is' : 's are'} off and won't come up on their own. Tap to turn back on.` : 'Tap a station to turn it off. It won\'t come up on its own, but you can still pick it in Music.'}</p>` +
      live
        .map(
          (x) => `<button class="ms-st${off.has(x.id) ? ' off' : ''}" data-off-station="${x.id}" aria-pressed="${!off.has(x.id)}" style="--c:${stationColor(x.id)}">
          <i aria-hidden="true"></i><span>${esc(x.name)}</span><small>${off.has(x.id) ? 'Off' : secOf.get(x.id) ? fmtDur(secOf.get(x.id)!) : 'On'}</small></button>`,
        )
        .join('');
  }
  $('#ms-stations').addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-off-station]');
    if (!b) return;
    const id = b.dataset.offStation!;
    const nowOff = favs.toggle('offStations', id); // the favorites listener refreshes Music and the map
    renderSound();
    status(nowOff ? `${stationName(id)} is off. It won't come up on its own.` : `${stationName(id)} is back on.`, 'info');
    // Turning off the station that is playing moves on to something else.
    const cur = engine?.current;
    if (nowOff && cur?.station === id && !engine!.paused && !(saved.filters.stations === id && !saved.region)) {
      const n = pickNext();
      if (n) void engine!.transitionTo(n);
    }
  });
  $('#ms-reset').addEventListener('click', () =>
    askFirst('Clear your listening history? Favorites and "not for me" stay.', () => {
      listens.clear();
      renderSound();
    }),
  );

  // ---- Home: Continue Listening, station cards, favorites ----
  const soundName = (id: string) => catalog.ambient.find((a) => a.id === id)?.title ?? id;
  const selectionText = () => {
    const k = activeFacet();
    if (k) return k === 'favorites' ? 'Your favorite tracks' : k === 'stations' ? stationName(saved.filters[k]) : labelOf(k, saved.filters[k]);
    if (saved.region) return `${saved.region.name ?? 'Your shape'} on the ${MAP_NAME}`;
    return `All music, steered by your ${MAP_NAME}`;
  };
  function renderContinue() {
    const playing = !!engine && !engine.paused && !!engine.current;
    const modeName = { music: 'Music only', soundscapes: 'Ambiance only', fusion: 'Music and ambiance' }[saved.mode];
    const sounds = saved.layers.filter((l): l is NonNullable<typeof l> => !!l && !l.muted).map((l) => soundName(l.id));
    const scene = envOf(saved.scene);
    $('#cl-title').textContent = playing ? `Now playing: ${engine!.current!.title}` : selectionText();
    const last = !playing ? resumeTrack() : null;
    $('#cl-sub').textContent = [
      playing ? selectionText() : last ? `Picks up with "${last.title}"${(saved.lastPos ?? 0) > 3 ? ` at ${fmt(saved.lastPos!)}` : ''}` : '',
      modeName,
      saved.mode !== 'music' && sounds.length ? sounds.join(', ') : '',
      scene ? `Scene: ${scene.name}` : '',
    ]
      .filter(Boolean)
      .join(' · ');
    const b = $<HTMLButtonElement>('#cl-resume');
    b.textContent = playing ? 'Pause' : engine?.current ? 'Resume' : saved.lastTrack ? 'Resume' : 'Start listening';
  }
  $('#cl-resume').addEventListener('click', () => void togglePlay());

  const stationCard = (id: string) => {
    const s = catalog.stations.find((x) => x.id === id)!;
    const n = countFor('stations', id);
    const on = saved.filters.stations === id;
    const fav = favs.has('stations', id);
    const h = hueOf(id);
    return `<div class="card station${on ? ' active' : ''}" style="--h:${h}">
      <button class="card-main" data-station="${esc(id)}" aria-pressed="${on}">
        <span class="card-name">${esc(s.name)}</span>
        <span class="card-sub">${esc(s.identity)}</span>
        <span class="card-meta">${n} track${n === 1 ? '' : 's'}${on ? ' · playing' : ''}</span>
      </button>
      <button class="fav" data-fav-station="${esc(id)}" aria-pressed="${fav}" aria-label="${fav ? 'Remove' : 'Add'} ${esc(s.name)} ${fav ? 'from' : 'to'} favorites" title="Favorite">${fav ? '♥' : '♡'}</button>
    </div>`;
  };
  function renderStations() {
    const live = catalog.stations.filter((s) => s.status === 'live');
    // Favorite stations first, then the rest in editorial order.
    const ordered = [...live.filter((s) => favs.has('stations', s.id)), ...live.filter((s) => !favs.has('stations', s.id))];
    $('#home-stations').innerHTML = ordered.map((s) => stationCard(s.id)).join('');
  }
  $('#home-stations').addEventListener('click', (ev) => {
    const t = ev.target as HTMLElement;
    const fav = t.closest<HTMLButtonElement>('[data-fav-station]');
    if (fav) {
      const id = fav.dataset.favStation!;
      const on = favs.toggle('stations', id);
      status(on ? `Saved ${stationName(id)} to favorites.` : `Removed ${stationName(id)} from favorites.`, 'info');
      return;
    }
    const b = t.closest<HTMLButtonElement>('[data-station]');
    if (b) askSwitch('stations', b.dataset.station!);
  });

  function renderFavs() {
    const el = $('#home-favs');
    const tracks = favs.data.tracks.map((id) => trackOf(id)).filter((t): t is Track => !!t && isPlayable(t));
    const gone = favs.data.tracks.length - tracks.length;
    const stations = favs.data.stations.filter((id) => catalog.stations.some((s) => s.id === id && s.status === 'live'));
    const blockedT = favs.data.blocked.map((id) => trackOf(id)).filter((t): t is Track => !!t);
    const blockedHtml = blockedT.length
      ? `<h2>Not for me</h2><p class="hint">These tracks are skipped everywhere.</p><ul class="fav-list">${blockedT
          .map((t) => `<li><span>${esc(t.title)}</span> <span class="hint">${esc(stationName(t.station))}</span> <button class="small" data-unblock="${esc(t.id)}">Bring back</button></li>`)
          .join('')}</ul>`
      : '';
    if (!tracks.length && !stations.length && !gone) {
      el.innerHTML = '<p class="hint">Tap ♡ in the player to save a track you like, or ♡ on a station card. They show up here.</p>' + blockedHtml;
      return;
    }
    el.innerHTML =
      (tracks.length ? `<p><button id="fav-play" class="primary">Play favorite tracks (${tracks.length})</button></p>` : '') +
      (stations.length ? `<p class="hint">Favorite stations are listed first under Stations.</p>` : '') +
      (tracks.length
        ? `<ul class="fav-list">${tracks
            .map(
              (t) => `<li><button class="link" data-play-track="${esc(t.id)}">${esc(t.title)}</button> <span class="hint">${esc(stationName(t.station))}</span>
              <button class="fav small" data-unfav-track="${esc(t.id)}" aria-label="Remove ${esc(t.title)} from favorites" title="Remove">♥</button></li>`,
            )
            .join('')}</ul>`
        : '') +
      (gone ? `<p class="hint">${gone} saved track${gone === 1 ? ' is' : 's are'} no longer available.</p>` : '') +
      blockedHtml;
  }
  $('#home-favs').addEventListener('click', async (ev) => {
    const t = ev.target as HTMLElement;
    if (t.closest('#fav-play')) return askSwitch('favorites', 'tracks');
    const ub = t.closest<HTMLButtonElement>('[data-unblock]');
    if (ub) {
      favs.toggle('blocked', ub.dataset.unblock!);
      status('Back on the radio.', 'info');
      return;
    }
    const un = t.closest<HTMLButtonElement>('[data-unfav-track]');
    if (un) {
      favs.toggle('tracks', un.dataset.unfavTrack!);
      return;
    }
    const p = t.closest<HTMLButtonElement>('[data-play-track]');
    if (p) {
      const tr = trackOf(p.dataset.playTrack!);
      if (tr) {
        if (saved.mode === 'soundscapes') {
          saved.mode = 'fusion';
          for (const r of document.querySelectorAll<HTMLInputElement>('input[name=mode]')) r.checked = r.value === 'fusion';
          engine?.setMode('fusion');
          save();
          document.dispatchEvent(new Event('ariosifi:mode'));
        }
        await startListening(tr); // plays now; radio then continues with your current choice
        status(`Playing "${tr.title}". Afterwards, music continues with ${selectionText().toLowerCase()}.`, 'info');
      }
    }
  });

  const renderFavButton = () => {
    const b = $<HTMLButtonElement>('#fav-track');
    const t = engine?.current;
    b.disabled = !t;
    $<HTMLButtonElement>('#nope-track').disabled = !t;
    const on = !!t && favs.has('tracks', t.id);
    b.textContent = on ? '♥' : '♡';
    b.setAttribute('aria-pressed', String(on));
    b.setAttribute('aria-label', t ? `${on ? 'Remove' : 'Add'} "${t.title}" ${on ? 'from' : 'to'} favorites` : 'Favorite (nothing playing)');
    stage?.update();
  };
  // Shuffle all: every station, steered by the Flow Map. Shuffle station: stay with the station that is playing.
  // Shuffle likes: only the tracks you saved with ♡, from every station.
  const shuffleState = () => (!activeFacet() ? 'all' : activeFacet() === 'stations' ? 'station' : activeFacet() === 'favorites' ? 'likes' : 'other');
  const shuffleLikes = () => {
    if (favs.data.tracks.some((id) => !!trackOf(id) && isPlayable(trackOf(id)!))) void switchNow('favorites', 'tracks');
    else status('No liked tracks yet. Tap ♡ on a track to like it.', 'info');
  };
  const shuffleAll = () => void switchNow('stations', '');
  const shuffleStation = () => {
    const id = engine?.current?.station ?? saved.filters.stations;
    if (id) void switchNow('stations', id);
    else status('Start some music first, then this keeps you on its station.', 'info');
  };
  $('#fav-track').addEventListener('click', () => {
    const t = engine?.current;
    if (!t) return;
    const on = favs.toggle('tracks', t.id);
    status(on ? `Saved "${t.title}" to favorites.` : `Removed "${t.title}" from favorites.`, 'info');
  });
  // "Not for me" asks first. On yes the track stops now and is never picked again; Favorites lists it with a way back.
  const nopeTrack = () => {
    const t = engine?.current;
    if (!t) return;
    askFirst(`Never play "${t.title}" again? You can bring it back under Favorites.`, () => {
      favs.block(t.id);
      status(`"${t.title}" will not play again. Bring it back under Favorites.`, 'info');
      engine?.setUpcoming?.(upcomingList(5));
      if (engine?.current?.id !== t.id) return;
      const n = pickNext();
      if (n && n.id !== t.id) void engine!.transitionTo(n);
    });
  };
  $('#nope-track').addEventListener('click', nopeTrack);
  favs.onChange(() => {
    setBlocked(favs.data.blocked);
    setOffStations(favs.data.offStations);
    renderMapPoints();
    engine?.setUpcoming?.(upcomingList(5));
    if (!isFlow(saved.tab)) renderDiscover();
    renderFavButton();
    renderFavs();
    renderStations();
    if (saved.filters.favorites) {
      renderEmpty();
      engine?.setUpcoming?.(upcomingList(5));
    }
  });

  // ---- Scenes, complete environments, full screen, visualizers ----
  const feed: AudioFeed = {
    read: (f, w) => engine?.readSpectrum?.(f, w) ?? false,
    playing: () => !!engine && !engine.paused,
    bpm: () => engine?.current?.bpm ?? null,
  };
  const stage = new Stage({
    root: $('#stage'),
    feed,
    prefs: saved.stage,
    onPrefsChange: (p) => {
      saved.stage = p;
      save();
      renderSceneBar();
    },
    onPlayPause: () => void togglePlay(),
    onPrev: () => void back(),
    onNext: next,
    isPlaying: () => !!engine && !engine.paused,
    nowPlaying: () => (engine?.current ? { title: engine.current.title, sub: stationName(engine.current.station) } : null),
    mode: () => saved.mode,
    onMode: (m) => {
      const r = document.querySelector<HTMLInputElement>(`input[name=mode][value="${m}"]`);
      if (!r || r.checked) return;
      r.checked = true;
      r.dispatchEvent(new Event('change', { bubbles: true }));
    },
    onFavorite: () => $('#fav-track').click(),
    onSeek: (t) => {
      engine?.seek?.(t);
      renderPosition();
    },
    onNope: () => nopeTrack(),
    isFavorite: () => $('#fav-track').getAttribute('aria-pressed') === 'true',
    onOpenChange: (open, slot) => {
      // Full screen shows the map (Scenes are off): move the page's map in, and back out on exit.
      // The logo bar comes too, so it is the same on every screen (Kyle 2026-12-11).
      const top = document.querySelector<HTMLElement>('header.top')!;
      if (open && !stageMap) {
        stageMap = document.createComment('map');
        mapEl.before(stageMap);
        slot.append(mapEl);
        stageTop = document.createComment('top');
        top.before(stageTop);
        slot.closest('#stage')?.querySelector('.st-brand')?.append(top);
        // The bottom is the page's own player and four tabs, so full screen looks like the normal
        // screen with the map behind it (Kyle 2026-12-12). It has to live inside the stage, because
        // browser full screen only shows the stage element.
        stageDock = document.createComment('dock');
        dockEl.before(stageDock);
        slot.closest('#stage')?.querySelector('.st-dock')?.append(dockEl);
        slot.closest('#stage')?.classList.add('has-dock');
        fsBtn.innerHTML = FS_EXIT;
        fsBtn.setAttribute('aria-label', 'Exit full screen');
        fsBtn.title = 'Exit full screen';
      } else if (!open && stageMap) {
        stageMap.replaceWith(mapEl);
        stageMap = null;
        stageTop?.replaceWith(top);
        stageTop = null;
        stageDock?.replaceWith(dockEl);
        stageDock = null;
        slot.closest('#stage')?.classList.remove('has-dock');
        fsBtn.innerHTML = FS_ENTER;
        fsBtn.setAttribute('aria-label', 'Full-screen environment');
        fsBtn.title = 'Full screen';
      }
      renderMapPoints();
    },
    onSheet: (name, body) => {
      // Full-screen sheets borrow the page's own sections, so there is one of each control and
      // opening or closing a sheet changes nothing by itself.
      while (lent.length) {
        const [el, mark, hid] = lent.pop()!;
        mark.replaceWith(el);
        el.hidden = hid;
      }
      if (mapLent) {
        mapLent = false;
        renderDiscover();
      }
      if (!name) return;
      const lend = (el: HTMLElement) => {
        const mark = document.createComment('lent');
        el.before(mark);
        lent.push([el, mark, el.hidden === true]);
        el.hidden = false;
        body.append(el);
      };
      if (name === 'radio') {
        renderDiscover();
        lend(chipsEl);
        lend($('#favs-block'));
      } else if (name === 'flow' && !SCENES_ENABLED) {
        lend($('#view-discover .mu-bar')); // the map itself is already the full-screen picture
      } else if (name === 'flow') {
        mapLent = true;
        lend(mapEl);
        renderMapPoints();
      } else if (name === 'mixer') lend($('#view-mixer'));
      else {
        lend($('#view-scenes'));
        paintThumbs();
      }
    },
  });
  const lent: [HTMLElement, Comment, boolean][] = [];
  const preview = new Visualizer($<HTMLCanvasElement>('#viz-preview'), feed);
  function syncPreview() {
    const show = saved.view === 'scenes' && saved.stage.visualizer !== 'none' && saved.stage.mode !== 'audio';
    $('#viz-preview').hidden = !show;
    preview.setStyle(saved.stage.visualizer);
    if (show && !stage.isOpen) preview.start();
    else preview.stop();
  }
  // Drawn scene pictures (cached data URLs). Real artwork, when an environment has it, wins.
  const stills = new Map<string, string>();
  const sceneImage = (e: Environment, w: number, h: number) => {
    if (e.artwork?.landscape) return `url("${e.artwork.landscape}")`;
    if (!hasRecipe(e.id)) return e.gradient;
    const k = `${e.id}@${w}`;
    if (!stills.has(k)) stills.set(k, renderStill(e.id, e.color, w, h).toDataURL('image/jpeg', 0.82));
    return `url("${stills.get(k)}")`;
  };
  /** Paint card thumbnails a few at a time so the page stays responsive. */
  const paintThumbs = () => {
    const pending = [...document.querySelectorAll<HTMLElement>('.card.scene[data-env]:not([data-painted])')];
    const step = () => {
      const t0 = performance.now();
      while (pending.length && performance.now() - t0 < 24) {
        const el = pending.shift()!;
        const e = envOf(el.dataset.env!);
        el.dataset.painted = '1';
        if (e) el.style.setProperty('--bg', sceneImage(e, 400, 250));
      }
      if (pending.length) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  };
  const applyScene = (id: string) => {
    if (!SCENES_ENABLED) id = ''; // Scenes are off: no scene picture behind the page or in full screen
    saved.scene = envOf(id) ? id : '';
    save();
    const env = envOf(saved.scene);
    document.body.style.setProperty('--scene', env ? sceneImage(env, 960, 600) : 'none');
    document.body.classList.toggle('has-scene', !!env);
    stage.setEnvironment(env);
    renderScenes();
    renderContinue();
  };
  const sceneSel = { mode: $<HTMLSelectElement>('#sc-mode'), viz: $<HTMLSelectElement>('#sc-viz'), clock: $<HTMLInputElement>('#sc-clock'), np: $<HTMLInputElement>('#sc-np') };
  sceneSel.mode.innerHTML = DISPLAY_MODES.map((m) => `<option value="${m.id}">${m.name}</option>`).join('');
  sceneSel.viz.innerHTML = VISUALIZERS.map((v) => `<option value="${v.id}">${v.name}</option>`).join('');
  function renderSceneBar() {
    sceneSel.mode.value = saved.stage.mode;
    sceneSel.viz.value = saved.stage.visualizer;
    sceneSel.clock.checked = saved.stage.clock;
    sceneSel.np.checked = saved.stage.nowPlaying;
    syncPreview();
  }
  const fromBar = () =>
    stage.setPrefs({ mode: sceneSel.mode.value as StagePrefs['mode'], visualizer: sceneSel.viz.value as VisualizerId, clock: sceneSel.clock.checked, nowPlaying: sceneSel.np.checked });
  for (const el of Object.values(sceneSel)) el.addEventListener('change', fromBar);
  const openStage = (opener: HTMLElement) => {
    preview.stop();
    stage.open(envOf(saved.scene), opener);
  };
  $('#open-stage').addEventListener('click', (e) => openStage(e.currentTarget as HTMLElement));
  $('#fullscreen').addEventListener('click', (e) => (stage.isOpen ? stage.close() : openStage(e.currentTarget as HTMLElement)));
  if (!FULLSCREEN_ENABLED) $('#fullscreen').hidden = true;
  // Re-sync the preview when the stage closes.
  new MutationObserver(() => syncPreview()).observe($('#stage'), { attributes: true, attributeFilter: ['hidden'] });

  // Scenes on one screen: dropdowns over a large preview of the chosen scene (no card grid to scroll).
  function renderScenes() {
    const env = envOf(saved.scene);
    const sel = $<HTMLSelectElement>('#sc-scene');
    sel.innerHTML =
      `<option value="">No scene</option>` +
      [...new Set(catalog.environments.map((e) => e.collection))]
        .map((c) => `<optgroup label="${esc(c[0].toUpperCase() + c.slice(1))}">${catalog.environments.filter((e) => e.collection === c).map((e) => `<option value="${esc(e.id)}">${esc(e.name)}</option>`).join('')}</optgroup>`)
        .join('');
    sel.value = saved.scene;
    $('#sc-env').innerHTML =
      `<option value="">Choose…</option>` +
      (catalog.presets.length ? `<optgroup label="Ready-made">${catalog.presets.map((p) => `<option value="preset:${esc(p.id)}">${esc(p.name)}</option>`).join('')}</optgroup>` : '') +
      `<optgroup label="Scene with its sounds">${catalog.environments.map((e) => `<option value="env:${esc(e.id)}">${esc(e.name)}</option>`).join('')}</optgroup>`;
    $('#sc-name').textContent = env ? env.name : 'No scene';
    $('#sc-desc').textContent = env ? env.description : 'Plain background';
    const box = $('#sc-stage');
    box.style.setProperty('--bg', env ? sceneImage(env, 960, 600) : 'none');
    box.style.setProperty('--c', env?.color ?? '#0b0f17');
  }
  $('#sc-scene').addEventListener('change', (ev) => {
    applyScene((ev.target as HTMLSelectElement).value);
    const env = envOf(saved.scene);
    status(env ? `Scene: ${env.name}. Your music and sounds didn't change.` : 'Scene cleared.', 'info');
  });
  $('#sc-env').addEventListener('change', (ev) => {
    const el = ev.target as HTMLSelectElement;
    const [kind, id] = el.value.split(':');
    el.value = '';
    if (kind === 'env' && envOf(id)) previewBundle({ kind: 'env', env: envOf(id)! });
    const p = kind === 'preset' && catalog.presets.find((x) => x.id === id);
    if (p) previewBundle({ kind: 'preset', preset: p });
  });

  // Load Complete Environment (VE-02): preview exactly what will change, then apply on Load.
  type Bundle = { kind: 'env'; env: Environment } | { kind: 'preset'; preset: Preset };
  const envDlg = $<HTMLDialogElement>('#env-dlg');
  let pendingBundle: Bundle | null = null;
  const bundleParts = (b: Bundle) => {
    const env = b.kind === 'env' ? b.env : b.preset.environment ? envOf(b.preset.environment) : null;
    const sounds = b.kind === 'env' ? (b.env.suggestedSounds ?? []).map((id) => ({ id, volume: 0.4 })) : (b.preset.sounds ?? []);
    const cap = saved.tier === 'plus' ? 4 : 1;
    const items = sounds.map((s, i) => {
      const a = catalog.ambient.find((x) => x.id === s.id);
      const why = !a ? 'not available yet, skipped' : i >= cap ? 'needs Plus, skipped' : '';
      return { ...s, ok: !why, name: a?.title ?? s.id, why };
    });
    const acoustics = b.kind === 'preset' ? b.preset.acoustics : undefined;
    const music = b.kind === 'preset' ? b.preset.music : undefined;
    return { env, items, acoustics, music, name: b.kind === 'env' ? b.env.name : b.preset.name, desc: b.kind === 'env' ? b.env.description : b.preset.description ?? '' };
  };
  const previewBundle = (b: Bundle) => {
    pendingBundle = b;
    const p = bundleParts(b);
    $('#env-h').textContent = `Load ${p.name}?`;
    $('#env-desc').textContent = p.desc;
    const li = (txt: string, cls = '') => `<li class="${cls}">${esc(txt)}</li>`;
    $('#env-list').innerHTML = [
      p.env ? li(`Scene: ${p.env.name}`) : b.kind === 'preset' && b.preset.environment ? li(`Scene: ${b.preset.environment} (not available yet, skipped)`, 'skip') : '',
      ...p.items.map((s) => li(`Sound: ${s.name} at ${Math.round(s.volume * 100)}%${s.why ? ` (${s.why})` : ''}`, s.ok ? '' : 'skip')),
      p.items.length ? li('Other background sounds you have on will be replaced.', 'hint') : '',
      li(
        p.acoustics && p.acoustics !== 'original'
          ? `Acoustics: ${p.acoustics.replace(/-/g, ' ')} isn't available yet, so music stays Original.`
          : 'Acoustics: Original',
        p.acoustics && p.acoustics !== 'original' ? 'skip' : '',
      ),
      p.music ? '' : li('Music: stays as it is.'),
    ].join('');
    const row = $('#env-music-row');
    row.hidden = !p.music;
    $<HTMLInputElement>('#env-music').checked = false;
    if (p.music)
      $('#env-music-label').textContent = `Also switch music to ${p.music.station ? stationName(p.music.station) : 'its selection'} (energy ${Math.round(p.music.energy * 100)}%, attention ${Math.round(p.music.attention * 100)}%). Leave unticked to keep your music.`;
    envDlg.showModal();
  };
  $('#env-apply').addEventListener('click', (ev) => {
    ev.preventDefault();
    envDlg.close('ok');
    const b = pendingBundle;
    pendingBundle = null;
    if (b) void applyBundle(b, $<HTMLInputElement>('#env-music').checked);
  });
  const applyBundle = async (b: Bundle, withMusic: boolean) => {
    const p = bundleParts(b);
    if (p.env) applyScene(p.env.id);
    const usable = p.items.filter((s) => s.ok);
    if (p.items.length) {
      for (let i = 0; i < MAX_LAYERS; i++) {
        const s = usable[i];
        saved.layers[i] = s ? { id: s.id, gain: s.volume, muted: false } : null;
      }
      save();
      renderLayers();
      if (engine && !engine.paused && wantsAmbient()) await applyLayers(true); // music keeps playing untouched
    }
    const skipped = p.items.length - usable.length;
    const msg = `Loaded ${p.name}.${skipped ? ` ${skipped} sound${skipped === 1 ? ' was' : 's were'} skipped.` : ''}`;
    if (withMusic && p.music) {
      saved.target = { energy: p.music.energy, attention: p.music.attention };
      map.setValue(saved.target);
      renderHomeFlow();
      saved.vol.music = p.music.volume;
      if (saved.busMuted?.music) {
        saved.busMuted.music = false;
        $('#mix-rows [data-bus=music]').classList.remove('muted');
        $('#mix-rows [data-bus=music] .mix-pill').setAttribute('aria-pressed', 'true');
        modeFromMixer();
      }
      $<HTMLInputElement>('#vol-music').value = String(p.music.volume);
      paintFills();
      engine?.setMusicVolume(p.music.volume);
      if (p.music.station) await switchNow('stations', p.music.station);
      else await startListening();
      status(`${msg} Music switched too.`, 'info');
    } else {
      renderContinue();
      status(engine && !engine.paused ? `${msg} Your music didn't change.` : `${msg} Press Play to hear it.`, skipped ? 'warn' : 'info');
    }
  };

  // ---- first render ----
  renderDiscover();
  renderLayers();
  renderStations();
  renderFavs();
  renderFavButton();
  renderSceneBar();
  if (!SCENES_ENABLED) {
    document.querySelector('.views [data-view="scenes"]')?.remove();
    document.querySelector('#go-scenes')?.remove();
    document.querySelector('#view-scenes')?.setAttribute('hidden', '');
  }
  applyScene(saved.scene);
  onboarding = new Onboarding(() => saved.view === 'music');
  showView(saved.view);
  renderContinue();
  renderMapPoints();
  renderHomeFlow();
  onboarding.maybeStart();

  // ---- the camera cut-out ----
  // Full screen and the phone apps draw under the front camera. Browsers normally report the room it takes
  // (the safe area). Where one reports none on a phone held upright, the top row still moves down a little.
  const safeTop = () => {
    const p = document.createElement('div');
    p.style.cssText = 'position:fixed;top:0;height:0;padding-top:env(safe-area-inset-top,0px);visibility:hidden';
    document.body.append(p);
    const env = parseFloat(getComputedStyle(p).paddingTop) || 0;
    p.remove();
    const native = !!(window as any).Capacitor?.isNativePlatform?.();
    const need = env < 1 && matchMedia('(pointer:coarse)').matches && matchMedia('(orientation:portrait)').matches && (native || !!document.fullscreenElement);
    if (need) document.documentElement.style.setProperty('--sat', '36px');
    else document.documentElement.style.removeProperty('--sat');
  };
  for (const ev of ['resize', 'orientationchange']) addEventListener(ev, () => setTimeout(safeTop, 60));
  document.addEventListener('fullscreenchange', () => setTimeout(safeTop, 60));
  safeTop();

  // ---- status panel (skipped while hidden: no visual work in the background) ----
  setInterval(() => {
    if (document.hidden || !engine || saved.view !== 'mixer') return;
    const s = engine.snapshot();
    $('#debug').textContent = JSON.stringify(
      {
        context: s.contextState,
        transitions: s.transitions,
        stalls: s.stalls,
        failedLoads: s.failedLoads,
        lowBandwidth: net.low,
        music: s.music.map((m) => (m.id ? `${m.id} @${m.time.toFixed(1)}s gain ${m.gain.toFixed(2)}` : '—')),
        layers: s.layers.map((l) =>
          l ? `${l.id} playhead ${l.playhead.toFixed(2)}s starts ${l.startCount}${l.muted ? ' muted' : ''}${l.suspendedByTier ? ' (Plus)' : ''}` : '—',
        ),
      },
      null,
      1,
    );
  }, 500);

  (window as any).__ariosifi = { listens, engine, catalog, saved, map, homeSky, steer, startListening, pickNext, history, favs, stage, retry, net, energyBand };
  const rt = saved.lastTrack ? resumeTrack() : null;
  $('#now').textContent = rt ? `Resume ${rt.title}` : 'Press Play to start';
  setPlayIcon(false);
  renderPosition();
}

void main();
