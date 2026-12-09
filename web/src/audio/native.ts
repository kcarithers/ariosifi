// PlaybackEngine backed by the native AriosifiAudio Capacitor plugin (iOS now, Android later).
// Commands are forwarded; a cached snapshot is refreshed from native so snapshot() can stay sync.

import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import type { AmbientAsset, Tier, Track } from '../catalog';
import { LAYER_CAP, registerNativeEngine, type EngineEvents, type EngineSnapshot, type Mode, type PlaybackEngine, type PlaybackPosition } from './contract';

interface AriosifiAudioPlugin {
  resume(o: { masterPos: number }): Promise<void>;
  pause(): Promise<void>;
  transitionTo(o: { track: Track; fadeSec?: number }): Promise<{ result: 'done' | 'queued' | 'failed' }>;
  setUpcoming(o: { tracks: Track[] }): Promise<void>;
  skip(): Promise<void>;
  stopMusic(): Promise<void>;
  setLayer(o: { slot: number; asset: AmbientAsset; gainPos: number }): Promise<{ ok: boolean }>;
  clearLayer(o: { slot: number }): Promise<void>;
  setLayerGain(o: { slot: number; pos: number }): Promise<void>;
  setLayerMute(o: { slot: number; muted: boolean }): Promise<void>;
  setMaster(o: { pos: number }): Promise<void>;
  setMusicVolume(o: { pos: number }): Promise<void>;
  setAmbientVolume(o: { pos: number }): Promise<void>;
  setMode(o: { mode: Mode }): Promise<void>;
  setTier(o: { tier: Tier }): Promise<void>;
  snapshot(): Promise<EngineSnapshot>;
  addListener(event: string, fn: (data: any) => void): Promise<PluginListenerHandle>;
}

const Native = registerPlugin<AriosifiAudioPlugin>('AriosifiAudio');

/** The native side needs absolute media URLs; resolve relative catalog URLs against the page. */
const abs = <T extends { url?: string }>(x: T): T => (x.url ? { ...x, url: new URL(x.url, location.href).href } : x);

export class NativeEngine implements PlaybackEngine {
  private snap: EngineSnapshot = {
    contextState: 'suspended', mode: 'fusion', tier: 'free', transitioning: false, transitions: 0,
    failedLoads: 0, stalls: 0, music: [], activeVoice: 0, layers: [null, null, null, null],
  };
  private tracks = new Map<string, Track>();
  private cur: Track | null = null;
  private userPaused = true;
  private tier: Tier = 'free';
  nextProvider: (() => Track | null) | null = null;
  /** Supplies the next ranked tracks for the native queue (JS may be suspended in the background). */
  upcomingProvider: ((n: number) => Track[]) | null = null;

  constructor(private events: EngineEvents) {}

  async init() {
    await Native.addListener('trackChange', ({ trackId }) => {
      this.cur = trackId ? this.tracks.get(trackId) ?? null : null;
      this.events.onTrackChange?.(this.cur);
      this.refillUpcoming();
    });
    await Native.addListener('needUpcoming', () => this.refillUpcoming());
    await Native.addListener('status', ({ msg, kind }) => this.events.onStatus?.(msg, kind));
    setInterval(() => {
      if (!document.hidden) void Native.snapshot().then((s) => (this.snap = s));
    }, 500);
    return this;
  }

  private refillUpcoming() {
    const list = this.upcomingProvider?.(5) ?? [];
    this.setUpcoming(list);
  }

  get current() { return this.cur; }
  get paused() { return this.userPaused; }
  get layerCap() { return LAYER_CAP[this.tier]; }

  setUpcoming(tracks: Track[]) {
    for (const t of tracks) this.tracks.set(t.id, t);
    void Native.setUpcoming({ tracks: tracks.map(abs) });
  }
  async resume(masterPos = 0.9) { this.userPaused = false; await Native.resume({ masterPos }); }
  async pause() { this.userPaused = true; await Native.pause(); }
  async transitionTo(track: Track, fadeSec?: number) {
    this.tracks.set(track.id, track);
    return (await Native.transitionTo({ track: abs(track), fadeSec })).result;
  }
  skip() { void Native.skip(); }
  stopMusic() { void Native.stopMusic(); }
  position(): PlaybackPosition {
    const m = this.snap.music[this.snap.activeVoice];
    return { time: m?.id === this.cur?.id ? m?.time ?? 0 : 0, duration: this.cur?.durationSec ?? 0 };
  }
  async setLayer(slot: number, asset: AmbientAsset, gainPos = 0.5) {
    return (await Native.setLayer({ slot, asset: abs(asset as AmbientAsset & { url?: string }), gainPos })).ok;
  }
  clearLayer(slot: number) { void Native.clearLayer({ slot }); }
  setLayerGain(slot: number, pos: number) { void Native.setLayerGain({ slot, pos }); }
  setLayerMute(slot: number, muted: boolean) { void Native.setLayerMute({ slot, muted }); }
  setMaster(pos: number) { void Native.setMaster({ pos }); }
  setMusicVolume(pos: number) { void Native.setMusicVolume({ pos }); }
  setAmbientVolume(pos: number) { void Native.setAmbientVolume({ pos }); }
  setMode(mode: Mode) { void Native.setMode({ mode }); }
  setTier(tier: Tier) { this.tier = tier; void Native.setTier({ tier }); }
  snapshot() { return this.snap; }
}

/** Call once at startup: on iOS/Android the native engine replaces Web Audio. */
export function useNativeEngineIfAvailable(upcoming: (n: number) => Track[]) {
  if (!Capacitor.isNativePlatform()) return;
  registerNativeEngine(async (events) => {
    const e = new NativeEngine(events);
    e.upcomingProvider = upcoming;
    return e.init();
  });
}
