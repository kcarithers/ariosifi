# Native audio engine contract (iOS, Android)

Decision 2026-12-08: the phone apps use native audio engines; the desktop browser keeps the Web Audio engine (`web/src/audio/engine.ts`). Both implement `PlaybackEngine` in `web/src/audio/contract.ts`, so the UI, Flow Map, ranking and mixer code are shared. The phone apps wrap the same web UI in Capacitor, and a Capacitor plugin (`AriosifiAudio`) bridges to the native engine.

## Why native

iOS suspends WebView JavaScript and Web Audio when the screen locks or the app is backgrounded. AU-03 needs music and four ambient layers to keep playing, with lock-screen controls, headset buttons, interruptions and route changes handled by the OS audio session. Only native engines can do that reliably.

## Plugin commands (JS → native)

All gains are slider positions 0..1; the native side applies the same curve as `sliderToGain` (dB-linear over 48 dB, last 5% fades to silence) so a mix sounds the same on every platform.

| Command | Args | Notes |
|---|---|---|
| `resume` | `masterPos` | Activates the audio session (iOS `.playback`; Android audio focus `AUDIOFOCUS_GAIN`, foreground media service) |
| `pause` | | User pause. Native must not auto-resume after a user pause |
| `transitionTo` | `track`, `fadeSec` | Equal-power crossfade between two voices. One at a time; a newer request replaces a queued one |
| `setUpcoming` | `tracks[]` | Ordered next tracks (JS ranks them from the Flow Map). Native advances through this list on its own while JS is suspended, and asks for more via `needUpcoming` |
| `skip` | | Uses the head of the upcoming list |
| `stopMusic` | | |
| `setLayer` | `slot`, `asset`, `gainPos` | Starts a loop (`loopStart`/`loopEnd` from the manifest, seam heal applied after decode) or procedural noise. Never touches other slots or music |
| `clearLayer`, `setLayerGain`, `setLayerMute` | `slot`, ... | Mute is a separate gain stage; user gain is kept |
| `setMaster`, `setMusicVolume`, `setAmbientVolume` | `pos` | |
| `setMode` | `music` / `soundscapes` / `fusion` | |
| `setTier` | `free` / `plus` | Slots ≥ cap are silenced but kept |
| `snapshot` | | Returns `EngineSnapshot` |

## Events (native → JS)

`trackChange {track}`, `needUpcoming {remaining}`, `status {msg, kind}`, `interruption {began|ended, shouldResume}`, `routeChange {reason}` (e.g. headphones unplugged → pause, never switch to speaker), `remoteCommand {play|pause|next}`, `loadFailed {trackId}`.

## iOS engine (Swift, AVAudioEngine)

- Graph: 2 `AVAudioPlayerNode` music voices → music mixer; 4 slots of `AVAudioPlayerNode` (looping `AVAudioPCMBuffer`, scheduled with `.loops`) or `AVAudioSourceNode` (procedural noise) → ambient mixer; mode mixers → limiter (`AVAudioUnitEffect` dynamics processor) → main mixer.
- Music is streamed/decoded from cached files (download to disk first, then `AVAudioFile`), not held in memory.
- `AVAudioSession` category `.playback`, `UIBackgroundModes: audio`, `MPNowPlayingInfoCenter` + `MPRemoteCommandCenter`, observers for `interruptionNotification`, `routeChangeNotification` (`.oldDeviceUnavailable` → pause), `mediaServicesWereResetNotification` (rebuild graph, restore state).

## Android engine (Kotlin)

- Media3 `MediaSessionService` as a foreground service for lock-screen and headset controls.
- Mixing: two ExoPlayer instances for music voices (volume ramps for crossfade) and either ExoPlayer `REPEAT_MODE_ONE` with clipping to loop points, or (preferred, for seam-accurate loops and procedural noise) an Oboe/AAudio mixer for the four ambient slots. Decide after measuring seams and battery.
- `AudioFocusRequest` with `AUDIOFOCUS_GAIN`; handle `ACTION_AUDIO_BECOMING_NOISY` → pause.

## Device test checklist (AU-03 acceptance)

1. AU mix: jazz 70%, rain 35%, brown noise 15%, fireplace 10% (Plus). Lock the screen for 30 min; transitions keep happening and no layer restarts.
2. Headset play/pause and Bluetooth next from the lock screen.
3. Incoming call: audio pauses, then resumes only if it was playing and the OS says it should.
4. Bluetooth disconnect: pauses, does not switch to the speaker.
5. App killed by the OS in the background: on reopen, resume restores selection, mix, Map position and scenery.
6. Eight-hour soak with memory and battery logged.
