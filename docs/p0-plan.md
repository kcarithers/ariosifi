# Stillwave P0 milestone plan

Source of truth: [`spec.md`](spec.md). Requirement IDs refer to it. Each milestone is shippable on its own and ends with its exit tests green. Status as of 2026-12-08.

## What exists to build on

| Repo | What is reusable | What is not |
|---|---|---|
| **Perchy** (public, single-file web app) | Seamless-loop preparation (`tools/rainloops.py`: lead-in + loop + tail so decoder padding never reaches the seam; equal-loudness normalization), Web Audio gain ramps, Media Session wiring, "Music Only" mode that stops all drawing work and wake locks when hidden (`src/modes.js`). Stillwave's fixture tool and engine reuse the loop technique. | No catalog, no entitlement, no native shell, mic-centric app logic. Keep the brand separate (UX-01). |
| **nimotrax** (private) | Stack precedent: Next.js 15 + TypeScript + Tailwind v4, Supabase auth/Postgres/RLS, Capacitor shell for iOS/Android, Vercel hosting, premium setup notes (`docs/premium-setup.md`, `docs/native-apps.md`). Good template for accounts, entitlements table, PWA. | Its Capacitor config loads a remote URL in a WebView; that is not enough for background audio (see M1 risk). |
| **quillfirelabs** | Corporate site and brand. There is no "Quillfire Audio Engine" code yet; this spike's `web/src/audio/engine.ts` is the first candidate for it. | |

## Milestones

### M0 · Foundations (done in this PR / repo start)
- Spec tracked in `docs/`. Typed catalog manifest v1 (`web/src/catalog.ts`, CAT-03 subset). Fixture generator for rights-free test media (`tools/make_fixtures.py`).

### M1 · Audio continuity spike (in progress) — AU-01, AU-02, AU-04, SND-01, SND-03, FM-03
- **Web (built):** two music voices with equal-power crossfade, one transition at a time, latest request wins; four independent ambient slots (decoded loops or procedural noise worklet) with separate user gain and mute gain; bus/mode/master separation; protective limiter; Free = 1 layer, Plus = 4; bounded preload with failure fallback; Media Session; output meter.
- **Web (to do):** variation rotation for long loops (SND-02), hidden-tab soak in real Chrome/Edge/Firefox/Safari, slow-network throttling, low-bandwidth renditions, a click detector for real catalog media.
- **Native (to do, decision needed):** prototype iOS (AVAudioEngine: two `AVAudioPlayerNode` music voices + four looping nodes, `AVAudioSession` playback category, remote commands, interruption/route-change handlers) and Android (Media3 ExoPlayer service or Oboe mixer, audio focus, `MediaSession`, foreground service). Measure memory/battery for the eight-hour soak budget.
- **Exit:** AU acceptance scenario passes on desktop browsers and two real phones per platform; loop seams clean on encoded media; resource budgets recorded.

### M2 · Core listening path — UX-01, UX-02, FM-01..FM-04, VE-01, VE-02, PR-01 (favorites + resume), CAT-01..CAT-04 (tooling)
- Guest home: Continue Listening, Music/Soundscapes/Fusion, Explore, curated stations; one-tap resume of selection, mix, Map position, scenery (local, versioned).
- Discovery by genre, mood, energy, environment theme, activity, instrumentation; one track ID in many paths; empty-filter explanation with "relax filters".
- Flow Map polish: screen-reader announcements on commit only, touch without scroll trapping, coverage-aware fallback messaging (ranking core is built and unit tested).
- Static full-screen environments (6 launch concepts), portrait/landscape crops, idle-hide controls, Minimal Player and Audio Only modes, Load Complete Environment preview/apply.
- Catalog pipeline: JSON/CSV interchange v1, idempotent ingest, validation report, quarantine, unpublish/takedown, coverage audit (genre × tier × Map cell).
- **Exit:** UX/FM/VE acceptance lists, Map accessibility pass, catalog re-import and takedown tests.

### M3 · Commercial P0 — section 9, AU-03
- Accounts (optional for Free), Plus checkout (web: Stripe or similar; iOS/Android: store billing via a receipt service), shared entitlement model, restore, refunds/expiry reconciliation, downgrade fallback at the next boundary with settings preserved.
- **Exit:** billing state-machine unit tests, purchase/restore/expiry integration matrix, idempotent webhook handling.

### M4 · Launch readiness — section 10 step 4
- Launch catalog (floor 12 stations × 30 tracks) through the rights and editorial gates; P0 sound set spanning the nine families; supported-platform matrix; eight-hour soak; telemetry (startup, stalls, decoder errors, transitions, missing assets, purchase recovery) without listening-history over-collection.
- **Exit:** release row of the test matrix.

## Decisions that block release

1. **Native stack.** Capacitor WebView audio will not reliably keep mixing Web Audio with the screen locked on iOS. Recommended: native audio engines (Swift + Kotlin) behind a thin shared contract, UI in either Capacitor (reuse the web UI) or React Native. Needs a call before M1 native work.
2. **Music provider and rights.** Stable Audio, other generators, or commissioned/licensed music: written terms for streaming, offline copies and each platform. Blocks any real catalog in M2.
3. **Ambient sources.** Procedural (built) vs AI sound effects vs CC0/licensed field recordings per family; budget for the P0 sound count.
4. **Billing and identity.** Web payment provider, store billing, receipt verification service, identity provider (Supabase like nimotrax?), cross-device sync, offline grace period, device limits.
5. **Hosting and delivery.** Storage/CDN, codec ladder (AAC vs Opus per platform; Safari needs AAC/MP4 for broad support), progressive files vs HLS.
6. **Editorial.** Which 12 launch stations, free subset, artist roster, artwork style and commissioning.
7. **Platform support matrix.** Minimum iOS/Android versions and which desktop browsers are "supported".
