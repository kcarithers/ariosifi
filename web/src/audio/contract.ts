// Playback engine contract shared by every platform (see docs/native-audio-contract.md).
//
// The UI talks only to this interface. Desktop browsers get the Web Audio engine (engine.ts).
// The iOS and Android apps get a native engine (AVAudioEngine / Media3) behind a Capacitor plugin
// that implements the same commands, so screens, Flow Map and mixer code are shared.

import type { AmbientAsset, Tier, Track } from '../catalog';

export type Mode = 'music' | 'soundscapes' | 'fusion';
export const MAX_LAYERS = 4;
/** Song-to-song fades: kept short so the old and new tracks barely overlap (Kyle, 2026-12-11). */
export const CROSSFADE_SEC = 1.5;
/** Fade for a person's skip, back, or station change. */
export const SKIP_FADE_SEC = 0.8;
export const LAYER_CAP: Record<Tier, number> = { free: 1, plus: 4 };

export interface LayerState {
  id: string;
  playhead: number;
  startCount: number;
  gainPos: number;
  muted: boolean;
  suspendedByTier: boolean;
}

export interface EngineSnapshot {
  /** 'running' while audible or ready; anything else means the platform paused audio. */
  contextState: 'running' | 'suspended' | 'closed' | 'interrupted';
  mode: Mode;
  tier: Tier;
  transitioning: boolean;
  transitions: number;
  failedLoads: number;
  stalls: number;
  music: { id: string | null; time: number; gain: number; paused: boolean }[];
  activeVoice: number;
  layers: (LayerState | null)[];
}

export interface EngineEvents {
  onTrackChange?: (t: Track | null) => void;
  onStatus?: (msg: string, kind: 'info' | 'warn' | 'error') => void;
  /** OS "previous track" (lock screen, headset, keyboard). The app owns history, so it decides what back means. */
  onPrevious?: () => void;
  /** The playing music voice is waiting for data (true) or playing again (false). */
  onBuffering?: (waiting: boolean) => void;
  /** A track could not be loaded (network, decode or timeout). The app decides what to retry. */
  onLoadFailed?: (track: Track, reason: string) => void;
}

export interface PlaybackPosition {
  /** Seconds into the current music track. */
  time: number;
  /** Track length in seconds (0 when unknown). */
  duration: number;
}

export interface PlaybackEngine {
  readonly current: Track | null;
  readonly paused: boolean;
  readonly layerCap: number;
  /**
   * Called at a safe boundary for the next track. On native, JavaScript may be suspended in the
   * background, so the native engine also keeps its own short upcoming queue (setUpcoming).
   */
  nextProvider: (() => Track | null) | null;
  /** True while skip() is asking the provider for a track (so Repeat can tell a skip from a track ending). */
  skipping?: boolean;
  /** Native only: ordered upcoming tracks the engine may play without asking JavaScript. */
  setUpcoming?(tracks: Track[]): void;

  resume(masterPos?: number): Promise<void>;
  pause(): Promise<void>;
  transitionTo(track: Track, fadeSec?: number): Promise<'done' | 'queued' | 'failed'>;
  skip(): void;
  stopMusic(): void;
  /** Where the current music track is, for the position bar. */
  position(): PlaybackPosition;
  /** Jump within the current track. Optional: native engines without seek leave the bar read-only. */
  seek?(sec: number): void;

  setLayer(slot: number, asset: AmbientAsset, gainPos?: number): Promise<boolean>;
  clearLayer(slot: number): void;
  setLayerGain(slot: number, pos: number): void;
  setLayerMute(slot: number, muted: boolean): void;

  setMaster(pos: number): void;
  setMusicVolume(pos: number): void;
  setAmbientVolume(pos: number): void;
  setMode(mode: Mode): void;
  setTier(tier: Tier): void;

  snapshot(): EngineSnapshot;

  /**
   * Fill `freq` (frequency bins) and `wave` (time-domain samples), 0..255, from the live output for
   * visualizers. Returns false when the platform can't analyse audio (visualizers then follow the
   * track's tempo instead).
   */
  readSpectrum?(freq: Uint8Array, wave: Uint8Array): boolean;
  /** Slow connection: prefer smaller renditions and wait longer before giving up on a load. */
  setLowBandwidth?(on: boolean): void;
}

/** Pick the engine for this platform. Native builds register a factory before the app starts. */
let nativeFactory: ((events: EngineEvents) => Promise<PlaybackEngine>) | null = null;
export function registerNativeEngine(f: (events: EngineEvents) => Promise<PlaybackEngine>) {
  nativeFactory = f;
}
export function getNativeFactory() {
  return nativeFactory;
}
