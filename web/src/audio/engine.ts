// Ariosifi web audio engine: layer-continuity spike (AU-01, AU-02, AU-04).
//
// Graph:
//   music voice A ─┐                                  ┌─ limiter ─ master ─ destination
//   music voice B ─┴─ musicBus ─ modeMusic ─┐         │
//   layer 0..3 (user gain → mute gain) ─ ambientBus ─ modeAmbient ─┘
//
// Ownership rules that keep the five states independent:
//   voice gains     are touched only by transitions
//   layer userGain  only by the layer's volume slider
//   layer muteGain  only by mute/solo (so user gain survives a mute)
//   bus gains       only by the quick mixer
//   mode gains      only by Music / Soundscapes / Fusion
//   master          only by master volume
// Nothing in the music path ever starts, stops or reconnects an ambient source, and vice versa.

import type { AmbientAsset, Track, Tier } from '../catalog';
import { equalPowerCurves, healLoopSeam, rampParam, sliderToGain } from './curves';
import { CROSSFADE_SEC, LAYER_CAP, MAX_LAYERS, SKIP_FADE_SEC, type EngineEvents, type EngineSnapshot, type Mode, type PlaybackEngine, type PlaybackPosition } from './contract';
export { LAYER_CAP, MAX_LAYERS, type EngineEvents, type EngineSnapshot, type Mode };
import workletUrl from './worklets.js?url';


interface Voice {
  el: HTMLAudioElement;
  node: MediaElementAudioSourceNode | null;
  gain: GainNode;
  track: Track | null;
}

interface Layer {
  asset: AmbientAsset;
  node: AudioBufferSourceNode | AudioWorkletNode;
  userGain: GainNode;
  muteGain: GainNode;
  gainPos: number;
  muted: boolean;
  startedAt: number;
  startCount: number;
}


export class AudioEngine implements PlaybackEngine {
  readonly ctx: AudioContext;
  readonly master: GainNode;
  readonly limiter: DynamicsCompressorNode;
  readonly musicBus: GainNode;
  readonly ambientBus: GainNode;
  private modeMusic: GainNode;
  private modeAmbient: GainNode;
  meter: AudioWorkletNode | null = null;
  /** Music-only and full-mix analysers for visualizers (no audible output). */
  readonly musicAnalyser: AnalyserNode;
  readonly mixAnalyser: AnalyserNode;
  lowBandwidth = false;
  /**
   * Play songs straight from their <audio> elements instead of through Web Audio. Chrome on Android
   * stutters (a "skipping CD" sound) when a long song is routed through createMediaElementSource, so
   * there the elements play natively and fades/volumes are applied to element.volume from the same
   * gain values. Ambient sounds still use Web Audio. Override with ?music=direct or ?music=graph.
   */
  readonly directMusic: boolean;
  private volTimer: ReturnType<typeof setInterval> | null = null;
  private probeSink: GainNode | null = null;

  private voices: Voice[] = [];
  private active = 0;
  private transitioning = false;
  private queued: { track: Track; fade: number } | null = null;
  private layers: (Layer | null)[] = new Array(MAX_LAYERS).fill(null);
  private buffers = new Map<string, Promise<AudioBuffer>>();
  private watch: ReturnType<typeof setInterval> | null = null;
  private userPaused = false;

  mode: Mode = 'fusion';
  tier: Tier = 'free';
  crossfadeSec = CROSSFADE_SEC;
  skipFadeSec = SKIP_FADE_SEC;
  loadTimeoutMs = 10000;
  transitions = 0;
  failedLoads = 0;
  stalls = 0;
  /** Asked for the next track at a safe boundary. Reads the latest Map target when called. */
  nextProvider: (() => Track | null) | null = null;
  skipping = false;

  private constructor(ctx: AudioContext, private events: EngineEvents) {
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.limiter = ctx.createDynamicsCompressor();
    // Protective limiter: only touches peaks near full scale when every layer and a crossfade stack up.
    this.limiter.threshold.value = -3;
    this.limiter.knee.value = 0;
    this.limiter.ratio.value = 20;
    this.limiter.attack.value = 0.003;
    this.limiter.release.value = 0.25;
    this.musicBus = ctx.createGain();
    this.ambientBus = ctx.createGain();
    this.modeMusic = ctx.createGain();
    this.modeAmbient = ctx.createGain();
    // Headroom: music voices sum to ~unity in an equal-power fade; four beds sum well under it.
    this.musicBus.gain.value = sliderToGain(0.85);
    this.ambientBus.gain.value = sliderToGain(0.75);
    this.master.gain.value = sliderToGain(0.9);
    this.musicBus.connect(this.modeMusic).connect(this.limiter);
    this.ambientBus.connect(this.modeAmbient).connect(this.limiter);
    this.limiter.connect(this.master).connect(ctx.destination);
    // Visualizer taps. Music is read before the user's music volume and mode gains, so the picture
    // doesn't vanish when the music is turned down; the mix tap is used in Soundscapes mode.
    const mkAnalyser = () => {
      const a = ctx.createAnalyser();
      a.fftSize = 2048;
      a.smoothingTimeConstant = 0.8;
      return a;
    };
    this.musicAnalyser = mkAnalyser();
    this.mixAnalyser = mkAnalyser();
    const sink = ctx.createGain();
    sink.gain.value = 0; // keeps the analysers pulled on every browser without adding sound
    this.musicBus.connect(this.musicAnalyser).connect(sink);
    this.limiter.connect(this.mixAnalyser).connect(sink);
    sink.connect(ctx.destination);
    this.directMusic = wantsDirectMusic();
    for (let i = 0; i < 2; i++) this.voices.push(this.makeVoice());
    if (this.directMusic) this.volTimer = setInterval(() => this.applyElementVolumes(), 40);
    ctx.addEventListener('statechange', () => {
      if (ctx.state !== 'running' && !this.userPaused)
        this.events.onStatus?.('Audio was paused by the browser or system. Press Play to resume.', 'warn');
    });
  }

  /**
   * Call straight from the Play tap. Everything before the first await runs inside the gesture, which
   * iOS/iPadOS Safari needs to allow sound: create and resume the context, and unlock both voices.
   */
  static async create(events: EngineEvents = {}): Promise<AudioEngine> {
    // iOS/iPadOS Safari routes Web Audio as "ambient" by default, which the ring/silent switch mutes.
    const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
    if (session) session.type = 'playback';
    // No fixed sampleRate: Safari can stay silent when it differs from the hardware rate.
    const ctx = new AudioContext({ latencyHint: 'playback' });
    void ctx.resume().catch(() => undefined);
    const e = new AudioEngine(ctx, events);
    e.unlockVoices();
    await ctx.audioWorklet.addModule(workletUrl);
    e.meter = new AudioWorkletNode(ctx, 'ariosifi-meter', { numberOfInputs: 1, numberOfOutputs: 0 });
    e.master.connect(e.meter);
    e.watch = setInterval(() => e.tick(), 200);
    e.setupMediaSession();
    return e;
  }

  // ---------- music bus ----------

  private makeVoice(): Voice {
    const el = new Audio();
    el.preload = 'auto';
    el.crossOrigin = 'anonymous';
    const gain = this.ctx.createGain();
    gain.gain.value = 0;
    let node: MediaElementAudioSourceNode | null = null;
    if (this.directMusic) {
      // The gain node carries no music, only the scheduled fade. A constant 1 runs through it into a muted
      // sink so the browser keeps computing the fade, and element.volume follows gain.value.
      el.volume = 0;
      if (!this.probeSink) {
        this.probeSink = this.ctx.createGain();
        this.probeSink.gain.value = 0;
        this.probeSink.connect(this.ctx.destination);
      }
      const one = this.ctx.createConstantSource();
      one.connect(gain).connect(this.probeSink);
      one.start();
    } else {
      node = this.ctx.createMediaElementSource(el);
      node.connect(gain).connect(this.musicBus);
    }
    const voice: Voice = { el, node, gain, track: null };
    const isActive = () => this.voices[this.active] === voice && voice.track != null;
    el.addEventListener('waiting', () => {
      if (!el.paused) this.stalls++;
      if (isActive() && !this.userPaused) this.events.onBuffering?.(true);
    });
    el.addEventListener('playing', () => {
      if (isActive()) this.events.onBuffering?.(false);
    });
    return voice;
  }

  /**
   * Play a moment of silence on each voice inside the user's tap. Safari then lets these elements
   * play later, after loading, without another tap.
   */
  private unlockVoices() {
    const url = URL.createObjectURL(silentWav());
    for (const v of this.voices) {
      if (v.track) continue;
      v.el.src = url;
      v.el
        .play()
        .then(() => {
          if (v.el.src === url) v.el.pause();
        })
        .catch(() => undefined)
        .finally(() => {
          if (v.el.src === url) v.el.removeAttribute('src');
        });
    }
  }

  /** Direct mode: copy each voice's fade × music volume × mode × master onto its element. */
  private applyElementVolumes() {
    const bus = this.musicBus.gain.value * this.modeMusic.gain.value * this.master.gain.value;
    for (const v of this.voices) {
      const vol = Math.max(0, Math.min(1, v.gain.gain.value * bus));
      if (Math.abs(v.el.volume - vol) > 0.002) v.el.volume = vol;
    }
  }

  get current(): Track | null {
    return this.voices[this.active].track;
  }

  /** Bounded preload: resolve once the element can play through, or fail after the timeout. */
  private load(v: Voice, track: Track): Promise<void> {
    return new Promise((resolve, reject) => {
      const done = (ok: boolean, why?: string) => {
        clearTimeout(timer);
        v.el.removeEventListener('canplaythrough', onOk);
        v.el.removeEventListener('canplay', onOk);
        v.el.removeEventListener('error', onErr);
        ok ? resolve() : reject(new Error(why));
      };
      const onOk = () => done(true);
      const onErr = () => done(false, `media error ${v.el.error?.code ?? '?'}`);
      const timer = setTimeout(() => done(false, 'load timeout'), this.lowBandwidth ? this.loadTimeoutMs * 2.5 : this.loadTimeoutMs);
      // iOS Safari often fires only 'canplay' for a paused element, never 'canplaythrough'.
      v.el.addEventListener('canplaythrough', onOk);
      v.el.addEventListener('canplay', onOk);
      v.el.addEventListener('error', onErr);
      v.track = track;
      v.el.src = this.lowBandwidth && track.urlLow ? track.urlLow : track.url;
      v.el.load();
    });
  }

  /**
   * Crossfade to `track` on the idle voice. One transition at a time: a request during a transition
   * replaces any earlier queued one (latest wins) and runs when the current fade ends.
   */
  async transitionTo(track: Track, fade = this.crossfadeSec): Promise<'done' | 'queued' | 'failed'> {
    if (this.transitioning) {
      this.queued = { track, fade };
      return 'queued';
    }
    this.transitioning = true;
    const outIdx = this.active;
    const out = this.voices[outIdx];
    const inc = this.voices[1 - outIdx];
    try {
      await this.load(inc, track);
      inc.gain.gain.cancelScheduledValues(this.ctx.currentTime);
      inc.gain.gain.setValueAtTime(0, this.ctx.currentTime);
      if (!this.userPaused) await inc.el.play();
    } catch (err) {
      this.failedLoads++;
      inc.track = null;
      inc.el.removeAttribute('src');
      this.transitioning = false;
      if (this.events.onLoadFailed) this.events.onLoadFailed(track, (err as Error)?.message ?? 'error');
      else this.events.onStatus?.(`Couldn't load "${track.title}". Still playing what you had.`, 'warn');
      this.runQueued();
      return 'failed';
    }
    const now = this.ctx.currentTime + 0.02;
    const hasOut = out.track != null && !out.el.paused;
    const f = hasOut ? fade : Math.min(fade, 1.0);
    const { fadeIn, fadeOut } = equalPowerCurves(64);
    inc.gain.gain.setValueCurveAtTime(fadeIn, now, f);
    if (hasOut) {
      out.gain.gain.cancelScheduledValues(now);
      out.gain.gain.setValueAtTime(out.gain.gain.value, now);
      out.gain.gain.setValueCurveAtTime(fadeOut.map((x) => x * out.gain.gain.value), now, f);
    }
    this.active = 1 - outIdx;
    this.transitions++;
    this.events.onTrackChange?.(track);
    this.updateMediaSession(track);
    await new Promise((r) => setTimeout(r, f * 1000 + 60));
    if (hasOut) {
      out.el.pause();
      out.el.removeAttribute('src');
      out.el.load();
      out.track = null;
      out.gain.gain.cancelScheduledValues(this.ctx.currentTime);
      out.gain.gain.setValueAtTime(0, this.ctx.currentTime);
    }
    this.transitioning = false;
    this.runQueued();
    return 'done';
  }

  private runQueued() {
    const q = this.queued;
    this.queued = null;
    if (q) void this.transitionTo(q.track, q.fade);
  }

  /** Skip now with a short crossfade, using the latest target. */
  skip(): void {
    this.skipping = true; // tells the provider this is a person asking to move on, not the track ending
    const next = this.nextProvider?.();
    this.skipping = false;
    if (next) void this.transitionTo(next, this.skipFadeSec);
  }

  position(): PlaybackPosition {
    const v = this.voices[this.active];
    if (!v.track) return { time: 0, duration: 0 };
    const d = v.el.duration;
    return { time: v.el.currentTime || 0, duration: Number.isFinite(d) && d > 0 ? d : v.track.durationSec ?? 0 };
  }

  /** Jump within the current track. Clamped short of the end so auto-advance still crossfades. */
  seek(sec: number): void {
    const v = this.voices[this.active];
    if (!v.track) return;
    const { duration } = this.position();
    v.el.currentTime = Math.max(0, duration ? Math.min(sec, duration - 0.5) : sec);
  }

  stopMusic(): void {
    for (const v of this.voices) {
      rampParam(this.ctx, v.gain.gain, 0, 0.6);
      const el = v.el;
      setTimeout(() => {
        el.pause();
        el.removeAttribute('src');
        el.load();
      }, 700);
      v.track = null;
    }
    this.events.onTrackChange?.(null);
  }

  /** Auto-advance near the end of a track (safe boundary). Runs on a timer, backed up by 'ended'. */
  private tick() {
    const v = this.voices[this.active];
    if (this.transitioning || this.userPaused || !v.track || v.el.paused) return;
    const left = v.el.duration - v.el.currentTime;
    if (Number.isFinite(left) && left <= this.crossfadeSec + 0.3) {
      const next = this.nextProvider?.();
      if (next) void this.transitionTo(next);
    }
  }

  // ---------- ambient bus ----------

  get layerCap(): number {
    return LAYER_CAP[this.tier];
  }

  decode(asset: Extract<AmbientAsset, { kind: 'loop' }>): Promise<AudioBuffer> {
    let p = this.buffers.get(asset.id);
    if (!p) {
      p = fetch(asset.url)
        .then((r) => {
          if (!r.ok) throw new Error(`${r.status}`);
          return r.arrayBuffer();
        })
        .then((b) => this.ctx.decodeAudioData(b))
        .then((buf) => healLoopSeam(buf, asset.loopStart, asset.loopEnd));
      p.catch(() => this.buffers.delete(asset.id));
      this.buffers.set(asset.id, p);
    }
    return p;
  }

  /** Put `asset` in `slot`, replacing what is there. Other slots and music are untouched. */
  async setLayer(slot: number, asset: AmbientAsset, gainPos = 0.5): Promise<boolean> {
    if (slot >= this.layerCap) {
      this.events.onStatus?.(`Your plan includes ${this.layerCap} background layer${this.layerCap > 1 ? 's' : ''}.`, 'info');
      return false;
    }
    let node: AudioBufferSourceNode | AudioWorkletNode;
    try {
      if (asset.kind === 'loop') {
        const buf = await this.decode(asset);
        const src = this.ctx.createBufferSource();
        src.buffer = buf;
        src.loop = true;
        src.loopStart = asset.loopStart;
        src.loopEnd = asset.loopEnd;
        node = src;
      } else {
        node = new AudioWorkletNode(this.ctx, 'ariosifi-noise', {
          numberOfInputs: 0,
          outputChannelCount: [2],
          processorOptions: { color: asset.color },
        });
      }
    } catch {
      this.events.onStatus?.(`Couldn't load ${asset.title}. Other sounds keep playing.`, 'warn');
      return false;
    }
    const prev = this.layers[slot];
    const userGain = this.ctx.createGain();
    const muteGain = this.ctx.createGain();
    userGain.gain.value = 0;
    muteGain.gain.value = prev?.muted ? 0 : 1;
    node.connect(userGain).connect(muteGain).connect(this.ambientBus);
    const at = this.ctx.currentTime;
    if (node instanceof AudioBufferSourceNode) node.start(at, asset.kind === 'loop' ? asset.loopStart : 0);
    rampParam(this.ctx, userGain.gain, sliderToGain(gainPos), 1.5);
    const layer: Layer = {
      asset,
      node,
      userGain,
      muteGain,
      gainPos,
      muted: prev?.muted ?? false,
      startedAt: at,
      startCount: (prev?.startCount ?? 0) + 1,
    };
    this.layers[slot] = layer;
    if (prev) this.retire(prev);
    return true;
  }

  private retire(l: Layer) {
    rampParam(this.ctx, l.userGain.gain, 0, 1.2);
    setTimeout(() => {
      if (l.node instanceof AudioBufferSourceNode) l.node.stop();
      l.node.disconnect();
      l.muteGain.disconnect();
    }, 1400);
  }

  clearLayer(slot: number): void {
    const l = this.layers[slot];
    if (!l) return;
    this.layers[slot] = null;
    this.retire(l);
  }

  setLayerGain(slot: number, pos: number): void {
    const l = this.layers[slot];
    if (!l) return;
    l.gainPos = pos;
    rampParam(this.ctx, l.userGain.gain, sliderToGain(pos), 0.08);
  }

  setLayerMute(slot: number, muted: boolean): void {
    const l = this.layers[slot];
    if (!l) return;
    l.muted = muted;
    rampParam(this.ctx, l.muteGain.gain, muted || slot >= this.layerCap ? 0 : 1, 0.12);
  }

  // ---------- global controls ----------

  setMaster(pos: number) {
    rampParam(this.ctx, this.master.gain, sliderToGain(pos));
  }
  setMusicVolume(pos: number) {
    rampParam(this.ctx, this.musicBus.gain, sliderToGain(pos));
  }
  setAmbientVolume(pos: number) {
    rampParam(this.ctx, this.ambientBus.gain, sliderToGain(pos));
  }

  setMode(mode: Mode) {
    this.mode = mode;
    rampParam(this.ctx, this.modeMusic.gain, mode === 'soundscapes' ? 0 : 1, 0.8);
    rampParam(this.ctx, this.modeAmbient.gain, mode === 'music' ? 0 : 1, 0.8);
  }

  /** Downgrade keeps layer settings but silences slots beyond the cap; upgrade restores them. */
  setTier(tier: Tier) {
    this.tier = tier;
    this.layers.forEach((l, i) => {
      if (l) rampParam(this.ctx, l.muteGain.gain, l.muted || i >= this.layerCap ? 0 : 1, 0.6);
    });
  }

  get paused() {
    return this.userPaused;
  }

  async pause() {
    this.userPaused = true;
    rampParam(this.ctx, this.master.gain, 0, 0.15);
    await new Promise((r) => setTimeout(r, 170));
    for (const v of this.voices) if (v.track) v.el.pause();
    await this.ctx.suspend();
    if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'paused';
  }

  /** Must run inside a user gesture the first time (autoplay policy). */
  async resume(masterPos = 0.9) {
    this.userPaused = false;
    await this.ctx.resume();
    for (const v of this.voices) if (v.track) await v.el.play().catch(() => undefined);
    rampParam(this.ctx, this.master.gain, sliderToGain(masterPos), 0.25);
    if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'playing';
  }

  // ---------- OS integration ----------

  private setupMediaSession() {
    if (!('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    ms.setActionHandler('play', () => void this.resume());
    ms.setActionHandler('pause', () => void this.pause());
    const handlers: [MediaSessionAction, MediaSessionActionHandler][] = [
      ['nexttrack', () => this.skip()],
      ['previoustrack', () => this.events.onPrevious?.()],
      ['seekto', (d) => d.seekTime != null && this.seek(d.seekTime)],
    ];
    for (const [action, fn] of handlers) {
      try {
        ms.setActionHandler(action, fn);
      } catch {
        /* unsupported */
      }
    }
  }

  private updateMediaSession(t: Track) {
    if (!('mediaSession' in navigator)) return;
    navigator.mediaSession.metadata = new MediaMetadata({ title: t.title, artist: 'Ariosifi', album: t.station });
    navigator.mediaSession.playbackState = this.userPaused ? 'paused' : 'playing';
  }

  // ---------- inspection ----------

  snapshot(): EngineSnapshot {
    const now = this.ctx.currentTime;
    return {
      contextState: this.ctx.state as EngineSnapshot['contextState'],
      mode: this.mode,
      tier: this.tier,
      transitioning: this.transitioning,
      transitions: this.transitions,
      failedLoads: this.failedLoads,
      stalls: this.stalls,
      activeVoice: this.active,
      music: this.voices.map((v) => ({ id: v.track?.id ?? null, time: v.el.currentTime, gain: v.gain.gain.value, paused: v.el.paused })),
      layers: this.layers.map((l, i) => {
        if (!l) return null;
        let playhead = 0;
        if (l.asset.kind === 'loop') {
          const len = l.asset.loopEnd - l.asset.loopStart;
          playhead = l.asset.loopStart + ((now - l.startedAt) % len);
        } else playhead = now - l.startedAt;
        return {
          id: l.asset.id,
          playhead,
          startCount: l.startCount,
          gainPos: l.gainPos,
          muted: l.muted,
          suspendedByTier: i >= this.layerCap,
        };
      }),
    };
  }

  readSpectrum(freq: Uint8Array, wave: Uint8Array): boolean {
    if (this.directMusic && this.mode !== 'soundscapes') return false; // music isn't in the graph: visualizers follow the BPM
    const a = this.mode === 'soundscapes' ? this.mixAnalyser : this.musicAnalyser;
    a.getByteFrequencyData(freq as Uint8Array<ArrayBuffer>);
    a.getByteTimeDomainData(wave as Uint8Array<ArrayBuffer>);
    return true;
  }

  setLowBandwidth(on: boolean) {
    this.lowBandwidth = on;
  }

  readMeter(reset = false): Promise<Record<string, number>> {
    return new Promise((resolve) => {
      if (!this.meter) return resolve({});
      this.meter.port.onmessage = (e) => resolve(e.data);
      this.meter.port.postMessage('read');
      if (reset) this.meter.port.postMessage('reset');
    });
  }
}

/** 50 ms of 8 kHz mono 8-bit silence, used to unlock audio elements inside a tap. */
function silentWav(): Blob {
  const n = 400;
  const b = new DataView(new ArrayBuffer(44 + n));
  const str = (o: number, t: string) => [...t].forEach((c, i) => b.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF');
  b.setUint32(4, 36 + n, true);
  str(8, 'WAVEfmt ');
  b.setUint32(16, 16, true);
  b.setUint16(20, 1, true);
  b.setUint16(22, 1, true);
  b.setUint32(24, 8000, true);
  b.setUint32(28, 8000, true);
  b.setUint16(32, 1, true);
  b.setUint16(34, 8, true);
  str(36, 'data');
  b.setUint32(40, n, true);
  for (let i = 0; i < n; i++) b.setUint8(44 + i, 128);
  return new Blob([b.buffer], { type: 'audio/wav' });
}

/** Android browsers play songs straight from the element (see AudioEngine.directMusic). */
function wantsDirectMusic(): boolean {
  try {
    const q = new URLSearchParams(location.search).get('music');
    if (q === 'direct') return true;
    if (q === 'graph') return false;
  } catch {
    /* no location in tests */
  }
  return typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent);
}
