// Procedural scene painter. Scenes are drawn, not photographed: original artwork with no licensing
// questions, sharp at any size, and they adapt to portrait and landscape because every recipe uses
// fractions of the canvas. A recipe paints a static picture once (sky, land, buildings, rooms) and
// registers small animated effects (rain, snow, fire, stars, water) that run on top of it.

export type Ctx = CanvasRenderingContext2D;

export interface Effect {
  draw(c: Ctx, t: number): void;
  /** Static layer this effect sits on (drawn after that layer, before later ones). */
  layer?: number;
  /** Openings (windows) this effect is clipped to; set for weather seen through a window. */
  clip?: Path2D | null;
}

export type Opening =
  | { kind: 'rect'; x: number; y: number; w: number; h: number; r?: number }
  | { kind: 'arch'; x: number; y: number; w: number; h: number }
  | { kind: 'pointed'; x: number; y: number; w: number; h: number }
  | { kind: 'circle'; x: number; y: number; r: number };

/** Small seeded PRNG so a scene always looks the same. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const seedOf = (s: string) => [...s].reduce((h, ch) => (Math.imul(h, 31) + ch.charCodeAt(0)) >>> 0, 2166136261);

export class Painter {
  readonly effects: Effect[] = [];
  readonly r: () => number;
  private outside: Effect[] = [];
  /** Union of window openings once a wall is drawn. */
  openings: Path2D | null = null;
  /** Static layers; effects drawn between them so foreground stays in front of weather and sky. */
  readonly layers: HTMLCanvasElement[] = [];

  constructor(
    public c: Ctx,
    public w: number,
    public h: number,
    seed: number,
  ) {
    this.r = rng(seed);
    this.layers.push(c.canvas as HTMLCanvasElement);
    const push = this.effects.push.bind(this.effects);
    // Every effect remembers which layer it belongs to.
    this.effects.push = (...es: Effect[]) => {
      for (const e of es) e.layer ??= this.layers.length - 1;
      return push(...es);
    };
  }

  /** Start a new static layer: what's drawn from now on covers earlier effects (clouds, birds). */
  foreground() {
    const cv = document.createElement('canvas');
    cv.width = this.w;
    cv.height = this.h;
    this.c = cv.getContext('2d')!;
    this.layers.push(cv);
  }

  X = (x: number) => x * this.w;
  Y = (y: number) => y * this.h;
  get S() {
    return Math.min(this.w, this.h);
  }
  rand = (a: number, b: number) => a + (b - a) * this.r();

  /** Register an animated effect. Effects added before a wall are weather outside its windows. */
  fx(e: Effect) {
    this.effects.push(e);
    if (!this.openings) this.outside.push(e);
  }

  // ---------- sky and light ----------

  sky(stops: [number, string][], y0 = 0, y1 = 1) {
    const g = this.c.createLinearGradient(0, this.Y(y0), 0, this.Y(y1));
    for (const [o, col] of stops) g.addColorStop(o, col);
    this.c.fillStyle = g;
    this.c.fillRect(0, this.Y(y0), this.w, this.Y(y1) - this.Y(y0));
  }

  glow(x: number, y: number, r: number, color: string, alpha = 1) {
    const c = this.c;
    const R = r * this.S;
    const g = c.createRadialGradient(this.X(x), this.Y(y), 0, this.X(x), this.Y(y), R);
    g.addColorStop(0, color);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    c.globalAlpha = alpha;
    c.fillStyle = g;
    c.fillRect(this.X(x) - R, this.Y(y) - R, R * 2, R * 2);
    c.globalAlpha = 1;
  }

  disc(x: number, y: number, r: number, color: string) {
    this.c.fillStyle = color;
    this.c.beginPath();
    this.c.arc(this.X(x), this.Y(y), r * this.S, 0, Math.PI * 2);
    this.c.fill();
  }

  sun(x: number, y: number, r: number, core: string, halo: string) {
    this.glow(x, y, r * 6, halo, 0.55);
    this.glow(x, y, r * 2.2, halo, 0.8);
    this.disc(x, y, r, core);
  }

  moon(x: number, y: number, r: number) {
    this.glow(x, y, r * 5, 'rgba(200,215,255,.35)');
    this.disc(x, y, r, '#e9eef8');
    const c = this.c;
    c.fillStyle = 'rgba(160,170,190,.35)';
    for (const [dx, dy, rr] of [[-0.3, -0.2, 0.22], [0.25, 0.15, 0.3], [-0.1, 0.4, 0.15]]) {
      c.beginPath();
      c.arc(this.X(x) + dx * r * this.S, this.Y(y) + dy * r * this.S, rr * r * this.S, 0, Math.PI * 2);
      c.fill();
    }
  }

  /** Stars above `maxY`; some twinkle. `band` adds a faint Milky Way. */
  stars(n: number, maxY = 0.6, opts: { band?: boolean; color?: string } = {}) {
    const c = this.c;
    const pts: { x: number; y: number; r: number; p: number }[] = [];
    if (opts.band) {
      c.save();
      c.translate(this.w / 2, this.h * maxY * 0.5);
      c.rotate(-0.5);
      const g = c.createLinearGradient(0, -this.S * 0.18, 0, this.S * 0.18);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(0.5, 'rgba(190,180,230,.16)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = g;
      c.fillRect(-this.w, -this.S * 0.18, this.w * 2, this.S * 0.36);
      c.restore();
      n = Math.round(n * 1.4);
    }
    for (let i = 0; i < n; i++) {
      const x = this.r() * this.w;
      const y = Math.pow(this.r(), 1.4) * this.h * maxY;
      const r = this.r() < 0.92 ? this.rand(0.4, 1.1) : this.rand(1.2, 1.9);
      c.globalAlpha = this.rand(0.35, 1);
      c.fillStyle = opts.color ?? '#fff';
      c.beginPath();
      c.arc(x, y, r * (this.S / 700), 0, Math.PI * 2);
      c.fill();
      if (r > 1 && this.r() < 0.6) pts.push({ x, y, r: r * (this.S / 700), p: this.r() * 10 });
    }
    c.globalAlpha = 1;
    this.fx({
      draw: (c, t) => {
        for (const s of pts) {
          const a = 0.5 + 0.5 * Math.sin(t * 1.3 + s.p);
          c.globalAlpha = a * 0.9;
          c.fillStyle = '#fff';
          c.beginPath();
          c.arc(s.x, s.y, s.r * 1.6, 0, Math.PI * 2);
          c.fill();
        }
        c.globalAlpha = 1;
      },
    });
  }

  clouds(n: number, y0: number, y1: number, color: string, alpha = 0.5, speed = 0.004) {
    // Each cloud is pre-drawn once into a sprite: many overlapping soft puffs with a flatter base.
    const sprite = (s: number) => {
      const W = Math.max(8, Math.round(s * this.w));
      const H = Math.round(W * 0.45);
      const cv = document.createElement('canvas');
      cv.width = W;
      cv.height = H;
      const c = cv.getContext('2d')!;
      const puffs = 14;
      for (let i = 0; i < puffs; i++) {
        const t = i / (puffs - 1);
        const cx = W * (0.12 + 0.76 * t + (this.r() - 0.5) * 0.08);
        const hump = Math.sin(t * Math.PI);
        const R = W * (0.1 + 0.12 * hump) * this.rand(0.8, 1.2);
        const cy = H * (0.72 - 0.3 * hump) + (this.r() - 0.5) * H * 0.1;
        const g = c.createRadialGradient(cx, cy, 0, cx, cy, R);
        g.addColorStop(0, color);
        g.addColorStop(0.55, color.replace(/[\d.]+\)$/, (m) => `${parseFloat(m) * 0.6})`));
        g.addColorStop(1, 'rgba(255,255,255,0)');
        c.fillStyle = g;
        c.beginPath();
        c.arc(cx, cy, R, 0, Math.PI * 2);
        c.fill();
      }
      return cv;
    };
    const cl = Array.from({ length: n }, () => {
      const s = this.rand(0.14, 0.3);
      return { x: this.r(), y: this.rand(y0, y1), s, k: this.rand(0.6, 1.4), img: sprite(s) };
    });
    this.fx({
      draw: (c, t) => {
        c.globalAlpha = alpha;
        for (const k of cl) {
          const x = (((k.x + t * speed * k.k) % 1.4) - 0.3) * this.w;
          c.drawImage(k.img, x, this.Y(k.y) - k.img.height / 2);
        }
        c.globalAlpha = 1;
      },
    });
  }

  /** Soft horizontal mist band that drifts. */
  mist(y: number, height: number, color: string, alpha = 0.35) {
    const bands = Array.from({ length: 4 }, () => ({ o: this.r() * 10, k: this.rand(0.5, 1.2) }));
    this.fx({
      draw: (c, t) => {
        for (const b of bands) {
          const yy = this.Y(y + Math.sin(t * 0.05 * b.k + b.o) * height * 0.3);
          const g = c.createLinearGradient(0, yy - this.Y(height), 0, yy + this.Y(height));
          g.addColorStop(0, 'rgba(0,0,0,0)');
          g.addColorStop(0.5, color);
          g.addColorStop(1, 'rgba(0,0,0,0)');
          c.globalAlpha = alpha * 0.5;
          c.fillStyle = g;
          c.fillRect(0, yy - this.Y(height), this.w, this.Y(height) * 2);
        }
        c.globalAlpha = 1;
      },
    });
  }

  // ---------- land ----------

  /** Mountain ridge by midpoint displacement. `snow` paints caps above that fraction of the peak height. */
  ridge(baseY: number, amp: number, color: string, opts: { rough?: number; snow?: string; shade?: string; peaks?: number } = {}) {
    const n = 129;
    const ys = new Array(n).fill(0);
    const rough = opts.rough ?? 0.55;
    const step = (lo: number, hi: number, d: number) => {
      if (hi - lo < 2) return;
      const mid = (lo + hi) >> 1;
      ys[mid] = (ys[lo] + ys[hi]) / 2 + (this.r() - 0.5) * d;
      step(lo, mid, d * rough);
      step(mid, hi, d * rough);
    };
    ys[0] = this.r() * 0.6;
    ys[n - 1] = this.r() * 0.6;
    step(0, n - 1, 1.6);
    const min = Math.min(...ys);
    const max = Math.max(...ys);
    const norm = ys.map((v) => (v - min) / (max - min || 1));
    const pts = norm.map((v, i) => [this.X(i / (n - 1)), this.Y(baseY - v * amp)] as const);
    const c = this.c;
    c.fillStyle = color;
    c.beginPath();
    c.moveTo(0, this.h);
    for (const [x, y] of pts) c.lineTo(x, y);
    c.lineTo(this.w, this.h);
    c.closePath();
    c.fill();
    if (opts.shade) {
      // Light from the left: darken slopes that face right.
      c.fillStyle = opts.shade;
      for (let i = 1; i < pts.length; i++) {
        if (pts[i][1] <= pts[i - 1][1]) continue;
        c.beginPath();
        c.moveTo(pts[i - 1][0], pts[i - 1][1]);
        c.lineTo(pts[i][0], pts[i][1]);
        c.lineTo(pts[i][0], this.Y(baseY) + 2);
        c.lineTo(pts[i - 1][0], this.Y(baseY) + 2);
        c.closePath();
        c.fill();
      }
    }
    if (opts.snow) {
      const line = baseY - amp * 0.74;
      c.save();
      c.beginPath();
      c.moveTo(0, this.h);
      for (const [x, y] of pts) c.lineTo(x, y);
      c.lineTo(this.w, this.h);
      c.closePath();
      c.clip();
      c.fillStyle = opts.snow;
      c.beginPath();
      c.moveTo(0, 0);
      for (let i = 0; i <= 40; i++) c.lineTo(this.X(i / 40), this.Y(line + Math.sin(i * 1.7) * amp * 0.06 + (this.r() - 0.5) * amp * 0.08));
      c.lineTo(this.w, 0);
      c.closePath();
      c.fill();
      c.restore();
    }
    return (x: number) => {
      const i = Math.max(0, Math.min(n - 1, Math.round(x * (n - 1))));
      return baseY - norm[i] * amp;
    };
  }

  /** Smooth rolling hills or dunes; `light` adds a sunlit crest. Returns the height at x. */
  hills(baseY: number, amp: number, color: string, opts: { waves?: number; light?: string; phase?: number } = {}) {
    const k = opts.waves ?? 2;
    const ph = opts.phase ?? this.r() * 6;
    const f = (x: number) => baseY - amp * (0.55 + 0.3 * Math.sin(x * Math.PI * k + ph) + 0.15 * Math.sin(x * Math.PI * k * 2.3 + ph * 1.7));
    const c = this.c;
    c.fillStyle = color;
    c.beginPath();
    c.moveTo(0, this.h);
    for (let i = 0; i <= 80; i++) c.lineTo(this.X(i / 80), this.Y(f(i / 80)));
    c.lineTo(this.w, this.h);
    c.closePath();
    c.fill();
    if (opts.light) {
      c.strokeStyle = opts.light;
      c.lineWidth = Math.max(1, this.S / 300);
      c.beginPath();
      for (let i = 0; i <= 80; i++) c.lineTo(this.X(i / 80), this.Y(f(i / 80)) + 1);
      c.stroke();
      const g = c.createLinearGradient(0, this.Y(baseY - amp), 0, this.Y(baseY + amp * 0.4));
      g.addColorStop(0, opts.light);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      c.globalAlpha = 0.25;
      c.fillStyle = g;
      c.beginPath();
      c.moveTo(0, this.h);
      for (let i = 0; i <= 80; i++) c.lineTo(this.X(i / 80), this.Y(f(i / 80)));
      c.lineTo(this.w, this.h);
      c.fill();
      c.globalAlpha = 1;
    }
    return f;
  }

  /** Flat ground band. */
  ground(y: number, top: string, bottom: string) {
    this.sky([[0, top], [1, bottom]], y, 1);
  }

  pine(x: number, base: number, hgt: number, color: string, snow?: string) {
    const c = this.c;
    const H = hgt * this.h;
    const W = H * 0.38;
    const X = this.X(x);
    const B = this.Y(base);
    c.fillStyle = color;
    for (let i = 0; i < 4; i++) {
      const t = i / 4;
      const yTop = B - H + H * t * 0.75;
      const wid = W * (0.45 + t * 0.55);
      c.beginPath();
      c.moveTo(X, yTop);
      c.lineTo(X - wid / 2, yTop + H * 0.38);
      c.lineTo(X + wid / 2, yTop + H * 0.38);
      c.closePath();
      c.fill();
      if (snow) {
        c.fillStyle = snow;
        c.beginPath();
        c.moveTo(X, yTop);
        c.lineTo(X - wid * 0.18, yTop + H * 0.1);
        c.lineTo(X + wid * 0.12, yTop + H * 0.09);
        c.closePath();
        c.fill();
        c.fillStyle = color;
      }
    }
    c.fillRect(X - W * 0.05, B - H * 0.08, W * 0.1, H * 0.08);
  }

  forest(base: number | ((x: number) => number), n: number, hMin: number, hMax: number, color: string, snow?: string, x0 = 0, x1 = 1) {
    const items = Array.from({ length: n }, () => this.rand(x0, x1)).sort((a, b) => a - b);
    for (const x of items) this.pine(x, typeof base === 'number' ? base + this.rand(-0.01, 0.01) : base(x) + 0.01, this.rand(hMin, hMax), color, snow);
  }

  roundTree(x: number, base: number, hgt: number, color: string, trunk = '#2a1d14') {
    const c = this.c;
    const H = hgt * this.h;
    c.fillStyle = trunk;
    c.fillRect(this.X(x) - H * 0.04, this.Y(base) - H * 0.5, H * 0.08, H * 0.5);
    c.fillStyle = color;
    for (const [dx, dy, r] of [[0, -0.7, 0.32], [-0.22, -0.55, 0.24], [0.22, -0.56, 0.25], [0, -0.92, 0.22]]) {
      c.beginPath();
      c.arc(this.X(x) + dx * H, this.Y(base) + dy * H, r * H, 0, Math.PI * 2);
      c.fill();
    }
  }

  cypress(x: number, base: number, hgt: number, color: string) {
    const c = this.c;
    const H = hgt * this.h;
    c.fillStyle = color;
    c.beginPath();
    c.ellipse(this.X(x), this.Y(base) - H / 2, H * 0.11, H / 2, 0, 0, Math.PI * 2);
    c.fill();
  }

  palm(x: number, base: number, hgt: number, color: string) {
    const c = this.c;
    const H = hgt * this.h;
    const X = this.X(x);
    const B = this.Y(base);
    const lean = (this.r() - 0.5) * H * 0.3;
    c.strokeStyle = color;
    c.lineWidth = H * 0.035;
    c.beginPath();
    c.moveTo(X, B);
    c.quadraticCurveTo(X + lean * 0.2, B - H * 0.5, X + lean, B - H);
    c.stroke();
    c.fillStyle = color;
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      const L = H * 0.42;
      c.beginPath();
      c.moveTo(X + lean, B - H);
      c.quadraticCurveTo(X + lean + Math.cos(a) * L * 0.6, B - H - L * 0.35, X + lean + Math.cos(a) * L, B - H + Math.abs(Math.sin(a)) * L * 0.35 + L * 0.15);
      c.quadraticCurveTo(X + lean + Math.cos(a) * L * 0.5, B - H - L * 0.15, X + lean, B - H);
      c.fill();
    }
  }

  // ---------- water ----------

  water(y0: number, y1: number, top: string, bottom: string, opts: { sparkle?: string; reflect?: { x: number; color: string; w?: number } } = {}) {
    this.sky([[0, top], [1, bottom]], y0, y1);
    const c = this.c;
    if (opts.reflect) {
      const { x, color, w = 0.06 } = opts.reflect;
      for (let i = 0; i < 26; i++) {
        const yy = y0 + (y1 - y0) * (i / 26);
        const ww = w * (0.4 + (i / 26) * 1.2) * this.rand(0.5, 1.3);
        c.globalAlpha = 0.5 * (1 - i / 30);
        c.fillStyle = color;
        c.fillRect(this.X(x - ww / 2), this.Y(yy), this.X(ww), Math.max(1, this.Y((y1 - y0) / 70)));
      }
      c.globalAlpha = 1;
    }
    const glints = Array.from({ length: 70 }, () => ({ x: this.r(), y: this.rand(y0, y1), l: this.rand(0.01, 0.04), p: this.r() * 10 }));
    const col = opts.sparkle ?? 'rgba(255,255,255,.5)';
    this.fx({
      draw: (c, t) => {
        c.fillStyle = col;
        for (const g of glints) {
          const a = Math.max(0, Math.sin(t * 0.9 + g.p));
          if (a < 0.2) continue;
          c.globalAlpha = a * 0.6;
          const persp = 0.4 + (g.y - y0) / Math.max(0.01, y1 - y0);
          c.fillRect(this.X(g.x + Math.sin(t * 0.2 + g.p) * 0.005), this.Y(g.y), this.X(g.l * persp), Math.max(1, this.S / 600));
        }
        c.globalAlpha = 1;
      },
    });
  }

  /** River as a winding band from the horizon to the bottom. */
  river(x0: number, y0: number, x1: number, width: number, color: string) {
    const c = this.c;
    c.fillStyle = color;
    c.beginPath();
    const N = 40;
    const left: [number, number][] = [];
    const right: [number, number][] = [];
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      const y = y0 + (1 - y0) * t;
      const x = x0 + (x1 - x0) * t + Math.sin(t * Math.PI * 2.2) * 0.08 * t;
      const hw = width * (0.08 + t * t);
      left.push([this.X(x - hw), this.Y(y)]);
      right.push([this.X(x + hw), this.Y(y)]);
    }
    c.moveTo(...left[0]);
    for (const p of left) c.lineTo(...p);
    for (const p of right.reverse()) c.lineTo(...p);
    c.closePath();
    c.fill();
  }

  // ---------- weather and particles (animated) ----------

  rain(n: number, color = 'rgba(180,200,230,.35)', angle = 0.12) {
    const drops = Array.from({ length: n }, () => ({ x: this.r(), y: this.r(), l: this.rand(0.02, 0.05), v: this.rand(0.6, 1) }));
    this.fx({
      draw: (c, t) => {
        c.strokeStyle = color;
        c.lineWidth = Math.max(1, this.S / 900);
        c.beginPath();
        for (const d of drops) {
          const y = ((d.y + t * d.v * 0.9) % 1.1) - 0.05;
          const x = d.x + y * angle;
          c.moveTo(this.X(x % 1), this.Y(y));
          c.lineTo(this.X((x % 1) + d.l * angle), this.Y(y + d.l));
        }
        c.stroke();
      },
    });
  }

  snow(n: number, color = 'rgba(255,255,255,.85)') {
    const f = Array.from({ length: n }, () => ({ x: this.r(), y: this.r(), r: this.rand(0.6, 2.2), v: this.rand(0.02, 0.06), p: this.r() * 6 }));
    this.fx({
      draw: (c, t) => {
        c.fillStyle = color;
        for (const s of f) {
          const y = (s.y + t * s.v) % 1;
          const x = s.x + Math.sin(t * 0.6 + s.p) * 0.01;
          c.beginPath();
          c.arc(this.X(x), this.Y(y), s.r * (this.S / 700), 0, Math.PI * 2);
          c.fill();
        }
      },
    });
  }

  /** Droplets sliding down window glass. Call after `wall` so they sit on the glass. */
  glassDrops(n: number) {
    const d = Array.from({ length: n }, () => ({ x: this.r(), y: this.r(), r: this.rand(1, 3.2), v: this.r() < 0.25 ? this.rand(0.01, 0.04) : 0, p: this.r() }));
    const clip = this.openings;
    this.effects.push({
      clip,
      draw: (c, t) => {
        for (const g of d) {
          const y = g.v ? (g.y + t * g.v) % 1 : g.y;
          const R = g.r * (this.S / 700);
          c.fillStyle = 'rgba(220,230,255,.22)';
          c.beginPath();
          c.arc(this.X(g.x), this.Y(y), R, 0, Math.PI * 2);
          c.fill();
          c.fillStyle = 'rgba(255,255,255,.35)';
          c.beginPath();
          c.arc(this.X(g.x) - R * 0.3, this.Y(y) - R * 0.3, R * 0.35, 0, Math.PI * 2);
          c.fill();
          if (g.v) {
            c.fillStyle = 'rgba(220,230,255,.08)';
            c.fillRect(this.X(g.x) - R * 0.4, this.Y(y) - this.Y(0.06), R * 0.8, this.Y(0.06));
          }
        }
      },
    });
  }

  /** Floating dust motes in a light beam or room. */
  dust(n: number, color = 'rgba(255,230,180,.5)', area = { x0: 0, x1: 1, y0: 0, y1: 1 }) {
    const m = Array.from({ length: n }, () => ({ x: this.rand(area.x0, area.x1), y: this.rand(area.y0, area.y1), r: this.rand(0.5, 1.6), p: this.r() * 6, k: this.rand(0.3, 1) }));
    this.effects.push({
      draw: (c, t) => {
        c.fillStyle = color;
        for (const s of m) {
          c.globalAlpha = 0.4 + 0.4 * Math.sin(t * 0.7 + s.p);
          c.beginPath();
          c.arc(this.X(s.x + Math.sin(t * 0.1 * s.k + s.p) * 0.02), this.Y(s.y + Math.cos(t * 0.08 * s.k + s.p) * 0.02), s.r * (this.S / 700), 0, Math.PI * 2);
          c.fill();
        }
        c.globalAlpha = 1;
      },
    });
  }

  fireflies(n: number, area: { x0: number; x1: number; y0: number; y1: number }) {
    const m = Array.from({ length: n }, () => ({ x: this.rand(area.x0, area.x1), y: this.rand(area.y0, area.y1), p: this.r() * 6, k: this.rand(0.5, 1.2) }));
    this.fx({
      draw: (c, t) => {
        for (const s of m) {
          const a = Math.max(0, Math.sin(t * 0.8 * s.k + s.p));
          const x = this.X(s.x + Math.sin(t * 0.15 * s.k + s.p) * 0.03);
          const y = this.Y(s.y + Math.cos(t * 0.12 * s.k + s.p) * 0.02);
          const R = this.S / 120;
          const g = c.createRadialGradient(x, y, 0, x, y, R);
          g.addColorStop(0, `rgba(255,240,150,${a})`);
          g.addColorStop(1, 'rgba(255,240,150,0)');
          c.fillStyle = g;
          c.fillRect(x - R, y - R, R * 2, R * 2);
        }
      },
    });
  }

  bubbles(n: number) {
    const b = Array.from({ length: n }, () => ({ x: this.r(), y: this.r(), r: this.rand(1, 4), v: this.rand(0.02, 0.06), p: this.r() * 6 }));
    this.fx({
      draw: (c, t) => {
        c.strokeStyle = 'rgba(200,240,255,.45)';
        c.lineWidth = 1;
        for (const s of b) {
          const y = 1 - ((s.y + t * s.v) % 1.1);
          c.beginPath();
          c.arc(this.X(s.x + Math.sin(t + s.p) * 0.004), this.Y(y), s.r * (this.S / 700), 0, Math.PI * 2);
          c.stroke();
        }
      },
    });
  }

  /** Slow-swimming fish silhouettes. */
  fish(n: number, color: string, y0: number, y1: number) {
    const f = Array.from({ length: n }, () => ({ y: this.rand(y0, y1), s: this.rand(0.012, 0.03), v: this.rand(0.006, 0.02) * (this.r() < 0.5 ? 1 : -1), o: this.r(), p: this.r() * 6 }));
    this.fx({
      draw: (c, t) => {
        c.fillStyle = color;
        for (const k of f) {
          const x = (((k.o + t * k.v) % 1.2) + 1.2) % 1.2 - 0.1;
          const X = this.X(x);
          const Y = this.Y(k.y + Math.sin(t * 0.5 + k.p) * 0.01);
          const L = k.s * this.w;
          const d = Math.sign(k.v);
          c.beginPath();
          c.ellipse(X, Y, L, L * 0.35, 0, 0, Math.PI * 2);
          c.moveTo(X - d * L * 0.9, Y);
          c.lineTo(X - d * L * 1.5, Y - L * 0.4);
          c.lineTo(X - d * L * 1.5, Y + L * 0.4);
          c.fill();
        }
      },
    });
  }

  /** Shafts of light; `pulse` makes them breathe slowly. */
  rays(x: number, y: number, spread: number, len: number, color: string, n = 5, angle = Math.PI / 2) {
    const shafts = Array.from({ length: n }, (_, i) => ({ a: angle + (i / (n - 1 || 1) - 0.5) * spread, w: this.rand(0.02, 0.06), p: this.r() * 6 }));
    this.effects.push({
      draw: (c, t) => {
        for (const s of shafts) {
          const X = this.X(x);
          const Y = this.Y(y);
          const L = len * Math.max(this.w, this.h);
          const ex = X + Math.cos(s.a) * L;
          const ey = Y + Math.sin(s.a) * L;
          const nx = -Math.sin(s.a) * s.w * this.w;
          const ny = Math.cos(s.a) * s.w * this.w;
          const g = c.createLinearGradient(X, Y, ex, ey);
          g.addColorStop(0, color);
          g.addColorStop(1, 'rgba(0,0,0,0)');
          c.globalAlpha = 0.5 + 0.3 * Math.sin(t * 0.25 + s.p);
          c.fillStyle = g;
          c.beginPath();
          c.moveTo(X, Y);
          c.lineTo(ex + nx, ey + ny);
          c.lineTo(ex - nx, ey - ny);
          c.closePath();
          c.fill();
        }
        c.globalAlpha = 1;
      },
    });
  }

  /** Flickering fire with a warm glow on the room. */
  fire(x: number, y: number, size: number, glowR = 0.5) {
    const tongues = Array.from({ length: 7 }, () => ({ dx: this.rand(-0.5, 0.5), h: this.rand(0.6, 1), p: this.r() * 6 }));
    this.effects.push({
      draw: (c, t) => {
        const fl = 0.85 + 0.1 * Math.sin(t * 7) + 0.05 * Math.sin(t * 13.3);
        const X = this.X(x);
        const Y = this.Y(y);
        const S = size * this.S;
        const R = glowR * this.S * fl;
        const g = c.createRadialGradient(X, Y, 0, X, Y, R);
        g.addColorStop(0, 'rgba(255,170,80,.45)');
        g.addColorStop(0.4, 'rgba(255,120,40,.15)');
        g.addColorStop(1, 'rgba(0,0,0,0)');
        c.fillStyle = g;
        c.fillRect(X - R, Y - R, R * 2, R * 2);
        c.globalCompositeOperation = 'lighter';
        for (const k of tongues) {
          const hh = S * k.h * (0.75 + 0.25 * Math.sin(t * 6 + k.p));
          const xx = X + k.dx * S * 0.8 + Math.sin(t * 4 + k.p) * S * 0.05;
          const fg = c.createLinearGradient(xx, Y, xx, Y - hh);
          fg.addColorStop(0, 'rgba(255,200,90,.9)');
          fg.addColorStop(0.5, 'rgba(255,110,30,.6)');
          fg.addColorStop(1, 'rgba(255,60,10,0)');
          c.fillStyle = fg;
          c.beginPath();
          c.moveTo(xx - S * 0.18, Y);
          c.quadraticCurveTo(xx - S * 0.12, Y - hh * 0.6, xx, Y - hh);
          c.quadraticCurveTo(xx + S * 0.12, Y - hh * 0.6, xx + S * 0.18, Y);
          c.closePath();
          c.fill();
        }
        c.globalCompositeOperation = 'source-over';
      },
    });
  }

  embers(x: number, y: number, spread: number, n = 24) {
    const e = Array.from({ length: n }, () => ({ dx: this.rand(-spread, spread), v: this.rand(0.04, 0.1), p: this.r(), w: this.r() * 6 }));
    this.effects.push({
      draw: (c, t) => {
        for (const k of e) {
          const life = (k.p + t * k.v) % 1;
          c.globalAlpha = (1 - life) * 0.9;
          c.fillStyle = '#ffb060';
          c.beginPath();
          c.arc(this.X(x + k.dx + Math.sin(t + k.w) * 0.01), this.Y(y - life * 0.45), Math.max(1, this.S / 500), 0, Math.PI * 2);
          c.fill();
        }
        c.globalAlpha = 1;
      },
    });
  }

  /** A small flame (candle, lamp, lantern) with a glow. */
  lamp(x: number, y: number, r: number, color = 'rgba(255,190,110,.6)') {
    const p = this.r() * 6;
    this.effects.push({
      draw: (c, t) => {
        const fl = 0.9 + 0.08 * Math.sin(t * 5 + p) + 0.04 * Math.sin(t * 11 + p);
        const R = r * this.S * fl;
        const X = this.X(x);
        const Y = this.Y(y);
        const g = c.createRadialGradient(X, Y, 0, X, Y, R);
        g.addColorStop(0, color);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        c.fillStyle = g;
        c.fillRect(X - R, Y - R, R * 2, R * 2);
        c.fillStyle = '#ffe2a8';
        c.beginPath();
        c.ellipse(X, Y, R * 0.05, R * 0.12, 0, 0, Math.PI * 2);
        c.fill();
      },
    });
  }

  birds(n: number, y0: number, y1: number, color = 'rgba(30,25,25,.7)') {
    const b = Array.from({ length: n }, () => ({ o: this.r(), y: this.rand(y0, y1), v: this.rand(0.008, 0.018), p: this.r() * 6, s: this.rand(0.006, 0.012) }));
    this.fx({
      draw: (c, t) => {
        c.strokeStyle = color;
        c.lineWidth = Math.max(1, this.S / 600);
        for (const k of b) {
          const x = this.X(((k.o + t * k.v) % 1.2) - 0.1);
          const y = this.Y(k.y + Math.sin(t * 0.4 + k.p) * 0.01);
          const s = k.s * this.w;
          const f = Math.sin(t * 5 + k.p) * 0.5;
          c.beginPath();
          c.moveTo(x - s, y - s * f);
          c.quadraticCurveTo(x - s * 0.4, y - s * 0.4, x, y);
          c.quadraticCurveTo(x + s * 0.4, y - s * 0.4, x + s, y - s * f);
          c.stroke();
        }
      },
    });
  }

  // ---------- architecture ----------

  openingPath(o: Opening): Path2D {
    const p = new Path2D();
    const { X, Y } = this;
    if (o.kind === 'rect') {
      if (o.r) p.roundRect(X(o.x), Y(o.y), X(o.w), Y(o.h), o.r * this.S);
      else p.rect(X(o.x), Y(o.y), X(o.w), Y(o.h));
    } else if (o.kind === 'circle') {
      p.arc(X(o.x), Y(o.y), o.r * this.S, 0, Math.PI * 2);
    } else if (o.kind === 'arch') {
      const r = X(o.w) / 2;
      p.moveTo(X(o.x), Y(o.y + o.h));
      p.lineTo(X(o.x), Y(o.y) + r);
      p.arc(X(o.x) + r, Y(o.y) + r, r, Math.PI, 0);
      p.lineTo(X(o.x + o.w), Y(o.y + o.h));
      p.closePath();
    } else {
      const r = X(o.w);
      const top = Y(o.y);
      const spring = top + r * 0.9;
      p.moveTo(X(o.x), Y(o.y + o.h));
      p.lineTo(X(o.x), spring);
      p.quadraticCurveTo(X(o.x), top + r * 0.2, X(o.x + o.w / 2), top);
      p.quadraticCurveTo(X(o.x + o.w), top + r * 0.2, X(o.x + o.w), spring);
      p.lineTo(X(o.x + o.w), Y(o.y + o.h));
      p.closePath();
    }
    return p;
  }

  /**
   * An interior wall with windows cut out. Everything drawn before this shows through the windows,
   * and weather effects registered before it are clipped to them.
   */
  wall(fill: string | CanvasGradient, openings: Opening[], opts: { frame?: string; mullions?: [number, number]; sill?: string } = {}) {
    const c = this.c;
    const all = new Path2D();
    const wallPath = new Path2D();
    wallPath.rect(0, 0, this.w, this.h);
    for (const o of openings) {
      const p = this.openingPath(o);
      all.addPath(p);
      wallPath.addPath(p);
    }
    c.fillStyle = fill;
    c.fill(wallPath, 'evenodd');
    // Soft shading at the window edges, then frames and glazing bars.
    for (const o of openings) {
      const p = this.openingPath(o);
      if (opts.frame) {
        c.strokeStyle = opts.frame;
        c.lineWidth = this.S / 70;
        c.stroke(p);
      }
      if (opts.mullions && o.kind !== 'circle') {
        const [cols, rows] = opts.mullions;
        c.save();
        c.clip(p);
        c.strokeStyle = opts.frame ?? '#111';
        c.lineWidth = this.S / 160;
        for (let i = 1; i < cols; i++) {
          c.beginPath();
          c.moveTo(this.X(o.x + (o.w * i) / cols), 0);
          c.lineTo(this.X(o.x + (o.w * i) / cols), this.h);
          c.stroke();
        }
        for (let j = 1; j < rows; j++) {
          c.beginPath();
          c.moveTo(0, this.Y(o.y + (o.h * j) / rows));
          c.lineTo(this.w, this.Y(o.y + (o.h * j) / rows));
          c.stroke();
        }
        c.restore();
      }
      if (opts.sill && o.kind !== 'circle') {
        c.fillStyle = opts.sill;
        c.fillRect(this.X(o.x - 0.015), this.Y(o.y + o.h), this.X(o.w + 0.03), this.S / 45);
      }
    }
    this.openings = all;
    for (const e of this.outside) e.clip = all;
  }

  /** Vertical wood planks or stone blocks drawn over the current wall area (not the windows). */
  texture(kind: 'planks' | 'stone' | 'panels', color: string, alpha = 0.25) {
    const c = this.c;
    c.save();
    if (this.openings) {
      const p = new Path2D();
      p.rect(0, 0, this.w, this.h);
      p.addPath(this.openings);
      c.clip(p, 'evenodd');
    }
    c.globalAlpha = alpha;
    c.strokeStyle = color;
    c.lineWidth = Math.max(1, this.S / 500);
    if (kind === 'planks') {
      for (let x = 0; x < 1; x += 0.045) {
        c.beginPath();
        c.moveTo(this.X(x), 0);
        c.lineTo(this.X(x), this.h);
        c.stroke();
      }
    } else if (kind === 'panels') {
      for (let x = 0; x < 1; x += 0.12) c.strokeRect(this.X(x), this.Y(0.04), this.X(0.11), this.Y(0.92));
    } else {
      const bh = 0.05;
      for (let y = 0, row = 0; y < 1; y += bh, row++) {
        c.beginPath();
        c.moveTo(0, this.Y(y));
        c.lineTo(this.w, this.Y(y));
        c.stroke();
        for (let x = row % 2 ? 0.04 : 0; x < 1; x += 0.08 + this.r() * 0.02) {
          c.beginPath();
          c.moveTo(this.X(x), this.Y(y));
          c.lineTo(this.X(x), this.Y(y + bh));
          c.stroke();
        }
      }
    }
    c.restore();
  }

  /** Light from a window falling across the room. */
  windowLight(o: Opening, color: string, dx: number, dy: number) {
    const c = this.c;
    c.save();
    c.globalAlpha = 0.18;
    c.fillStyle = color;
    c.translate(this.X(dx), this.Y(dy));
    c.transform(1, 0, -0.35, 1, 0, 0);
    c.fill(this.openingPath(o));
    c.restore();
  }

  floor(y: number, top: string, bottom: string, lines?: string) {
    this.sky([[0, top], [1, bottom]], y, 1);
    if (!lines) return;
    const c = this.c;
    c.strokeStyle = lines;
    c.lineWidth = 1;
    for (let i = -10; i <= 10; i++) {
      c.beginPath();
      c.moveTo(this.X(0.5 + i * 0.02), this.Y(y));
      c.lineTo(this.X(0.5 + i * 0.25), this.h);
      c.stroke();
    }
    for (let j = 1; j < 6; j++) {
      const yy = y + (1 - y) * Math.pow(j / 6, 1.8);
      c.beginPath();
      c.moveTo(0, this.Y(yy));
      c.lineTo(this.w, this.Y(yy));
      c.stroke();
    }
  }

  rect(x: number, y: number, w: number, h: number, color: string | CanvasGradient) {
    this.c.fillStyle = color;
    this.c.fillRect(this.X(x), this.Y(y), this.X(w), this.Y(h));
  }

  poly(pts: [number, number][], color: string | CanvasGradient) {
    const c = this.c;
    c.fillStyle = color;
    c.beginPath();
    pts.forEach(([x, y], i) => (i ? c.lineTo(this.X(x), this.Y(y)) : c.moveTo(this.X(x), this.Y(y))));
    c.closePath();
    c.fill();
  }

  /** Classical column with base and capital. */
  column(x: number, top: number, bottom: number, wid: number, color: string, shade = 'rgba(0,0,0,.25)', capital: 'doric' | 'lotus' = 'doric') {
    const W = wid;
    this.rect(x - W / 2, top + 0.03, W, bottom - top - 0.06, color);
    this.rect(x, top + 0.03, W / 2, bottom - top - 0.06, shade);
    for (let i = 1; i < 4; i++) this.rect(x - W / 2 + (W * i) / 4 - 0.001, top + 0.03, 0.002, bottom - top - 0.06, 'rgba(0,0,0,.12)');
    if (capital === 'lotus') {
      this.poly([[x - W * 0.5, top + 0.035], [x - W * 0.95, top], [x + W * 0.95, top], [x + W * 0.5, top + 0.035]], color);
    } else this.rect(x - W * 0.75, top, W * 1.5, 0.03, color);
    this.rect(x - W * 0.7, bottom - 0.03, W * 1.4, 0.03, color);
  }

  /** Simple building block with lit windows (some flicker on and off). */
  city(baseY: number, n: number, hMin: number, hMax: number, color: string, lit: string, litFrac = 0.35, x0 = 0, x1 = 1) {
    const wins: { x: number; y: number; w: number; h: number; on: boolean; p: number }[] = [];
    let x = x0;
    while (x < x1) {
      const bw = this.rand(0.025, 0.07);
      const bh = this.rand(hMin, hMax);
      this.rect(x, baseY - bh, bw, bh + 0.002, color);
      if (this.r() < 0.3) this.rect(x + bw * 0.4, baseY - bh - 0.02, bw * 0.08, 0.02, color);
      const cols = Math.max(2, Math.round(bw / 0.009));
      const rows = Math.max(3, Math.round(bh / 0.018));
      for (let i = 0; i < cols; i++)
        for (let j = 0; j < rows - 1; j++) {
          const wx = x + bw * ((i + 0.3) / cols);
          const wy = baseY - bh + bh * ((j + 0.5) / rows);
          const on = this.r() < litFrac;
          if (on) this.rect(wx, wy, (bw / cols) * 0.45, (bh / rows) * 0.4, lit);
          if (this.r() < 0.03) wins.push({ x: wx, y: wy, w: (bw / cols) * 0.45, h: (bh / rows) * 0.4, on, p: this.r() * 40 });
        }
      x += bw + this.rand(0, 0.006);
    }
    this.fx({
      draw: (c, t) => {
        for (const wn of wins) {
          const on = Math.sin(t * 0.07 + wn.p) > 0;
          c.fillStyle = on ? lit : color;
          c.fillRect(this.X(wn.x), this.Y(wn.y), this.X(wn.w), this.Y(wn.h));
        }
      },
    });
  }

  /** Low houses for distant towns. */
  houses(baseY: number | ((x: number) => number), n: number, size: number, wall: string, roof: string, x0 = 0, x1 = 1, lit?: string) {
    for (let i = 0; i < n; i++) {
      const x = this.rand(x0, x1);
      const b = typeof baseY === 'number' ? baseY + this.rand(-0.02, 0.02) : baseY(x) + 0.005;
      const s = size * this.rand(0.7, 1.3);
      this.rect(x, b - s * 0.7, s, s * 0.7, wall);
      this.poly([[x - s * 0.1, b - s * 0.7], [x + s / 2, b - s * 1.15], [x + s * 1.1, b - s * 0.7]], roof);
      if (lit && this.r() < 0.6) this.rect(x + s * 0.35, b - s * 0.45, s * 0.25, s * 0.22, lit);
    }
  }

  /** Curved East Asian roof. */
  roof(x: number, y: number, w: number, h: number, color: string) {
    const c = this.c;
    c.fillStyle = color;
    c.beginPath();
    c.moveTo(this.X(x - w * 0.6), this.Y(y + h * 0.15));
    c.quadraticCurveTo(this.X(x - w * 0.35), this.Y(y + h * 0.55), this.X(x - w * 0.18), this.Y(y - h * 0.4));
    c.lineTo(this.X(x + w * 0.18), this.Y(y - h * 0.4));
    c.quadraticCurveTo(this.X(x + w * 0.35), this.Y(y + h * 0.55), this.X(x + w * 0.6), this.Y(y + h * 0.15));
    c.lineTo(this.X(x + w * 0.45), this.Y(y + h * 0.45));
    c.lineTo(this.X(x - w * 0.45), this.Y(y + h * 0.45));
    c.closePath();
    c.fill();
  }

  pagoda(x: number, base: number, w: number, tiers: number, body: string, roofColor: string) {
    const th = w * 0.55;
    for (let i = 0; i < tiers; i++) {
      const ww = w * (1 - i * 0.14);
      const y = base - th * (i + 1);
      this.rect(x - ww * 0.32, y + th * 0.3, ww * 0.64, th * 0.7, body);
      this.roof(x, y + th * 0.1, ww, th * 0.5, roofColor);
    }
    this.rect(x - 0.002, base - th * (tiers + 0.9), 0.004, th * 0.6, roofColor);
  }

  dome(x: number, base: number, r: number, color: string, drum = 0.6) {
    const c = this.c;
    const R = r * this.w;
    this.rect(x - r, base - r * drum * (this.w / this.h), r * 2, r * drum * (this.w / this.h), color);
    c.fillStyle = color;
    c.beginPath();
    c.ellipse(this.X(x), this.Y(base) - R * drum, R, R * 1.05, 0, Math.PI, 0);
    c.fill();
  }

  pyramid(x: number, base: number, size: number, light: string, dark: string) {
    const s = size;
    const hgt = s * 0.62 * (this.w / this.h);
    this.poly([[x - s / 2, base], [x, base - hgt], [x, base]], light);
    this.poly([[x, base], [x, base - hgt], [x + s / 2, base]], dark);
  }

  /** Bookshelf or scroll rack with colored spines. */
  shelves(x: number, y: number, w: number, h: number, wood: string, colors: string[], scrolls = false) {
    this.rect(x, y, w, h, wood);
    const rows = Math.max(3, Math.round(h / 0.11));
    const rh = h / rows;
    for (let j = 0; j < rows; j++) {
      const yy = y + j * rh;
      this.rect(x + 0.005, yy + rh * 0.12, w - 0.01, rh * 0.8, 'rgba(0,0,0,.45)');
      let xx = x + 0.008;
      while (xx < x + w - 0.012) {
        const bw = scrolls ? 0.016 : this.rand(0.006, 0.013);
        const col = colors[Math.floor(this.r() * colors.length)];
        if (scrolls) {
          this.c.fillStyle = col;
          for (let k = 0; k < 3; k++) {
            this.c.beginPath();
            this.c.arc(this.X(xx + bw / 2), this.Y(yy + rh * (0.3 + k * 0.22)), (bw / 2.3) * this.w, 0, Math.PI * 2);
            this.c.fill();
          }
        } else this.rect(xx, yy + rh * (0.2 + this.r() * 0.15), bw * 0.9, rh * (0.7 - this.r() * 0.15), col);
        xx += bw;
      }
    }
  }

  /** Vignette to focus the eye and keep overlaid text readable. */
  vignette(strength = 0.45) {
    const c = this.c;
    const g = c.createRadialGradient(this.w / 2, this.h / 2, this.S * 0.3, this.w / 2, this.h / 2, Math.max(this.w, this.h) * 0.75);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, `rgba(0,0,0,${strength})`);
    c.fillStyle = g;
    c.fillRect(0, 0, this.w, this.h);
  }
}
