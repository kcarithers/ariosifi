// The map's live field: every playable track is a crisp dot, colored by its station. It moves with the
// music: the playing track sends out a pulse on every beat (Ripple) or a sonar sweep turns around it
// (Sonar), lighting the dots it passes. Dashed lines flow from the playing track to the next few picks.
// Still under reduced motion; paused while off screen.

import { inRegion, type MapPoint } from '../flow/map';

export type FieldStyle = 'ripple' | 'sonar';
export const FIELD_STYLES: FieldStyle[] = ['ripple', 'sonar'];

export interface FieldPoint extends MapPoint {
  /** Light this dot up (the chosen station's tracks) while the rest dim. */
  hi?: boolean;
  /** CSS color, normally the station's. */
  color?: string;
}

interface Dot {
  x: number;
  y: number;
  color: string;
  inside: boolean;
  hi: boolean;
  hit: number; // last time (s) a sweep lit it
}

export class StarSky {
  private dots: Dot[] = [];
  private region: MapPoint[] | null = null;
  private highlight = false;
  private raf = 0;
  private last = 0;
  private visible = false;
  private w = 0;
  private h = 0;
  private reduced = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  private pulse: { at: MapPoint | null; bpm: number; playing: boolean } = { at: null, bpm: 90, playing: false };
  private next: MapPoint[] = [];
  private target: MapPoint | null = null;
  private sweepPrev = 0;
  count = 0;

  constructor(
    private canvas: HTMLCanvasElement,
    private opts: { style?: FieldStyle; small?: boolean } = {},
  ) {
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => this.resize()).observe(canvas);
    if (typeof IntersectionObserver !== 'undefined')
      new IntersectionObserver((es) => {
        this.visible = es.some((e) => e.isIntersecting);
        this.resize();
        this.loop();
      }).observe(canvas);
    canvas.dataset.style = this.style;
  }

  get style(): FieldStyle {
    return this.opts.style ?? 'ripple';
  }

  setStyle(s: FieldStyle) {
    this.opts.style = s;
    this.canvas.dataset.style = s;
    this.redraw();
  }

  setPoints(points: FieldPoint[]) {
    this.highlight = points.some((p) => p.hi);
    this.dots = points.map((p) => ({ x: p.attention, y: 1 - p.energy, color: p.color ?? '#dfe6ff', inside: false, hi: !!p.hi, hit: -10 }));
    this.count = this.dots.length;
    this.canvas.dataset.stars = String(this.count);
    this.markInside();
    this.redraw();
  }

  setRegion(poly: MapPoint[] | null) {
    this.region = poly;
    this.markInside();
    this.redraw();
  }

  /** What is playing: where it sits, its tempo (unknown = 90 BPM) and whether audio is running. */
  setPulse(at: MapPoint | null, bpm: number | null, playing: boolean) {
    const p = this.pulse;
    const nb = Math.min(180, Math.max(50, bpm || 90));
    if (p.at?.attention === at?.attention && p.at?.energy === at?.energy && p.bpm === nb && p.playing === playing) return;
    this.pulse = { at, bpm: nb, playing };
    this.canvas.dataset.playing = String(playing);
    this.redraw();
  }

  /** The next few tracks the radio would pick, drawn as flowing lines from the playing track. */
  setNext(points: MapPoint[]) {
    this.next = points.slice(0, 3);
  }

  setTarget(p: MapPoint | null) {
    this.target = p;
  }

  private markInside() {
    const poly = this.region;
    for (const d of this.dots) d.inside = !!poly && inRegion({ attention: d.x, energy: 1 - d.y }, poly);
  }

  private redraw() {
    this.draw(performance.now());
  }

  private resize() {
    const r = this.canvas.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    this.w = r.width;
    this.h = r.height;
    this.canvas.width = Math.round(r.width * dpr);
    this.canvas.height = Math.round(r.height * dpr);
    this.canvas.getContext('2d')!.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.redraw();
  }

  private loop = () => {
    cancelAnimationFrame(this.raf);
    if (!this.visible || this.reduced || !this.canvas.isConnected) return;
    this.raf = requestAnimationFrame((t) => {
      if (t - this.last > 30) {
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
    const sec = t / 1000;
    const small = !!this.opts.small;
    const base = (small ? 1.9 : 2.6) * Math.max(0.85, Math.min(1.3, w / 620));
    g.clearRect(0, 0, w, h);

    const { at, bpm, playing } = this.pulse;
    const center = at ?? this.target ?? { attention: 0.5, energy: 0.5 };
    const cx = center.attention * w;
    const cy = (1 - center.energy) * h;
    const beat = 60 / (playing ? bpm : 40); // idle: a slow breath
    const reach = Math.hypot(Math.max(cx, w - cx), Math.max(cy, h - cy));
    const motion = !this.reduced;

    // --- the moving part ---
    let boostOf: (d: Dot, px: number, py: number) => number = () => 0;
    if (motion && this.style === 'ripple') {
      // A ring leaves the playing track on every beat and crosses the map in two beats.
      const speed = reach / (2 * beat);
      const phase = sec / beat;
      const rings: number[] = [];
      for (let k = 0; k < 3; k++) rings.push(((phase % 1) + k) * beat * speed);
      const width = Math.max(10, w * 0.035);
      g.lineWidth = 1;
      for (const r of rings) {
        const a = Math.max(0, 1 - r / reach) * (playing ? 0.35 : 0.15);
        if (a <= 0) continue;
        g.strokeStyle = `rgba(214, 228, 255, ${a})`;
        g.beginPath();
        g.arc(cx, cy, r, 0, 6.2832);
        g.stroke();
      }
      boostOf = (_d, px, py) => {
        const dist = Math.hypot(px - cx, py - cy);
        let b = 0;
        for (const r of rings) b = Math.max(b, Math.exp(-((dist - r) ** 2) / (width * width)) * Math.max(0, 1 - r / reach));
        return b * (playing ? 1 : 0.5);
      };
    } else if (motion && this.style === 'sonar') {
      // One turn every four beats; dots flash as the sweep passes and fade over a second.
      const turn = 4 * beat;
      const ang = ((sec / turn) % 1) * 6.2832;
      const prev = this.sweepPrev;
      this.sweepPrev = ang;
      const passed = (a: number) => (prev <= ang ? a > prev && a <= ang : a > prev || a <= ang);
      const tail = 0.9;
      for (let i = 0; i < 18; i++) {
        const a0 = ang - (tail * (i + 1)) / 18;
        const a1 = ang - (tail * i) / 18;
        g.fillStyle = `rgba(150, 220, 200, ${(playing ? 0.14 : 0.07) * (1 - i / 18)})`;
        g.beginPath();
        g.moveTo(cx, cy);
        g.arc(cx, cy, reach, a0, a1);
        g.closePath();
        g.fill();
      }
      g.strokeStyle = `rgba(170, 240, 215, ${playing ? 0.75 : 0.35})`;
      g.lineWidth = 1.2;
      g.beginPath();
      g.moveTo(cx, cy);
      g.lineTo(cx + Math.cos(ang) * reach, cy + Math.sin(ang) * reach);
      g.stroke();
      g.lineWidth = 1;
      g.strokeStyle = 'rgba(170, 240, 215, 0.09)';
      for (let k = 1; k <= 3; k++) {
        g.beginPath();
        g.arc(cx, cy, (reach * k) / 3.2, 0, 6.2832);
        g.stroke();
      }
      boostOf = (d, px, py) => {
        let a = Math.atan2(py - cy, px - cx);
        if (a < 0) a += 6.2832;
        if (passed(a)) d.hit = sec;
        return Math.exp(-(sec - d.hit) / 1.1) * (playing ? 1 : 0.6);
      };
    }

    // --- flowing lines to the next picks ---
    if (at && this.next.length) {
      g.save();
      g.setLineDash([4, 5]);
      g.lineDashOffset = motion ? -sec * 14 : 0;
      g.lineWidth = 1.2;
      this.next.forEach((n, i) => {
        g.strokeStyle = `rgba(255, 255, 255, ${0.55 - i * 0.15})`;
        g.beginPath();
        g.moveTo(cx, cy);
        g.lineTo(n.attention * w, (1 - n.energy) * h);
        g.stroke();
      });
      g.restore();
    }

    // --- the dots ---
    const focus = !!this.region;
    for (const d of this.dots) {
      const px = d.x * w;
      const py = d.y * h;
      const lit = focus ? d.inside : this.highlight ? d.hi : null;
      const boost = boostOf(d, px, py);
      let a = 0.72 + 0.28 * boost;
      let r = base * (1 + 0.55 * boost);
      if (lit === true) r *= 1.15;
      else if (lit === false) {
        a *= 0.25;
        r *= 0.85;
      }
      g.globalAlpha = a;
      g.fillStyle = d.color;
      g.beginPath();
      g.arc(px, py, r, 0, 6.2832);
      g.fill();
      if (boost > 0.35 && lit !== false) {
        g.globalAlpha = (boost - 0.35) * 0.9;
        g.strokeStyle = d.color;
        g.lineWidth = 1;
        g.beginPath();
        g.arc(px, py, r + 3, 0, 6.2832);
        g.stroke();
      }
    }
    g.globalAlpha = 1;
  }
}
