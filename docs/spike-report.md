# M1 audio continuity spike: findings (web)

Date 2026-12-08. Code: `web/src/audio/engine.ts`. Tests: `web/tests/`.

## Verified (automated, headless Chrome 1.63 Playwright, Linux)

| Check | Spec | Result |
|---|---|---|
| Plus mix: music + rain + brown noise + fireplace; 4 crossfades incl. a station change | AU acceptance | Every ambient source node is the same object before and after; start counts unchanged; procedural noise clock strictly increasing |
| Replace rain with waves, mute fireplace | AU-02 | Music voice and playhead unchanged and still advancing; other layers not restarted; fireplace keeps its 10% gain while muted |
| Output during transitions | AU-02 | 0 clipped samples, 0 ms of silence (meter worklet on the master output) |
| Free tier | §9 | Second layer refused; downgrade keeps the layer's settings and silences it; upgrade restores it |
| Rapid 30-step Map drag | FM-03 | One or two commits, final value is the latest coordinate, no stacked transitions; keyboard reaches corners; `aria-valuetext` set |
| Ranking | FM-04 | 7 unit tests: nearest first, deterministic ties, jazz filter held while target moves away (with "widened" report), entitlement, zero-match reason, repeat penalty, unknown BPM neutral |
| Encoded loop seams (AAC, browser decoder) | SND-03 | **Found and fixed a real defect:** smooth beds clicked at the loop point (fan: jump 10× normal sample movement; waves 1.7×) because AAC codes the loop end and its lead-in copy differently. A 10 ms post-decode seam heal using the lead-in brings fan to 0.8× and waves to 0.7× of normal movement |

## Needs real browsers and devices

- Hidden tab / sleep: Chrome exempts audible tabs from intensive timer throttling, but transitions are scheduled from a JS timer. Verify crossfades still fire on time after 30+ min hidden in Chrome, Edge, Firefox and Safari. If not, move scheduling onto the audio clock (decode music to buffers in chunks, or schedule the incoming element from an AudioWorklet message).
- Safari: `AudioContext` "interrupted" state, AAC loop seams in WebKit's decoder, Media Session lock-screen controls on macOS.
- Firefox: no `cancelAndHoldAtTime` (engine avoids it); confirm `setValueCurveAtTime` crossfades are click-free.
- Memory: each decoded stereo minute at 48 kHz is ~23 MB. Four 180 s beds would be ~275 MB, too much for phones. Proposed budget: beds ≤ 60 s per variant decoded, longer beds streamed via media elements, or Opus/AAC decoded in chunks. Measure on a mid-range Android phone.
- Gain staging and loudness: measured peak was −20 dBFS at default slider positions with fixtures; the slider curve (−24 dB at half travel) is probably too steep. Tune by listening.
- iOS/Android native: nothing built yet. A WebView shell will not keep Web Audio running with the screen locked on iOS, so AU-03 needs native engines (see `p0-plan.md`, decision 1).

## Not attempted in this spike

Variation rotation within a bed (SND-02), event layers (thunder, birds), slow-network throttling, low-bandwidth renditions, eight-hour soak, Firefox/WebKit automated runs (browser downloads are blocked in the build sandbox; run `npx playwright install` locally).
