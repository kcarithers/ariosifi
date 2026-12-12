# AGENTS.md

Guide for coding agents (OpenAI Codex, Claude Code, others) working in this repo.

Ariosifi is a voice-free focus music app: continuous instrumental radio picked from a two-axis map
(energy x attention), plus ambient sound layers and a mixer. Live at https://ariosifi.app.
The product spec is `docs/spec.md`; the native audio contract is `docs/native-audio-contract.md`.

## Layout

- `web/` is the app: Vite + TypeScript, no UI framework. All commands below run from `web/`.
  - `src/main.ts` wires the UI; `src/audio/` is the engine (`engine.ts` Web Audio, `native.ts` Capacitor bridge,
    `contract.ts` shared interface); `src/flow/` map ranking; `src/state/` localStorage-backed state;
    `src/ui/` map, visualizers (Looks), onboarding tour; `src/features.ts` feature switches.
  - `tests/unit/` Vitest, `tests/browser/` Playwright.
  - `public/` holds small synthetic fixture audio and `public/catalog.json`; local builds play these.
  - `android/`, `ios/` are Capacitor shells with native audio engines (Java / Swift).
- `docs/` spec, plans, curation notes. `tools/make_fixtures.py` regenerates fixture audio.

## Setup

Node 24 or newer (see `web/package.json` engines). Then:

```sh
cd web
npm ci
npx playwright install --with-deps chromium
```

The Playwright config uses installed Google Chrome unless `PW_CHROMIUM` points at a Chromium binary.
Where Chrome isn't installed, set it to Playwright's own Chromium:

```sh
export PW_CHROMIUM="$(node -e "console.log(require('@playwright/test').chromium.executablePath())")"
```

## Checks

```sh
npx tsc --noEmit                              # type check (there is no separate linter)
npm test                                      # Vitest unit tests, under a second
npx playwright test --trace off               # browser tests, ~1 min; builds and serves on :4173 itself
npx playwright test stations --trace off      # one spec file
npm run build                                 # tsc + vite build into dist/
```

All of these must pass before a change is done. The soak test is skipped unless `SOAK_MINUTES` is set.
Browser tests start as a returning listener (first-run keys preset in `playwright.config.ts`);
`onboarding.spec.ts` clears them to test the tour.

## Media and secrets

- Production audio lives in a Cloudflare R2 bucket. The app reads it through the same-origin path `/r2/...`
  (Vercel rewrite in `web/vercel.json`, Vite proxy for `npm run dev:r2`). The bucket has no CORS on purpose.
- Local dev, unit tests and browser tests need **no secrets and no network**: they use the fixtures in
  `web/public/`. Never add R2 keys or any credential to the repo. `node scripts/r2-sync.mjs` needs keys in a
  gitignored `.env.local` and is for the owner only; agents should not run it.
- `npm run build:r2` builds against `/r2/spike/` (what production deploys). It only plays on the deployed site.

## Gotchas

- **Never route songs through Web Audio on Android.** Chrome on Android stutters ("skipping CD") when a long song
  goes through `createMediaElementSource`. There `engine.directMusic` is true: song `<audio>` elements play
  natively and fades are applied to `element.volume`. Ambient layers still use Web Audio.
  Force either path with `?music=direct` or `?music=graph`.
- AAC loop seams click on smooth ambient beds; `healLoopSeam` in the engine fixes it after decode. Keep it.
- Vercel's rewrite cache ignores `Range` and breaks audio, so `vercel.json` disables it for `/r2/*`. Keep that header.
- State lives in localStorage keys named `ariosifi.<name>.v1` (session, favorites, listens, constellations,
  onboarded, steered, played). It is per origin. `src/handoff.ts` moves it from the old ariosifi.vercel.app host
  to ariosifi.app through a URL fragment. Don't rename keys without a migration.
- Mode (Music / Ambiance / Fusion) and the Mixer stay in sync: Music mutes the Ambiance row, Ambiance mutes Music,
  Fusion has both, and Mixer mutes pick the mode. UI text says "Ambiance", never "Sounds"/"Soundscapes"
  (the code id is still `soundscapes`).
- Design rule from the owner: no long scrolling pages. Each tab is one screen of dropdowns over a fixed graphic
  (`body.v-fit`, `section.fit-view`). The map needs a ~1 s hold before it changes the music.
  A choice the playing song already fits must not restart the song.
- `SCENES_ENABLED` and `FULLSCREEN_ENABLED` in `src/features.ts` are off on purpose (owner's decision); the code is
  kept. Hidden Scenes and full screen are **not bugs**: don't report them as unreachable or restore them.
- Music and Ambiance: one of them always stays on (toggles and Mixer). All mutes everything.
- Tracks with words (lyrics or speech) must never be in the catalog. Voice-like instruments are fine.

## Working style

- Small, focused changes. Explain user-visible changes in plain language in the PR.
- Don't commit build output (`dist/`), `node_modules/`, `.env*` or test results.
