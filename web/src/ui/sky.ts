// Starmap sky: every playable track is a star. Low-energy stars burn cool blue, high-energy ones warm gold.
// A canvas draws faint background dust plus one glowing star per track, gently twinkling while visible
// (still under reduced motion). Stars inside a drawn shape shine brighter; the rest dim.

import { inRegion, type MapPoint } from '../flow/map';

interface Star {
  x: number;
  y: number;
  r: number; // core radius in CSS px
  a: number; // base brightness 0..1
  c: number; // color bucket
  ph: number; // twinkle phase
  sp: number; // twinkle speed
  inside: boolean;
  hi: boolean;
}

/** Cool to warm, by energy. A few stars get a rose or violet tint so the sky doesn't look graded. */
const COLORS = ['#a9c8ff', '#c6dcff', '#eef3ff', '#fff1d6', '#ffd99b', '#ffc27a', '#f4b6d2', '#c9b6ff'];
const hash = (n: number) => {
  const s = Math.sin(n * 12.9898) * 43758.5453;
  return s - Math.floor(s);
};

const sprites = new Map<string, HTMLCanvasElement>();
function sprite(color: string): HTMLCanvasElement {
  let c = sprites.get(color);
  if (c) return c;
  c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, '#ffffff');
  grd.addColorStop(0.08, color);
  grd.addColorStop(0.25, color + '66');
  grd.addColorStop(1, color + '00');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  sprites.set(color, c);
  return c;
}

export class StarSky {
  private stars: Star[] = [];
  private dust: { x: number; y: number; r: number; a: number }[] = [];
  private region: MapPoint[] | null = null;
  private raf = 0;
  private last = 0;
  private visible = false;
  private w = 0;
  private h = 0;
  private reduced = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  count = 0;

  constructor(
    private canvas: HTMLCanvasElement,
    private opts: { scale?: number; dust?: number } = {},
  ) {
    for (let i = 0; i < (opts.dust ?? 260); i++)
      this.dust.push({ x: hash(i + 0.1), y: hash(i + 7.3), r: 0.25 + hash(i + 3.7) * 0.6, a: 0.08 + hash(i + 9.1) * 0.3 });
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => this.resize()).observe(canvas);
    if (typeof IntersectionObserver !== 'undefined')
      new IntersectionObserver((es) => {
        this.visible = es.some((e) => e.isIntersecting);
        this.resize();
        this.loop();
      }).observe(canvas);
  }

  private highlight = false;

  /** `hi` marks stars to light up (the selected station's) while the rest dim. */
  setPoints(points: (MapPoint & { hi?: boolean })[]) {
    this.highlight = points.some((p) => p.hi);
    this.stars = points.map((p, i) => {
      const k = hash(i * 1.37 + p.attention * 91.7 + p.energy * 53.3);
      const k2 = hash(i * 2.11 + p.attention * 17.9 + 0.5);
      const bucket = k2 > 0.93 ? 6 + Math.round(k2 * 10) % 2 : Math.min(5, Math.floor(p.energy * 6));
      return {
        x: p.attention,
        y: 1 - p.energy,
        r: 0.9 + Math.pow(k, 2.2) * 2.1,
        a: 0.55 + k2 * 0.45,
        c: bucket,
        ph: k * Math.PI * 2,
        sp: 0.6 + k2 * 1.6,
        inside: false,
        hi: !!p.hi,
      };
    });
    this.count = this.stars.length;
    this.canvas.dataset.stars = String(this.count);
    this.markInside();
    this.draw(performance.now());
  }

  setRegion(poly: MapPoint[] | null) {
    this.region = poly;
    this.markInside();
    this.draw(performance.now());
  }

  private markInside() {
    const poly = this.region;
    for (const s of this.stars) s.inside = !!poly && inRegion({ attention: s.x, energy: 1 - s.y }, poly);
  }

  private resize() {
    const r = this.canvas.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.w = r.width;
    this.h = r.height;
    this.canvas.width = Math.round(r.width * dpr);
    this.canvas.height = Math.round(r.height * dpr);
    this.canvas.getContext('2d')!.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.draw(performance.now());
  }

  private loop = () => {
    cancelAnimationFrame(this.raf);
    if (!this.visible || this.reduced || !this.canvas.isConnected) return;
    this.raf = requestAnimationFrame((t) => {
      if (t - this.last > 45) {
        this.last = t;
        this.draw(t);
      }
      this.loop();
    });
  };

  private draw(t: number) {
    const g = this.canvas.getContext('2d');
    if (!g || !this.w) return;
    const { w, h } = this;
    const scale = this.opts.scale ?? Math.max(0.7, Math.min(1.4, w / 560));
    g.clearRect(0, 0, w, h);
    g.globalCompositeOperation = 'source-over';
    g.fillStyle = '#ffffff';
    for (const d of this.dust) {
      g.globalAlpha = d.a;
      g.beginPath();
      g.arc(d.x * w, d.y * h, d.r * scale, 0, 6.283);
      g.fill();
    }
    g.globalCompositeOperation = 'lighter';
    const dim = !!this.region;
    const sec = t / 1000;
    for (const s of this.stars) {
      const tw = this.reduced ? 1 : 0.72 + 0.28 * Math.sin(sec * s.sp + s.ph);
      let a = s.a * tw;
      let r = s.r * scale;
      const lit = dim ? s.inside : this.highlight ? s.hi : null;
      if (lit === true) {
        a = Math.min(1, a * 1.25);
        r *= 1.25;
      } else if (lit === false) a *= 0.14;
      const size = r * 9;
      g.globalAlpha = a;
      g.drawImage(sprite(COLORS[s.c]), s.x * w - size / 2, s.y * h - size / 2, size, size);
    }
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
  }
}
