// Music-reactive visualizers. Each style draws one frame from the live spectrum and waveform.
// Drawing stops whenever the canvas is hidden, the page is hidden, or Audio Only mode is on, so it
// never costs battery in the background. With prefers-reduced-motion the frame rate drops and
// fast motion (trails, star streaks) is calmed.

export const VISUALIZERS = [
  { id: 'none', name: 'None' },
  { id: 'bars', name: 'Spectrum' },
  { id: 'ring', name: 'Halo' },
  { id: 'wave', name: 'Waveform' },
  { id: 'aurora', name: 'Aurora' },
  { id: 'stars', name: 'Starfield' },
] as const;
export type VisualizerId = (typeof VISUALIZERS)[number]['id'];
export const isVisualizerId = (x: unknown): x is VisualizerId => VISUALIZERS.some((v) => v.id === x);

/** Where the audio data comes from. `read` returns false when no real analysis is available. */
export interface AudioFeed {
  read(freq: Uint8Array, wave: Uint8Array): boolean;
  playing(): boolean;
  bpm(): number | null;
}

const BINS = 1024;

/** Average a band of frequency bins (log-spaced band b of n) to 0..1. */
export function band(freq: Uint8Array, b: number, n: number, lo = 2, hi = 700): number {
  const f0 = Math.floor(lo * Math.pow(hi / lo, b / n));
  const f1 = Math.max(f0 + 1, Math.floor(lo * Math.pow(hi / lo, (b + 1) / n)));
  let s = 0;
  for (let i = f0; i < f1 && i < freq.length; i++) s += freq[i];
  return s / ((f1 - f0) * 255);
}

/**
 * A stand-in spectrum that pulses at the track's tempo, for engines that can't expose audio data
 * (the native Android engine). It looks alive and in time without pretending to be exact.
 */
export function syntheticFrame(freq: Uint8Array, wave: Uint8Array, tSec: number, bpm: number | null, level: number) {
  const beat = 60 / (bpm && bpm > 30 ? bpm : 72);
  const phase = (tSec % beat) / beat;
  const pulse = Math.exp(-phase * 5);
  for (let i = 0; i < freq.length; i++) {
    const x = i / freq.length;
    const shape = Math.exp(-x * 6) * (0.55 + 0.45 * pulse) + 0.12 * Math.sin(tSec * 1.7 + i * 0.05) ** 2 * (1 - x);
    freq[i] = Math.max(0, Math.min(255, 255 * level * shape));
  }
  for (let i = 0; i < wave.length; i++) {
    const x = i / wave.length;
    wave[i] = 128 + 60 * level * (0.6 * Math.sin(x * 12 + tSec * 3) + 0.4 * pulse * Math.sin(x * 47 + tSec * 7));
  }
}

interface Star {
  x: number;
  y: number;
  z: number;
}

export class Visualizer {
  private ctx: CanvasRenderingContext2D;
  private freq = new Uint8Array(BINS);
  private wave = new Uint8Array(BINS * 2);
  private raf = 0;
  private running = false;
  private last = 0;
  private level = 0; // eased loudness 0..1
  private bass = 0;
  private stars: Star[] = [];
  private ro: ResizeObserver | null = null;
  private reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  style: VisualizerId = 'bars';
  /** Two colours the styles blend between; the scene can tint them. */
  palette: [string, string] = ['#7fb2ff', '#f0b46a'];

  constructor(
    private canvas: HTMLCanvasElement,
    private feed: AudioFeed,
  ) {
    this.ctx = canvas.getContext('2d')!;
    if (typeof ResizeObserver !== 'undefined') {
      this.ro = new ResizeObserver(() => this.resize());
      this.ro.observe(canvas);
    }
    this.resize();
  }

  setStyle(id: VisualizerId) {
    this.style = id;
    this.clear();
    if (id === 'none') this.stop();
  }

  start() {
    if (this.running || this.style === 'none') return;
    this.running = true;
    this.resize();
    const loop = (t: number) => {
      if (!this.running) return;
      this.raf = requestAnimationFrame(loop);
      if (document.hidden) return;
      const minGap = this.reduced ? 1000 / 12 : 0;
      if (t - this.last < minGap) return;
      this.last = t;
      this.frame(t / 1000);
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  get isRunning() {
    return this.running;
  }

  private resize() {
    const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(this.canvas.clientWidth * dpr));
    const h = Math.max(1, Math.round(this.canvas.clientHeight * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  }

  private clear() {
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  private frame(t: number) {
    const playing = this.feed.playing();
    const real = playing && this.feed.read(this.freq, this.wave);
    if (!real) {
      // Ease toward silence when paused; follow the tempo when there's no analysis.
      this.levelTarget = playing ? 0.7 : 0;
      this.synthLevel += (this.levelTarget - this.synthLevel) * 0.05;
      syntheticFrame(this.freq, this.wave, t, this.feed.bpm(), this.synthLevel);
    }
    let sum = 0;
    for (let i = 0; i < 256; i++) sum += this.freq[i];
    const loud = sum / (256 * 255);
    this.level += (loud - this.level) * 0.15;
    const b = band(this.freq, 0, 8);
    this.bass += (b - this.bass) * 0.3;
    const { width: w, height: h } = this.canvas;
    switch (this.style) {
      case 'bars':
        return this.drawBars(w, h);
      case 'ring':
        return this.drawRing(w, h, t);
      case 'wave':
        return this.drawWave(w, h);
      case 'aurora':
        return this.drawAurora(w, h, t);
      case 'stars':
        return this.drawStars(w, h);
    }
  }
  private levelTarget = 0;
  private synthLevel = 0;

  private gradient(x0: number, y0: number, x1: number, y1: number) {
    const g = this.ctx.createLinearGradient(x0, y0, x1, y1);
    g.addColorStop(0, this.palette[0]);
    g.addColorStop(1, this.palette[1]);
    return g;
  }

  private drawBars(w: number, h: number) {
    const c = this.ctx;
    c.clearRect(0, 0, w, h);
    const n = 48;
    const gap = w / n;
    const bw = gap * 0.62;
    const base = h * 0.78;
    c.fillStyle = this.gradient(0, 0, w, 0);
    for (let i = 0; i < n; i++) {
      const v = band(this.freq, i, n);
      const bh = Math.max(2, v * h * 0.62);
      const x = i * gap + (gap - bw) / 2;
      c.globalAlpha = 0.9;
      c.fillRect(x, base - bh, bw, bh);
      c.globalAlpha = 0.18; // soft reflection
      c.fillRect(x, base + 4, bw, bh * 0.35);
    }
    c.globalAlpha = 1;
  }

  private drawRing(w: number, h: number, t: number) {
    const c = this.ctx;
    c.clearRect(0, 0, w, h);
    const cx = w / 2;
    const cy = h / 2;
    const r0 = Math.min(w, h) * (0.18 + 0.05 * this.bass);
    const n = 96;
    c.lineWidth = Math.max(2, Math.min(w, h) / 220);
    c.strokeStyle = this.gradient(cx - r0, cy - r0, cx + r0, cy + r0);
    c.beginPath();
    for (let i = 0; i <= n; i++) {
      const k = i % n;
      // mirror so the ring is symmetrical left/right
      const v = band(this.freq, k < n / 2 ? k : n - k - 1, n / 2);
      const a = (k / n) * Math.PI * 2 - Math.PI / 2 + (this.reduced ? 0 : t * 0.05);
      const r = r0 + v * Math.min(w, h) * 0.22;
      const x = cx + Math.cos(a) * r;
      const y = cy + Math.sin(a) * r;
      if (i === 0) c.moveTo(x, y);
      else c.lineTo(x, y);
    }
    c.stroke();
    c.globalAlpha = 0.15 + 0.35 * this.bass;
    c.fillStyle = this.palette[0];
    c.beginPath();
    c.arc(cx, cy, r0 * 0.92, 0, Math.PI * 2);
    c.fill();
    c.globalAlpha = 1;
  }

  private drawWave(w: number, h: number) {
    const c = this.ctx;
    // Fading trail; reduced motion clears each frame instead.
    if (this.reduced) c.clearRect(0, 0, w, h);
    else {
      c.globalCompositeOperation = 'destination-out';
      c.fillStyle = 'rgba(0,0,0,0.18)';
      c.fillRect(0, 0, w, h);
      c.globalCompositeOperation = 'source-over';
    }
    const n = this.wave.length;
    c.lineWidth = Math.max(1.5, h / 260);
    c.strokeStyle = this.gradient(0, 0, w, 0);
    c.beginPath();
    for (let i = 0; i < n; i += 4) {
      const x = (i / (n - 1)) * w;
      const y = h / 2 + ((this.wave[i] - 128) / 128) * h * 0.38;
      if (i === 0) c.moveTo(x, y);
      else c.lineTo(x, y);
    }
    c.stroke();
  }

  private drawAurora(w: number, h: number, t: number) {
    const c = this.ctx;
    c.clearRect(0, 0, w, h);
    const speed = this.reduced ? 0.15 : 0.5;
    for (let k = 0; k < 4; k++) {
      const v = band(this.freq, k * 2 + 1, 8);
      const amp = h * (0.05 + v * 0.22);
      const yMid = h * (0.32 + k * 0.1);
      c.beginPath();
      c.moveTo(0, h);
      for (let x = 0; x <= w; x += w / 60) {
        const y = yMid + Math.sin(x / (w / (2 + k)) + t * speed * (1 + k * 0.3)) * amp + Math.sin(x / (w / 7) - t * speed * 0.7) * amp * 0.3;
        c.lineTo(x, y);
      }
      c.lineTo(w, h);
      c.closePath();
      const g = c.createLinearGradient(0, yMid - amp, 0, h);
      g.addColorStop(0, this.palette[k % 2]);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = g;
      c.globalAlpha = 0.16 + v * 0.3;
      c.fill();
    }
    c.globalAlpha = 1;
  }

  private drawStars(w: number, h: number) {
    const c = this.ctx;
    if (this.stars.length === 0) for (let i = 0; i < 220; i++) this.stars.push({ x: Math.random() * 2 - 1, y: Math.random() * 2 - 1, z: Math.random() });
    c.clearRect(0, 0, w, h);
    const speed = (this.reduced ? 0.0008 : 0.002) + this.level * (this.reduced ? 0.004 : 0.03);
    const hi = band(this.freq, 6, 8);
    const cx = w / 2;
    const cy = h / 2;
    for (const s of this.stars) {
      s.z -= speed;
      if (s.z <= 0.01) {
        s.x = Math.random() * 2 - 1;
        s.y = Math.random() * 2 - 1;
        s.z = 1;
      }
      const x = cx + (s.x / s.z) * cx * 0.6;
      const y = cy + (s.y / s.z) * cy * 0.6;
      if (x < 0 || x > w || y < 0 || y > h) continue;
      const r = Math.max(0.6, (1 - s.z) * 2.6) * (1 + hi);
      c.globalAlpha = Math.min(1, (1 - s.z) * 1.4);
      c.fillStyle = s.z < 0.3 ? this.palette[1] : this.palette[0];
      c.beginPath();
      c.arc(x, y, r, 0, Math.PI * 2);
      c.fill();
    }
    c.globalAlpha = 1;
  }
}
