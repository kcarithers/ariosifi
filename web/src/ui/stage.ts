// Full-screen environment (VE-01): Scene, Visualizer, Minimal Player and Audio Only displays.
// Visual state only: nothing here changes music, sounds or the Map. Controls hide after a few idle
// seconds and come back on pointer, touch, keyboard or focus. Esc or the Exit button always leaves.

import type { Environment } from '../catalog';
import { hasRecipe, SceneView } from './scenes/view';
import { Visualizer, VISUALIZERS, isVisualizerId, type AudioFeed, type VisualizerId } from './visualizers';

export const DISPLAY_MODES = [
  { id: 'scene', name: 'Scene' },
  { id: 'visualizer', name: 'Visualizer' },
  { id: 'minimal', name: 'Minimal Player' },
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
}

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
      <canvas class="st-viz" aria-hidden="true"></canvas>
      <p class="st-hint" aria-hidden="true">Audio only. Tap, move or press a key for controls.</p>
      <div class="st-ui">
        <div class="st-top">
          <label>Display <select class="st-mode">${DISPLAY_MODES.map((m) => `<option value="${m.id}">${m.name}</option>`).join('')}</select></label>
          <label>Visualizer <select class="st-vizsel">${VISUALIZERS.map((v) => `<option value="${v.id}">${v.name}</option>`).join('')}</select></label>
          <label class="st-check"><input type="checkbox" class="st-clockchk"> Clock</label>
          <label class="st-check"><input type="checkbox" class="st-npchk"> Now playing</label>
          <button class="st-exit">Exit full screen</button>
        </div>
        <p class="st-clock" aria-hidden="true"></p>
        <div class="st-np"><p class="st-title"></p><p class="st-sub"></p></div>
        <div class="st-controls">
          <button class="icon st-prev" aria-label="Back" title="Back">${ICON.prev}</button>
          <button class="icon primary st-play" aria-label="Play" title="Play">${ICON.play}</button>
          <button class="icon st-next" aria-label="Next" title="Next">${ICON.next}</button>
        </div>
      </div>`;
    const q = (s: string) => r.querySelector(s) as HTMLElement;
    for (const k of ['bg', 'scene', 'viz', 'ui', 'mode', 'vizsel', 'clockchk', 'npchk', 'exit', 'clock', 'np', 'title', 'sub', 'play', 'prev', 'next', 'hint'])
      this.el[k] = q(`.st-${k}`);
    this.viz = new Visualizer(this.el.viz as HTMLCanvasElement, o.feed);
    this.scene = new SceneView(this.el.scene as HTMLCanvasElement);

    const mode = this.el.mode as HTMLSelectElement;
    const vizsel = this.el.vizsel as HTMLSelectElement;
    const clockchk = this.el.clockchk as HTMLInputElement;
    const npchk = this.el.npchk as HTMLInputElement;
    mode.addEventListener('change', () => this.setPrefs({ ...this.prefs, mode: mode.value as DisplayMode }));
    vizsel.addEventListener('change', () => this.setPrefs({ ...this.prefs, visualizer: vizsel.value as VisualizerId }));
    clockchk.addEventListener('change', () => this.setPrefs({ ...this.prefs, clock: clockchk.checked }));
    npchk.addEventListener('change', () => this.setPrefs({ ...this.prefs, nowPlaying: npchk.checked }));
    this.el.exit.addEventListener('click', () => this.close());
    this.el.play.addEventListener('click', () => o.onPlayPause());
    this.el.prev.addEventListener('click', () => o.onPrev());
    this.el.next.addEventListener('click', () => o.onNext());

    const wake = () => this.wake();
    for (const ev of ['pointermove', 'pointerdown', 'keydown', 'focusin', 'wheel']) r.addEventListener(ev, wake, { passive: true });
    r.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        this.close();
      }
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
    this.clockTimer = setInterval(() => this.tickClock(), 15000);
    this.tickClock();
    this.syncDrawing();
    this.wake();
    (this.el.exit as HTMLButtonElement).focus({ preventScroll: true });
  }

  close() {
    if (!this.isOpen) return;
    this.isOpen = false;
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
    (this.el.mode as HTMLSelectElement).value = p.mode;
    (this.el.vizsel as HTMLSelectElement).value = p.visualizer;
    (this.el.clockchk as HTMLInputElement).checked = p.clock;
    (this.el.npchk as HTMLInputElement).checked = p.nowPlaying;
    const r = this.o.root;
    r.dataset.mode = p.mode;
    this.el.clock.hidden = !p.clock || p.mode === 'audio';
    this.el.np.hidden = !p.nowPlaying && p.mode !== 'minimal';
    // The visualizer picker only matters where a visualizer can show.
    (this.el.vizsel.parentElement as HTMLElement).hidden = p.mode === 'minimal' || p.mode === 'audio';
    this.viz.setStyle(p.mode === 'visualizer' && p.visualizer === 'none' ? 'bars' : p.visualizer);
    this.tickClock();
    this.syncDrawing();
  }

  /** Draw only when something can see it. */
  private syncDrawing() {
    const p = this.prefs;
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
  }

  private tickClock() {
    if (!this.isOpen || this.el.clock.hidden) return;
    this.el.clock.textContent = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }

  private wake() {
    if (!this.isOpen) return;
    this.o.root.classList.remove('idle');
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => {
      // Keep controls up while a control inside the toolbar has keyboard focus and is being used.
      const a = document.activeElement;
      if (a && a.tagName === 'SELECT' && this.o.root.contains(a)) return this.wake();
      this.o.root.classList.add('idle');
    }, IDLE_MS);
  }
}
