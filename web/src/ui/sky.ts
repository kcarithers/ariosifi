// The map's live field: every playable track is a crisp dot, colored by its station. It moves with the
// music: the playing track sends out slow pulses (Ripple) or a sonar sweep turns around it, faster for
// livelier tracks
// (Sonar), lighting the dots it passes. Atoms draws each track as a nucleus with orbiting electrons,
// joined to its nearest neighbors in a gently drifting web that lights up as the beat travels through it. Dashed lines flow from the playing track to the next few picks.
// Still under reduced motion; paused while off screen.

import { inRegion, type MapPoint } from '../flow/map';

/**
 * Kill switch for the moving map: false draws the field only when something changes (points, track,
 * shape, look). Turning it off did not cure Kyle's skipping on Android (2026-12-11); the audio routing did.
 */
export const ANIMATE_FIELD = true;

export type FieldStyle = 'ripple' | 'sonar' | 'atoms' | 'constellation' | 'tide' | 'fireflies' | 'weave' | 'rain';
export const FIELD_STYLES: FieldStyle[] = ['ripple', 'sonar', 'atoms', 'constellation', 'tide', 'fireflies', 'weave', 'rain'];

export interface FieldPoint extends MapPoint {
  /** Light this dot up (the chosen station's tracks) while the rest dim. */
  hi?: boolean;
  /** CSS color, normally the station's. */
  color?: string;
  /** Track id: lets a dot that leaves the map (marked "not for me") fade out instead of vanishing. */
  id?: string;
  /** A favorite: twinkles now and then. */
  fav?: boolean;
  /** Instruments and moods: Weave links songs that share one. */
  tags?: string[];
}

interface Dot {
  x: number;
  y: number;
  color: string;
  inside: boolean;
  hi: boolean;
  hit: number; // last time (s) a sweep lit it
  ph: number; // per-dot phase for drift and orbits
  id?: string;
  fav: boolean;
  tags: string[];
  /** Fireflies: how far this dot has fallen into step with its station (0 own pace, 1 in sync). */
  sync: number;
}

/** Each station breathes at its own slow pace (5–9 s), all its dots together: "station tides". */
const tides = new Map<string, [number, number]>();
const tideOf = (color: string) => {
  let t = tides.get(color);
  if (!t) {
    const h = [...color].reduce((a, c) => (a * 33 + c.charCodeAt(0)) % 10007, 5) / 10007;
    tides.set(color, (t = [5 + 4 * h, h * 6.2832]));
  }
  return t;
};

const hash = (n: number) => {
  const s = Math.sin(n * 12.9898) * 43758.5453;
  return s - Math.floor(s);
};

/** Links from each dot to its nearest neighbors (up to k, within maxD), without duplicates. */
function webOf(dots: { x: number; y: number }[], k = 3, maxD = 0.085): [number, number][] {
  const seen = new Set<number>();
  const out: [number, number][] = [];
  const n = dots.length;
  for (let i = 0; i < n; i++) {
    const near: [number, number][] = [];
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const d = Math.hypot(dots[i].x - dots[j].x, (dots[i].y - dots[j].y) * 0.62);
      if (d > maxD) continue;
      near.push([d, j]);
    }
    near.sort((a, b) => a[0] - b[0]);
    for (const [, j] of near.slice(0, k)) {
      const key = i < j ? i * n + j : j * n + i;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push([i, j]);
    }
  }
  return out;
}

const hueOfTag = (t: string) => [...t].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 360, 7);

/** Weave: each song is threaded to its two nearest songs that share an instrument or mood. */
function weaveOf(dots: { x: number; y: number; tags: string[] }[], maxD = 0.22): [number, number, number][] {
  const seen = new Set<number>();
  const out: [number, number, number][] = [];
  const n = dots.length;
  for (let i = 0; i < n; i++) {
    const ti = dots[i].tags;
    if (!ti.length) continue;
    const near: [number, number, string][] = [];
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const d = Math.hypot(dots[i].x - dots[j].x, (dots[i].y - dots[j].y) * 0.62);
      if (d > maxD) continue;
      const shared = ti.find((t) => dots[j].tags.includes(t));
      if (shared) near.push([d, j, shared]);
    }
    near.sort((a, b) => a[0] - b[0]);
    for (const [, j, tag] of near.slice(0, 2)) {
      const key = i < j ? i * n + j : j * n + i;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push([i, j, Math.floor(hueOfTag(tag) / 45)]); // 8 hue buckets keep the drawing batched
    }
  }
  return out;
}

export class StarSky {
  private weave: [number, number, number][] = [];
  private dots: Dot[] = [];
  private web: [number, number][] = [];
  private region: MapPoint[] | null = null;
  private highlight = false;
  private raf = 0;
  private last = 0;
  private visible = false;
  private w = 0;
  private h = 0;
  private pad = 0;
  private reduced = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  private pulse: { at: MapPoint | null; bpm: number; playing: boolean } = { at: null, bpm: 90, playing: false };
  private next: MapPoint[] = [];
  private target: MapPoint | null = null;
  private sweepPrev = 0;
  private secPrev = 0;
  /** Songs heard before the playing one, oldest first: drawn as a fading trail. */
  private trail: MapPoint[] = [];
  /** How far through the playing song (0–1): the next pick brightens as its turn nears. */
  private progress = 0;
  private ghosts: { x: number; y: number; color: string; t0: number }[] = [];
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
    // A few dots leaving (a track marked "not for me") fade out; a whole new choice just redraws.
    const keep = new Set(points.map((p) => p.id).filter(Boolean));
    const gone = this.dots.filter((d) => d.id && !keep.has(d.id));
    if (gone.length && gone.length <= 3) {
      const t0 = performance.now() / 1000;
      for (const d of gone) this.ghosts.push({ x: d.x, y: d.y, color: d.color, t0 });
    }
    this.dots = points.map((p, i) => ({ x: p.attention, y: 1 - p.energy, color: p.color ?? '#dfe6ff', inside: false, hi: !!p.hi, hit: -10, ph: hash(i + p.attention * 31 + p.energy * 17) * 6.2832, id: p.id, fav: !!p.fav, tags: p.tags ?? [], sync: 0 }));
    this.web = webOf(this.dots);
    this.weave = weaveOf(this.dots);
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

  /** Songs heard before the playing one, oldest first. */
  setTrail(points: MapPoint[]) {
    this.trail = points.slice(-16);
  }

  setProgress(p: number) {
    this.progress = Math.max(0, Math.min(1, p || 0));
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
    // Past 2x the dots look the same and every frame costs more to fill.
    const dpr = Math.min(this.opts.small ? 1.5 : 2, window.devicePixelRatio || 1);
    // --fm-pad keeps dots off the borders: the canvas stays full size (glows reach the edge), but
    // positions map into the inset box, matching the map's .fm-frame overlay.
    const pad = Math.max(0, parseFloat(getComputedStyle(this.canvas).getPropertyValue('--fm-pad')) || 0);
    this.pad = Math.min(pad, r.width / 4, r.height / 4);
    this.w = r.width - 2 * this.pad;
    this.h = r.height - 2 * this.pad;
    this.canvas.width = Math.round(r.width * dpr);
    this.canvas.height = Math.round(r.height * dpr);
    this.canvas.getContext('2d')!.setTransform(dpr, 0, 0, dpr, this.pad * dpr, this.pad * dpr);
    this.redraw();
  }

  private loop = () => {
    cancelAnimationFrame(this.raf);
    if (!ANIMATE_FIELD || !this.visible || this.reduced || !this.canvas.isConnected) return;
    this.raf = requestAnimationFrame((t) => {
      // ~24 fps while music plays, ~8 fps for the idle breath: smooth enough, and it leaves the phone's
      // main thread free for the audio.
      if (t - this.last > (this.pulse.playing ? 40 : 120)) {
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
    g.clearRect(-this.pad, -this.pad, w + 2 * this.pad, h + 2 * this.pad);

    const { at, bpm, playing } = this.pulse;
    const center = at ?? this.target ?? { attention: 0.5, energy: 0.5 };
    const cx = center.attention * w;
    const cy = (1 - center.energy) * h;
    // Pace follows the playing track's energy, and stays slow: calm music sends a ring every ~7 s, lively
    // music every ~3 s. Nothing playing: an even slower breath.
    const energy = at ? at.energy : 0;
    const beat = playing ? 7 - 4 * energy : 9;
    const reach = Math.hypot(Math.max(cx, w - cx), Math.max(cy, h - cy));
    const motion = ANIMATE_FIELD && !this.reduced;

    // --- the moving part ---
    let boostOf: (d: Dot, px: number, py: number) => number = () => 0;
    const atoms = this.style === 'atoms';
    const weave = this.style === 'weave';
    const style = this.style;
    let bob: ((x: number, y: number) => number) | null = null; // Tide: dots float on the swell
    const dt = Math.min(0.5, Math.max(0, sec - this.secPrev));
    if (motion && (this.style === 'ripple' || atoms || weave)) {
      // A ring leaves the playing track on every beat and crosses the map in two beats. Atoms keeps the ring
      // invisible and lets it travel through the web instead.
      const speed = reach / (2 * beat);
      const phase = sec / beat;
      const rings: number[] = [];
      for (let k = 0; k < 3; k++) rings.push(((phase % 1) + k) * beat * speed);
      const width = Math.max(10, w * 0.035);
      g.lineWidth = 1;
      for (const r of atoms || weave ? [] : rings) {
        const a = Math.max(0, 1 - r / reach) * (playing ? 0.35 : 0.15);
        if (a <= 0) continue;
        g.strokeStyle = `rgba(214, 228, 255, ${a})`;
        g.beginPath();
        g.arc(cx, cy, r, 0, 6.2832);
        g.stroke();
      }
      // Rings born on beats m: radius (phase - m) * half the reach. A dot is "reached" when a ring crosses it
      // between frames, which starts its glow (the active station's dots light up, Kyle 2026-12-11).
      const L = beat * speed;
      const prevPhase = sec - this.secPrev < 0.5 ? this.secPrev / beat : phase;
      const m0 = Math.floor(phase);
      boostOf = (d, px, py) => {
        const dist = Math.hypot(px - cx, py - cy);
        for (let m = m0 - 2; m <= m0; m++) {
          const rNow = (phase - m) * L;
          const rPrev = (prevPhase - m) * L;
          if (dist > rPrev && dist <= rNow) d.hit = sec;
        }
        let b = 0;
        for (const r of rings) b = Math.max(b, Math.exp(-((dist - r) ** 2) / (width * width)) * Math.max(0, 1 - r / reach));
        return b * (playing ? 1 : 0.5);
      };
    } else if (motion && this.style === 'sonar') {
      // One turn every four beats; dots flash as the sweep passes and fade over a second.
      const turn = 3 * beat; // one sweep: ~21 s calm, ~9 s lively
      const ang = ((sec / turn) % 1) * 6.2832;
      const prev = this.sweepPrev;
      this.sweepPrev = ang;
      const passed = (a: number) => (prev <= ang ? a > prev && a <= ang : a > prev || a <= ang);
      const tail = 0.9;
      // The fading tail is one conic-gradient wedge (it was 18 separate full-size fills per frame).
      const peak = playing ? 0.14 : 0.07;
      if (typeof g.createConicGradient === 'function') {
        const grad = g.createConicGradient(ang - tail, cx, cy);
        const end = tail / 6.2832;
        grad.addColorStop(0, 'rgba(150, 220, 200, 0)');
        grad.addColorStop(end, `rgba(150, 220, 200, ${peak})`);
        grad.addColorStop(Math.min(1, end + 0.0001), 'rgba(150, 220, 200, 0)');
        g.fillStyle = grad;
      } else g.fillStyle = `rgba(150, 220, 200, ${peak / 2})`;
      g.beginPath();
      g.moveTo(cx, cy);
      g.arc(cx, cy, reach, ang - tail, ang);
      g.closePath();
      g.fill();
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

    if (motion && style === 'tide') {
      // Swells roll across the map: calm music, long slow swells; lively music, quicker and choppier.
      // A crest passing the current station's dots lights them (Kyle: the wave's impact is the current elements).
      const k = (6.2832 * 1.4) / w;
      const per = playing ? 9 - 5 * energy : 11;
      const om = 6.2832 / per;
      const A = h * (0.012 + 0.022 * (playing ? energy : 0.2));
      const chop = playing ? energy : 0.2;
      const th = (x: number, y: number, t: number) => k * x - om * t + y * 0.004;
      const crest = (v: number) => Math.floor((v - 1.5708) / 6.2832);
      const tPrev = sec - dt;
      g.lineWidth = 1;
      const lines = small ? 4 : 7;
      for (let j = 0; j < lines; j++) {
        const y0 = (h * (j + 0.5)) / lines;
        g.strokeStyle = `rgba(150, 205, 255, ${playing ? 0.16 : 0.09})`;
        g.beginPath();
        for (let x = 0; x <= w + 12; x += 12) {
          const v = th(x, y0, sec);
          const y = y0 + A * Math.sin(v) + chop * A * 0.45 * Math.sin(2.7 * v + j);
          if (x === 0) g.moveTo(x, y);
          else g.lineTo(x, y);
        }
        g.stroke();
      }
      bob = (x, y) => A * 0.7 * Math.sin(th(x, y, sec));
      boostOf = (d, x, y) => {
        const v = th(x, y, sec);
        if (crest(v) !== crest(th(x, y, tPrev))) d.hit = sec;
        return Math.max(0, Math.sin(v)) ** 6 * (playing ? 0.8 : 0.4);
      };
    } else if (motion && style === 'fireflies') {
      // Each dot blinks at its own pace; the current station's dots fall into step and pulse together,
      // then drift apart again when the song moves to another station.
      const common = sec / (playing ? 4.5 - 2 * energy : 5);
      boostOf = (d) => {
        const active = this.highlight ? d.hi : d.color === activeColor;
        d.sync += ((active ? 1 : 0) - d.sync) * Math.min(1, dt / 2.5);
        const own = sec / (3 + 3 * hash(d.ph)) + d.ph / 6.2832;
        const diff = ((((common - own) % 1) + 1.5) % 1) - 0.5;
        const p = own + diff * d.sync;
        const f = (0.5 + 0.5 * Math.cos(6.2832 * p)) ** 8;
        if (active && d.sync > 0.6 && f > 0.85) d.hit = sec;
        return f;
      };
    } else if (motion && style === 'rain') {
      // A light drizzle: each drop falls, lands and rings outward; songs it reaches light up.
      const N = Math.round((small ? 5 : 9) + 10 * (playing ? energy : 0.2));
      const cyc = 2.8;
      const maxR = Math.min(w, h) * 0.16;
      const fall = 0.3;
      const streaks = new Path2D();
      const rip: { x: number; y: number; r: number; rp: number; a: number }[] = [];
      for (let i = 0; i < N; i++) {
        const t = sec / cyc + hash(i * 7.13 + 1);
        const c = Math.floor(t);
        const f = t - c;
        const x = hash(i * 13.7 + c * 1.31) * w;
        const y = (0.06 + 0.9 * hash(i * 5.3 + c * 2.97)) * h;
        if (f < fall) {
          const yy = y - (1 - f / fall) * h * 0.22;
          streaks.moveTo(x, yy - 9);
          streaks.lineTo(x, yy);
        } else {
          const q = (f - fall) / (1 - fall);
          const r = q * maxR;
          rip.push({ x, y, r, rp: r - (dt / cyc / (1 - fall)) * maxR, a: 1 - q });
        }
      }
      g.strokeStyle = 'rgba(190, 215, 255, 0.35)';
      g.lineWidth = 1;
      g.stroke(streaks);
      for (const o of rip) {
        g.strokeStyle = `rgba(190, 215, 255, ${0.4 * o.a})`;
        g.beginPath();
        g.arc(o.x, o.y, Math.max(0.5, o.r), 0, 6.2832);
        g.stroke();
      }
      const width = Math.max(8, w * 0.025);
      boostOf = (d, x, y) => {
        let b = 0;
        for (const o of rip) {
          const dist = Math.hypot(x - o.x, y - o.y);
          if (dist > o.rp && dist <= o.r) d.hit = sec;
          b = Math.max(b, Math.exp(-((dist - o.r) ** 2) / (width * width)) * o.a);
        }
        return b;
      };
    }

    this.secPrev = sec;

    // --- the active station: the chosen one, or else the playing track's (its nearest dot's color) ---
    let activeColor: string | null = null;
    if (!this.highlight && at && !atoms) {
      let best = Infinity;
      for (const d of this.dots) {
        const e = (d.x - at.attention) ** 2 + (d.y - (1 - at.energy)) ** 2;
        if (e < best) {
          best = e;
          activeColor = d.color;
        }
      }
    }

    // --- Constellation look (its own option, Kyle 2026-12-11): your path is drawn as a constellation.
    // Songs heard are stars joined by lines that fade with age; the next picks lead on ahead as comets.
    const constellation = this.style === 'constellation';
    if (constellation && at && this.trail.length) {
      g.save();
      g.lineWidth = 1.5;
      g.lineCap = 'round';
      const pts = [...this.trail, at];
      const n0 = pts.length;
      for (let i = 0; i < n0 - 1; i++) {
        const a = (i + 1) / n0; // older = fainter
        g.strokeStyle = `rgba(255, 236, 200, ${0.1 + a * 0.5})`;
        g.beginPath();
        g.moveTo(pts[i].attention * w, (1 - pts[i].energy) * h);
        g.lineTo(pts[i + 1].attention * w, (1 - pts[i + 1].energy) * h);
        g.stroke();
      }
      for (let i = 0; i < n0 - 1; i++) {
        const a = (i + 1) / n0;
        const x = pts[i].attention * w;
        const y = (1 - pts[i].energy) * h;
        const tw = motion ? 0.75 + 0.25 * Math.sin(sec * 1.7 + i * 2.3) : 1;
        const r = (2 + a * 2.2) * tw;
        g.fillStyle = `rgba(255, 236, 200, ${(0.2 + a * 0.6) * tw})`;
        g.beginPath(); // a four-point star
        g.moveTo(x, y - r * 2);
        g.quadraticCurveTo(x, y, x + r * 2, y);
        g.quadraticCurveTo(x, y, x, y + r * 2);
        g.quadraticCurveTo(x, y, x - r * 2, y);
        g.quadraticCurveTo(x, y, x, y - r * 2);
        g.fill();
      }
      g.restore();
    }
    if (constellation && at && this.next.length) {
      g.save();
      g.setLineDash([4, 5]);
      g.lineDashOffset = motion ? -sec * 14 : 0;
      g.lineWidth = 1.2;
      let fx = cx;
      let fy = cy;
      this.next.forEach((n, i) => {
        const nx = n.attention * w;
        const ny = (1 - n.energy) * h;
        g.strokeStyle = `rgba(255, 255, 255, ${0.55 - i * 0.15})`;
        g.beginPath();
        g.moveTo(fx, fy);
        g.lineTo(nx, ny);
        g.stroke();
        fx = nx;
        fy = ny;
      });
      g.setLineDash([]);
      // Comets: the next pick brightens as the song nears its end; later picks glow more faintly.
      this.next.forEach((n, i) => {
        const nx = n.attention * w;
        const ny = (1 - n.energy) * h;
        const near = i === 0 ? 0.3 + 0.7 * this.progress : 0.25 / i;
        const pulse = motion && i === 0 ? 0.85 + 0.15 * Math.sin(sec * (2 + 4 * this.progress)) : 1;
        const rr = base * (2.2 + 2.6 * near) * pulse;
        g.globalAlpha = 0.18 * near;
        g.fillStyle = '#ffffff';
        g.beginPath();
        g.arc(nx, ny, rr * 2, 0, 6.2832);
        g.fill();
        g.globalAlpha = 0.5 + 0.5 * near;
        g.strokeStyle = '#ffffff';
        g.lineWidth = 1.3;
        g.beginPath();
        g.arc(nx, ny, rr, 0, 6.2832);
        g.stroke();
      });
      g.globalAlpha = 1;
      g.restore();
    }

    // --- positions (Atoms drift a little, so the web breathes) ---
    const drift = atoms && motion ? (small ? 1.4 : 3) : 0;
    const n = this.dots.length;
    const px = new Float32Array(n);
    const py = new Float32Array(n);
    const boost = new Float32Array(n);
    const lit: (boolean | null)[] = new Array(n);
    const glow = new Float32Array(n);
    const focus = !!this.region;
    for (let i = 0; i < n; i++) {
      const d = this.dots[i];
      if (drift) {
        // Each atom moves like its track (Kyle 2026-12-11): energy sets how fast and how far it wanders
        // (calm tracks barely sway, lively ones bustle); attention sets how busy the path is (easy listening
        // glides in smooth loops, demanding music adds a quicker, restless second motion).
        const en = 1 - d.y;
        const att = d.x;
        const sp = 0.25 + 1.6 * en;
        const amp = drift * (0.45 + 1.5 * en);
        const t2 = sec * sp;
        const jit = att * 0.55;
        px[i] = d.x * w + amp * (Math.sin(t2 * 0.7 + d.ph) + jit * Math.sin(t2 * 2.3 + d.ph * 2.1));
        py[i] = d.y * h + amp * (Math.cos(t2 * 0.55 + d.ph * 1.3) + jit * Math.cos(t2 * 1.9 + d.ph * 1.7));
      } else {
        px[i] = d.x * w;
        py[i] = d.y * h;
        if (bob) py[i] += bob(px[i], py[i]);
      }
      boost[i] = boostOf(d, px[i], py[i]);
      lit[i] = focus ? d.inside : this.highlight ? d.hi : null;
      if (motion && !atoms && lit[i] !== false) {
        const active = this.highlight ? d.hi : d.color === activeColor;
        if (active) {
          // Reached by the ring or sweep: light up and fade over ~2 s.
          glow[i] = Math.exp(-(sec - d.hit) / 1.4) * (playing ? 1 : 0.6);
          boost[i] = Math.max(boost[i], glow[i]);
        } else boost[i] *= 0.45; // the rest of the map answers more quietly
      }
    }

    // --- the web (Atoms) ---
    if (atoms && this.web.length) {
      const levels = 5;
      const paths: Path2D[] = Array.from({ length: levels }, () => new Path2D());
      for (const [a, b] of this.web) {
        if (lit[a] === false && lit[b] === false) continue;
        const e = Math.min(1, (boost[a] + boost[b]) / 2 + (lit[a] === false || lit[b] === false ? 0 : 0.0001));
        const lv = Math.min(levels - 1, Math.floor(e * levels));
        paths[lv].moveTo(px[a], py[a]);
        paths[lv].lineTo(px[b], py[b]);
      }
      g.lineWidth = small ? 0.6 : 0.9;
      for (let lv = 0; lv < levels; lv++) {
        g.strokeStyle = `rgba(205, 220, 255, ${0.1 + (lv / (levels - 1)) * 0.5})`;
        g.stroke(paths[lv]);
      }
    }

    // --- the weave: threads between songs that share an instrument or mood, swaying slowly ---
    if (weave && this.weave.length) {
      const paths: Path2D[][] = Array.from({ length: 8 }, () => [new Path2D(), new Path2D()]);
      for (const [a, b, hb] of this.weave) {
        if (lit[a] === false && lit[b] === false) continue;
        const mx = (px[a] + px[b]) / 2;
        const my = (py[a] + py[b]) / 2;
        const dx = px[b] - px[a];
        const dy = py[b] - py[a];
        const len = Math.hypot(dx, dy) || 1;
        const e = (boost[a] + boost[b]) / 2;
        const sway = (motion ? Math.sin(sec * 0.35 + this.dots[a].ph + this.dots[b].ph) : 0.5) * (small ? 4 : 9) * (1 + e);
        const p = paths[hb][e > 0.25 ? 1 : 0];
        p.moveTo(px[a], py[a]);
        p.quadraticCurveTo(mx - (dy / len) * sway, my + (dx / len) * sway, px[b], py[b]);
      }
      g.lineWidth = small ? 0.6 : 0.9;
      for (let hb = 0; hb < 8; hb++) {
        g.strokeStyle = `hsla(${hb * 45 + 20}, 70%, 72%, 0.16)`;
        g.stroke(paths[hb][0]);
        g.strokeStyle = `hsla(${hb * 45 + 20}, 80%, 78%, 0.55)`;
        g.stroke(paths[hb][1]);
      }
    }

    // --- the dots ---
    // Batched: one path per station color for the resting dots, one for all electrons, and only the dots
    // the beat is lighting are drawn one by one. Hundreds of separate fills per frame kept phones' main
    // thread busy enough to starve the audio element (heard as skipping).
    const spin = (6.2832 * (playing ? bpm : 30)) / 60 / 2; // electrons: half a turn per beat
    const R = base * 3.3;
    const orbitsOn = atoms && !small;
    const groups = new Map<string, { bright: Path2D; dim: Path2D; orbit: Path2D }>();
    const groupOf = (c: string) => {
      let gr = groups.get(c);
      if (!gr) groups.set(c, (gr = { bright: new Path2D(), dim: new Path2D(), orbit: new Path2D() }));
      return gr;
    };
    const electrons = new Path2D();
    const hot: number[] = [];
    const restBase = base * (atoms ? 0.85 : 1);
    const tideScale = (c: string) => {
      if (!motion) return 1;
      const [per, ph] = tideOf(c);
      return 1 + 0.22 * Math.sin((6.2832 * sec) / per + ph);
    };
    const tideCache = new Map<string, number>();
    let rest = restBase;
    for (let i = 0; i < n; i++) {
      const d = this.dots[i];
      const gr = groupOf(d.color);
      let ts = tideCache.get(d.color);
      if (ts === undefined) tideCache.set(d.color, (ts = tideScale(d.color)));
      rest = restBase * ts;
      const x = px[i];
      const y = py[i];
      if (boost[i] > 0.04 && lit[i] !== false) hot.push(i);
      else if (lit[i] === false) {
        const r = rest * 0.85;
        gr.dim.moveTo(x + r, y);
        gr.dim.arc(x, y, r, 0, 6.2832);
      } else {
        const r = lit[i] === true ? rest * 1.15 : rest;
        gr.bright.moveTo(x + r, y);
        gr.bright.arc(x, y, r, 0, 6.2832);
      }
      if (orbitsOn && lit[i] !== false) {
        const tilt = d.ph;
        const ct = Math.cos(tilt);
        const st = Math.sin(tilt);
        gr.orbit.moveTo(x + R * ct, y + R * st);
        gr.orbit.ellipse(x, y, R, R * 0.38, tilt, 0, 6.2832);
        const er = 1.25 + 0.6 * boost[i];
        for (const off of [0, Math.PI]) {
          const ang = (motion ? sec * spin : 0) + d.ph * 2 + off;
          const ex = Math.cos(ang) * R;
          const ey = Math.sin(ang) * R * 0.38;
          const qx = x + ex * ct - ey * st;
          const qy = y + ex * st + ey * ct;
          electrons.moveTo(qx + er, qy);
          electrons.arc(qx, qy, er, 0, 6.2832);
        }
      }
    }
    if (orbitsOn) {
      g.globalAlpha = 0.16;
      g.lineWidth = 0.8;
      for (const [c, gr] of groups) {
        g.strokeStyle = c;
        g.stroke(gr.orbit);
      }
    }
    for (const [c, gr] of groups) {
      g.fillStyle = c;
      g.globalAlpha = 0.72 * 0.25;
      g.fill(gr.dim);
      g.globalAlpha = 0.72;
      g.fill(gr.bright);
    }
    for (const i of hot) {
      const d = this.dots[i];
      const b = boost[i];
      let r = rest * (1 + 0.55 * b);
      if (lit[i] === true) r *= 1.15;
      g.globalAlpha = 0.72 + 0.28 * b;
      g.fillStyle = d.color;
      g.beginPath();
      g.arc(px[i], py[i], r, 0, 6.2832);
      g.fill();
      if (glow[i] > 0.05) {
        // The station's dots light up: a soft halo and an expanding ring in the station's color.
        const gl = glow[i];
        g.globalAlpha = gl * 0.22;
        g.beginPath();
        g.arc(px[i], py[i], r * 2.8, 0, 6.2832);
        g.fill();
        g.globalAlpha = gl * 0.85;
        g.strokeStyle = d.color;
        g.lineWidth = 1.2;
        g.beginPath();
        g.arc(px[i], py[i], r + 3 + (1 - gl) * 7, 0, 6.2832);
        g.stroke();
      } else if (orbitsOn && b > 0.1) {
        g.globalAlpha = b * 0.55;
        g.strokeStyle = d.color;
        g.lineWidth = 0.8;
        g.beginPath();
        g.ellipse(px[i], py[i], R, R * 0.38, d.ph, 0, 6.2832);
        g.stroke();
      } else if (!atoms && b > 0.35) {
        g.globalAlpha = (b - 0.35) * 0.9;
        g.strokeStyle = d.color;
        g.lineWidth = 1;
        g.beginPath();
        g.arc(px[i], py[i], r + 3, 0, 6.2832);
        g.stroke();
      }
    }
    if (orbitsOn) {
      g.globalAlpha = playing ? 0.7 : 0.55;
      g.fillStyle = '#ffffff';
      g.fill(electrons);
    }
    // --- favorites twinkle: a short four-point glint, each at its own moment (~every 6 s) ---
    if (motion) {
      g.strokeStyle = '#ffffff';
      g.lineWidth = 1.1;
      for (let i = 0; i < n; i++) {
        const d = this.dots[i];
        if (!d.fav || lit[i] === false) continue;
        const f = ((sec / 6 + d.ph / 6.2832) % 1) / 0.12;
        if (f >= 1) continue;
        const k = Math.sin(f * Math.PI);
        const L = base * (2 + 3.5 * k);
        g.globalAlpha = k * 0.9;
        g.beginPath();
        g.moveTo(px[i] - L, py[i]);
        g.lineTo(px[i] + L, py[i]);
        g.moveTo(px[i], py[i] - L);
        g.lineTo(px[i], py[i] + L);
        g.stroke();
      }
    }
    // --- "not for me" dots fade and shrink away ---
    if (this.ghosts.length) {
      const now = performance.now() / 1000;
      this.ghosts = this.ghosts.filter((gh) => now - gh.t0 < 1.8);
      for (const gh of this.ghosts) {
        const k = 1 - (now - gh.t0) / 1.8;
        g.globalAlpha = 0.8 * k;
        g.fillStyle = gh.color;
        g.beginPath();
        g.arc(gh.x * w, gh.y * h, base * (0.4 + 1.6 * k), 0, 6.2832);
        g.fill();
        g.strokeStyle = gh.color;
        g.lineWidth = 1;
        g.beginPath();
        g.arc(gh.x * w, gh.y * h, base * (1 + 5 * (1 - k)), 0, 6.2832);
        g.stroke();
      }
    }
    g.globalAlpha = 1;
  }
}
