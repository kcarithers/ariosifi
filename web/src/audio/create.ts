// Picks the engine for this platform. The web engine is imported statically so that its first,
// synchronous part (AudioContext + unlocking the audio elements) runs inside the Play tap. iOS and
// iPadOS Safari only allow sound that starts in the tap itself, not after an await.

import { getNativeFactory, type EngineEvents, type PlaybackEngine } from './contract';
import { AudioEngine } from './engine';

export function createEngine(events: EngineEvents = {}): Promise<PlaybackEngine> {
  const native = getNativeFactory();
  if (native) return native(events);
  return AudioEngine.create(events);
}
