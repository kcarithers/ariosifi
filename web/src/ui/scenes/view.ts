// Draws a scene on a canvas: the static picture is painted once per size into an offscreen canvas,
// then only the small animated effects are redrawn (about 30 fps). Animation stops when the page is
// hidden or the view is stopped, and with reduced motion the scene stays still.
import { Painter, seedOf, type Effect } from './painter';
import { fallbackRecipe, RECIPES, type Recipe } from './recipes';

export function recipeFor(id: string, color = '#0b0f17'): Recipe {
  return RECIPES[id] ?? fallbackRecipe(color);
}

export const hasRecipe = (id: string) => id in RECIPES;

function paint(id: string, color: string, w: number, h: number) {
  const base = document.createElement('canvas');
  base.width = w;
  base.height = h;
  const ctx = base.getContext('2d')!;
  const p = new Painter(ctx, w, h, seedOf(id));
  recipeFor(id, color)(p);
  return { base, layers: p.layers, effects: p.effects };
}

/** Compose static layers with the effects that sit on each. */
function compose(c: CanvasRenderingContext2D, layers: HTMLCanvasElement[], effects: Effect[], t: number, skipFirst = false) {
  layers.forEach((l, i) => {
    if (i > 0 || !skipFirst) c.drawImage(l, 0, 0);
    drawEffects(c, effects.filter((e) => (e.layer ?? 0) === i), t);
  });
}

function drawEffects(c: CanvasRenderingContext2D, effects: Effect[], t: number) {
  for (const e of effects) {
    if (e.clip) {
      c.save();
      c.clip(e.clip);
      e.draw(c, t);
      c.restore();
    } else e.draw(c, t);
  }
}

/** A finished still (picture plus one frame of its effects), e.g. for cards and backgrounds. */
export function renderStill(id: string, color: string, w: number, h: number, t = 3): HTMLCanvasElement {
  const { base, layers, effects } = paint(id, color, w, h);
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  compose(out.getContext('2d')!, layers, effects, t);
  void base;
  return out;
}

export class SceneView {
  private ctx: CanvasRenderingContext2D;
  private base: HTMLCanvasElement | null = null;
  private layers: HTMLCanvasElement[] = [];
  private effects: Effect[] = [];
  private id = '';
  private color = '#0b0f17';
  private raf = 0;
  private running = false;
  private last = 0;
  private ro: ResizeObserver | null = null;
  private reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
    if (typeof ResizeObserver !== 'undefined') {
      this.ro = new ResizeObserver(() => this.layout());
      this.ro.observe(canvas);
    }
  }

  setScene(id: string, color = '#0b0f17') {
    if (id === this.id && this.base) return;
    this.id = id;
    this.color = color;
    this.base = null;
    this.layout();
  }

  private layout() {
    if (!this.id) return;
    const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(this.canvas.clientWidth * dpr));
    const h = Math.max(1, Math.round(this.canvas.clientHeight * dpr));
    if (w < 2 || h < 2) return;
    if (this.base && this.canvas.width === w && this.canvas.height === h) return;
    this.canvas.width = w;
    this.canvas.height = h;
    const { base, layers, effects } = paint(this.id, this.color, w, h);
    this.base = base;
    this.layers = layers;
    this.effects = effects;
    this.frame(performance.now() / 1000);
  }

  private frame(t: number) {
    if (!this.base) return;
    compose(this.ctx, this.layers, this.effects, this.reduced ? 3 : t);
  }

  start() {
    this.layout();
    if (this.running || this.reduced) return;
    this.running = true;
    const loop = (ms: number) => {
      if (!this.running) return;
      this.raf = requestAnimationFrame(loop);
      if (document.hidden || ms - this.last < 33) return;
      this.last = ms;
      this.frame(ms / 1000);
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }
}
