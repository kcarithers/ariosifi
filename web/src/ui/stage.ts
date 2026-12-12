// Full-screen view (VE-01). Full screen is the main way to use the app on a phone: along the top, leave
// and what plays (Music and Ambiance toggles); the map (or scene) fills the screen; along the bottom,
// the song, back / play / next, and the Map and Mixer sheets, which borrow the page's own controls.
// The buttons fade after a few idle seconds and come back on any touch. Esc or Exit always leaves.

import type { Environment } from '../catalog';
import { SCENES_ENABLED } from '../features';
import { hasRecipe, SceneView } from './scenes/view';
import { Visualizer, VISUALIZERS, isVisualizerId, type AudioFeed, type VisualizerId } from './visualizers';

export const DISPLAY_MODES = [
  { id: 'scene', name: 'Scene' },
  { id: 'visualizer', name: 'Visualizer' },
  { id: 'audio', name: 'Audio Only' },
] as const;
export type DisplayMode = (typeof DISPLAY_MODES)[number]['id'];

export interface StagePrefs {
  mode: DisplayMode;
  visualizer: VisualizerId;
  clock: boolean;
  nowPlaying: boolean;
}

export const DEFAULT_STAGE_PREFS: StagePrefs = { mode: 'scene', visualizer: 'aurora', clock: true, nowPlaying: true };

export function normalizeStagePrefs(p: Partial<StagePrefs> | undefined): StagePrefs {
  const d = DEFAULT_STAGE_PREFS;
  return {
    mode: DISPLAY_MODES.some((m) => m.id === p?.mode) ? p!.mode! : d.mode,
    visualizer: isVisualizerId(p?.visualizer) ? p!.visualizer! : d.visualizer,
    clock: typeof p?.clock === 'boolean' ? p.clock : d.clock,
    nowPlaying: typeof p?.nowPlaying === 'boolean' ? p.nowPlaying : d.nowPlaying,
  };
}

export interface StageOptions {
  root: HTMLElement;
  feed: AudioFeed;
  prefs: StagePrefs;
  onPrefsChange: (p: StagePrefs) => void;
  onPlayPause: () => void;
  onPrev: () => void;
  onNext: () => void;
  isPlaying: () => boolean;
  nowPlaying: () => { title: string; sub: string } | null;
  /** What plays: 'music' | 'soundscapes' | 'fusion' (shown as two toggles, Music and Ambiance; both on = 'fusion'). */
  mode: () => string;
  onMode: (m: string) => void;
  /** Lend the page's controls for a sheet into `body`; called with null when the sheet closes. */
  onSheet: (name: SheetName | null, body: HTMLElement) => void;
  onFavorite: () => void;
  isFavorite: () => boolean;
  onSeek: (time: number) => void;
  /** "Not for me": ask, then skip the track and never play it again. */
  onNope: () => void;
  /** Without scenes, full screen shows the map: the page lends it into `slot` while open. */
  onOpenChange?: (open: boolean, slot: HTMLElement) => void;
}

export type SheetName = 'radio' | 'flow' | 'mixer' | 'scene';
const ALL_SHEETS: { id: SheetName; name: string; icon: string }[] = [
  { id: 'radio', name: 'Radio', icon: '<rect x="3" y="8" width="18" height="12" rx="3"/><path d="m7 8 9-5"/><circle cx="8.5" cy="14" r="2.5"/><path d="M14 12h4M14 16h4"/>' },
  { id: 'flow', name: 'Flowfield', icon: '<path d="M2 12h3l3-6 4 12 4-12 3 6h3"/>' },
  { id: 'mixer', name: 'Mixer', icon: '<path d="M5 3v18M12 3v18M19 3v18"/><path d="M2 8h6M9 16h6M16 9h6"/>' },
  { id: 'scene', name: 'Scene', icon: '<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="8" cy="9" r="1.4"/><path d="m3 17 5-5 4 4 4-6 5 5"/>' },
];
// Without scenes the map is the picture: the Map sheet holds its dropdowns, and there is no Scene sheet.
// Kyle 2026-12-11: full screen matches the Music screen. The map's own dropdowns live in the Map sheet;
// Radio, the shuffle row and the Display (eye) menu are gone.
const SHEETS = SCENES_ENABLED ? ALL_SHEETS : ALL_SHEETS.filter((x) => x.id === 'flow' || x.id === 'mixer').map((x) => (x.id === 'flow' ? { ...x, name: 'Map' } : x));
/** Music and Ambiance are two on/off toggles (no Fusion): both on plays both. */
const TOGGLES = [
  ['music', 'Music'],
  ['ambient', 'Ambiance'],
] as const;
export function modeAfterToggle(mode: string, which: 'music' | 'ambient'): string | null {
  let mu = mode !== 'soundscapes';
  let am = mode !== 'music';
  if (which === 'music') mu = !mu;
  else am = !am;
  if (!mu && !am) return null; // one of them always stays on
  return mu && am ? 'fusion' : mu ? 'music' : 'soundscapes';
}
const fmt = (sec: number) => {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
const line = (d: string) => `<svg class="ln" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;

export const IDLE_MS = 4000;

const ICON = {
  prev: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 5h2v14H6zM20 5v14L9 12z"/></svg>',
  next: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16 5h2v14h-2zM4 5v14l11-7z"/></svg>',
  play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4v16l13-8z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4h4v16H6zM14 4h4v16h-4z"/></svg>',
};

/** Background for a scene: artwork crops when present, otherwise its gradient, over its fallback colour. */
export function sceneBackground(env: Environment | null): { color: string; landscape: string; portrait: string } {
  if (!env) return { color: '#05070c', landscape: 'none', portrait: 'none' };
  const land = env.artwork?.landscape ? `url("${env.artwork.landscape}")` : env.gradient;
  const port = env.artwork?.portrait ? `url("${env.artwork.portrait}")` : land;
  return { color: env.color, landscape: land, portrait: port };
}

export class Stage {
  private viz: Visualizer;
  private env: Environment | null = null;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private clockTimer: ReturnType<typeof setInterval> | null = null;
  private opener: HTMLElement | null = null;
  private el: Record<string, HTMLElement> = {};
  prefs: StagePrefs;
  isOpen = false;

  constructor(private o: StageOptions) {
    this.prefs = normalizeStagePrefs(o.prefs);
    const r = o.root;
    r.setAttribute('role', 'dialog');
    r.setAttribute('aria-modal', 'true');
    r.setAttribute('aria-label', 'Full-screen environment');
    r.hidden = true;
    r.innerHTML = `
      <div class="st-bg" aria-hidden="true"><canvas class="st-scene"></canvas></div>
      <div class="st-map"${SCENES_ENABLED ? ' hidden' : ''}></div>
      <canvas class="st-viz" aria-hidden="true"></canvas>
      <p class="st-hint" aria-hidden="true">Audio only. Tap, move or press a key for controls.</p>
      <div class="st-ui">
        <div class="st-brand"></div>
        <div class="st-top">
          <button class="icon st-exit" aria-label="Exit full screen" title="Exit full screen">${line('<path d="m6 6 12 12M18 6 6 18"/>')}</button>
          <div class="st-modes" role="group" aria-label="What plays">${TOGGLES.map(([v, n]) => `<button data-tog="${v}" aria-pressed="false">${n}</button>`).join('')}</div>
        </div>
        <p class="st-clock" aria-hidden="true"></p>
        <div class="st-np">
          <div class="st-song">
            <button class="icon st-fav" aria-label="Favorite this track" aria-pressed="false" title="Favorite">${line('<path d="M12 20s-7-4.400-7-9.800A3.900 3.900 0 0 1 12 7.600a3.900 3.900 0 0 1 7 2.600C19 15.600 12 20 12 20z"/>')}</button>
            <div class="st-song-t"><p class="st-title"></p><p class="st-sub"></p></div>
            <button class="icon st-nope" aria-label="Not for me: never play this track again (asks first)" title="Not for me">${line('<circle cx="12" cy="12" r="8.5"/><path d="m6 18 12-12"/>')}</button>
          </div>
          <div class="st-pos"><span class="st-time">0:00</span><input class="st-seek" type="range" min="0" max="0" step="0.1" value="0" aria-label="Position in track" disabled><span class="st-dur">0:00</span></div>
        </div>
        <div class="st-controls">
          <button class="icon st-prev" aria-label="Back" title="Back">${ICON.prev}</button>
          <button class="icon primary st-play" aria-label="Play" title="Play">${ICON.play}</button>
          <button class="icon st-next" aria-label="Next" title="Next">${ICON.next}</button>
        </div>
      </div>
      <section class="st-sheet" hidden>
        <header class="st-sheet-head"><h2 class="st-sheet-title"></h2><button class="st-tall">Taller</button><button class="icon st-sheet-x" aria-label="Close">${line('<path d="m6 6 12 12M18 6 6 18"/>')}</button></header>
        <div class="st-sheet-body">
          <div class="st-own st-radio-own" hidden>
            <div class="st-now"><div class="st-now-t"><b class="st-now-title"></b><span class="st-now-sub hint"></span></div>
              <button class="icon st-now-prev" aria-label="Back">${ICON.prev}</button><button class="icon primary st-now-play" aria-label="Play">${ICON.play}</button><button class="icon st-now-next" aria-label="Next">${ICON.next}</button></div>
            <input class="st-search" type="search" placeholder="Search this list" aria-label="Search this list">
          </div>
          <div class="st-lent"></div>
        </div>
      </section>
      <nav class="st-bar" style="--n:${SHEETS.length}" aria-label="Controls">${SHEETS.map((x) => `<button data-sheet="${x.id}" aria-pressed="false">${line(x.icon)}<span>${x.name}</span></button>`).join('')}</nav>
      <div class="st-dock"></div>
`;
    const q = (s: string) => r.querySelector(s) as HTMLElement;
    for (const k of ['bg', 'scene', 'viz', 'ui', 'exit', 'clock', 'np', 'title', 'sub', 'play', 'prev', 'next', 'fav', 'nope', 'seek', 'time', 'dur', 'hint', 'modes', 'bar', 'sheet', 'sheet-title', 'sheet-x', 'tall', 'lent', 'radio-own', 'search', 'now-title', 'now-sub', 'now-play', 'now-prev', 'now-next'])
      this.el[k] = q(`.st-${k}`);
    this.viz = new Visualizer(this.el.viz as HTMLCanvasElement, o.feed);
    this.scene = new SceneView(this.el.scene as HTMLCanvasElement);

    this.el.exit.addEventListener('click', () => this.close());
    for (const k of ['play', 'now-play']) this.el[k].addEventListener('click', () => o.onPlayPause());
    for (const k of ['prev', 'now-prev']) this.el[k].addEventListener('click', () => o.onPrev());
    for (const k of ['next', 'now-next']) this.el[k].addEventListener('click', () => o.onNext());
    this.el.fav.addEventListener('click', () => {
      o.onFavorite();
      this.update();
    });
    this.el.nope.addEventListener('click', () => o.onNope());
    const seek = this.el.seek as HTMLInputElement;
    seek.addEventListener('input', () => {
      this.seeking = true;
      this.el.time.textContent = fmt(+seek.value);
      seek.style.setProperty('--fill', `${(100 * +seek.value) / (+seek.max || 1)}%`);
    });
    seek.addEventListener('change', () => {
      this.seeking = false;
      o.onSeek(+seek.value);
    });
    this.el.modes.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-tog]');
      if (!b) return;
      const m = modeAfterToggle(o.mode(), b.dataset.tog as 'music' | 'ambient');
      if (m) o.onMode(m);
      this.update();
    });
    this.el.bar.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-sheet]');
      if (b) this.setSheet(this.sheet === b.dataset.sheet ? null : (b.dataset.sheet as SheetName));
    });
    this.el['sheet-x'].addEventListener('click', () => this.setSheet(null));
    this.el.tall.addEventListener('click', () => {
      const on = r.classList.toggle('sheet-tall');
      this.el.tall.textContent = on ? 'Smaller' : 'Taller';
    });
    // A touch on the picture closes the sheet, like in Chirpifi.
    for (const k of ['bg', 'viz', 'ui']) this.el[k].addEventListener('pointerdown', (e) => {
      if (this.sheet && e.target === e.currentTarget) this.setSheet(null);
    });
    // Search narrows whatever list the Radio sheet is showing (stations, genres, moods...).
    const search = this.el.search as HTMLInputElement;
    const applySearch = () => {
      const qy = search.value.trim().toLowerCase();
      for (const c of this.el.lent.querySelectorAll<HTMLElement>('.chip, .card.station, .fav-list li')) c.classList.toggle('st-nomatch', !!qy && !(c.textContent ?? '').toLowerCase().includes(qy));
    };
    search.addEventListener('input', applySearch);
    new MutationObserver(() => {
      if (this.sheet === 'radio' && search.value) applySearch();
    }).observe(this.el.lent, { childList: true, subtree: true });

    const wake = () => this.wake();
    for (const ev of ['pointermove', 'pointerdown', 'keydown', 'focusin', 'wheel']) r.addEventListener(ev, wake, { passive: true });
    r.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      if (this.sheet) this.setSheet(null);
      else this.close();
    });
    document.addEventListener('fullscreenchange', () => {
      // Leaving browser full screen (Esc, F11, swipe) also leaves the environment view.
      if (this.isOpen && !document.fullscreenElement && this.wentFullscreen) this.close();
    });
    document.addEventListener('visibilitychange', () => this.syncDrawing());
    this.renderPrefs();
  }

  private wentFullscreen = false;
  private scene: SceneView;
  sheet: SheetName | null = null;
  private seeking = false;

  /** The position bar: called by the page a few times a second while full screen is open. */
  setPosition(time: number, duration: number, canSeek: boolean) {
    const seek = this.el.seek as HTMLInputElement;
    seek.max = String(duration || 0);
    seek.disabled = !canSeek;
    if (!this.seeking) {
      seek.value = String(time);
      this.el.time.textContent = fmt(time);
      seek.style.setProperty('--fill', duration ? `${(100 * time) / duration}%` : '0%');
    }
    this.el.dur.textContent = fmt(duration);
  }

  /** Open one sheet (or none). The page lends its own controls, so there is one of each and nothing resets. */
  setSheet(name: SheetName | null) {
    if (name === this.sheet) return;
    this.sheet = name;
    (this.el.search as HTMLInputElement).value = '';
    this.o.onSheet(null, this.el.lent);
    this.el.sheet.hidden = !name;
    this.el['radio-own'].hidden = name !== 'radio';
    this.o.root.classList.toggle('sheet-open', !!name);
    if (name) {
      const meta = SHEETS.find((x) => x.id === name)!;
      this.el['sheet-title'].textContent = meta.name;
      this.el.sheet.setAttribute('aria-label', meta.name);
      this.o.onSheet(name, this.el.lent);
      (this.el.sheet.querySelector('.st-sheet-body') as HTMLElement).scrollTop = 0;
    }
    for (const b of this.el.bar.querySelectorAll<HTMLElement>('[data-sheet]')) b.setAttribute('aria-pressed', String(b.dataset.sheet === name));
    this.update();
    this.wake();
  }

  open(env: Environment | null, opener?: HTMLElement | null) {
    this.opener = opener ?? (document.activeElement as HTMLElement | null);
    this.isOpen = true;
    this.o.root.hidden = false;
    document.body.classList.add('stage-open');
    this.setEnvironment(env);
    this.update();
    this.wentFullscreen = false;
    const req = this.o.root.requestFullscreen ?? (this.o.root as any).webkitRequestFullscreen;
    if (req) {
      try {
        const p = req.call(this.o.root);
        if (p && typeof p.then === 'function')
          p.then(() => (this.wentFullscreen = true)).catch(() => undefined); // overlay still fills the window
        else this.wentFullscreen = true;
      } catch {
        /* not allowed here: the fixed overlay is the fallback */
      }
    }
    if (!SCENES_ENABLED) this.o.onOpenChange?.(true, this.o.root.querySelector('.st-map')!);
    this.clockTimer = setInterval(() => this.tickClock(), 15000);
    this.tickClock();
    this.syncDrawing();
    this.wake();
    // Focus inside the stage so Esc reaches it (the × is hidden when the page player is lent).
    (this.el.exit.offsetParent ? this.el.exit : this.el.modes.querySelector<HTMLElement>('[data-tog]'))?.focus({ preventScroll: true });
  }

  close() {
    if (!this.isOpen) return;
    this.setSheet(null); // the page gets its controls back
    this.isOpen = false;
    if (!SCENES_ENABLED) this.o.onOpenChange?.(false, this.o.root.querySelector('.st-map')!);
    this.o.root.hidden = true;
    document.body.classList.remove('stage-open');
    this.viz.stop();
    this.scene.stop();
    if (this.idleTimer) clearTimeout(this.idleTimer);
    if (this.clockTimer) clearInterval(this.clockTimer);
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    this.opener?.focus?.({ preventScroll: true });
  }

  setEnvironment(env: Environment | null) {
    this.env = env;
    const bg = sceneBackground(env);
    const s = this.o.root.style;
    s.setProperty('--st-color', bg.color);
    s.setProperty('--st-land', bg.landscape);
    s.setProperty('--st-port', bg.portrait);
    this.o.root.setAttribute('aria-label', env ? `Full-screen environment: ${env.name}` : 'Full-screen environment');
    // Drawn scene unless the environment ships real artwork.
    if (env && !env.artwork?.landscape && hasRecipe(env.id)) this.scene.setScene(env.id, env.color);
    this.syncDrawing();
  }

  setPrefs(p: StagePrefs) {
    this.prefs = normalizeStagePrefs(p);
    this.renderPrefs();
    this.o.onPrefsChange(this.prefs);
  }

  private renderPrefs() {
    const p = this.prefs;
    const r = this.o.root;
    r.dataset.mode = p.mode;
    this.el.clock.hidden = !p.clock || p.mode === 'audio';
    this.el.np.hidden = !p.nowPlaying;
    this.viz.setStyle(p.mode === 'visualizer' && p.visualizer === 'none' ? 'bars' : p.visualizer);
    this.tickClock();
    this.syncDrawing();
  }

  /** Draw only when something can see it. */
  private syncDrawing() {
    const p = this.prefs;
    this.o.root.dataset.scenes = String(SCENES_ENABLED);
    if (!SCENES_ENABLED) {
      // The map is the picture (it draws itself); scenes and the visualizer stay off.
      this.viz.stop();
      this.scene.stop();
      this.el.viz.hidden = true;
      this.el.scene.hidden = true;
      return;
    }
    const show = this.isOpen && !document.hidden && (p.mode === 'scene' || p.mode === 'visualizer') && this.viz.style !== 'none';
    this.el.viz.hidden = !show;
    if (show) this.viz.start();
    else this.viz.stop();
    const drawScene = this.isOpen && !document.hidden && p.mode === 'scene' && !!this.env && !this.env.artwork?.landscape && hasRecipe(this.env.id);
    this.el.scene.hidden = !drawScene;
    if (drawScene) this.scene.start();
    else this.scene.stop();
  }

  /** Refresh now-playing and the play button (call on track change and play/pause). */
  update() {
    const np = this.o.nowPlaying();
    this.el.title.textContent = np?.title ?? 'Nothing playing';
    this.el.sub.textContent = np?.sub ?? (this.env ? this.env.name : '');
    const playing = this.o.isPlaying();
    const b = this.el.play;
    b.innerHTML = playing ? ICON.pause : ICON.play;
    b.setAttribute('aria-label', playing ? 'Pause' : 'Play');
    b.title = playing ? 'Pause' : 'Play';
    for (const k of ['now-play']) {
      this.el[k].innerHTML = playing ? ICON.pause : ICON.play;
      this.el[k].setAttribute('aria-label', playing ? 'Pause' : 'Play');
    }
    this.el['now-title'].textContent = np?.title ?? 'Nothing playing';
    this.el['now-sub'].textContent = np?.sub ?? '';
    const fav = this.o.isFavorite();
    this.el.fav.setAttribute('aria-pressed', String(fav));
    (this.el.fav as HTMLButtonElement).disabled = !np;
    (this.el.nope as HTMLButtonElement).disabled = !np;
    const m = this.o.mode();
    for (const x of this.el.modes.querySelectorAll<HTMLElement>('[data-tog]'))
      x.setAttribute('aria-pressed', String(x.dataset.tog === 'music' ? m !== 'soundscapes' : m !== 'music'));
  }

  private tickClock() {
    if (!this.isOpen || this.el.clock.hidden) return;
    // Kyle 2026-12-11: no AM/PM.
    const d = new Date();
    this.el.clock.textContent = `${d.getHours() % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  private wake() {
    if (!this.isOpen) return;
    this.o.root.classList.remove('idle');
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => {
      // Keep controls up while a control inside the toolbar has keyboard focus and is being used.
      const a = document.activeElement;
      if (a && a.tagName === 'SELECT' && this.o.root.contains(a)) return this.wake();
      if (this.sheet) return this.wake(); // a sheet or menu in use keeps the buttons up
      this.o.root.classList.add('idle');
    }, IDLE_MS);
  }
}
