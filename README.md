# Ariosifi

Voice-free listening for focus and everyday listening: continuous instrumental radio steered by a two-axis Flow Map, independent ambient layers, and full-screen environments. Spec: [`docs/spec.md`](docs/spec.md). Plan: [`docs/p0-plan.md`](docs/p0-plan.md). Spike findings: [`docs/spike-report.md`](docs/spike-report.md).

Full screen is the main way to use it on a phone, and shares its frame with Chirpifi. Along the top: leave, what plays (Music, Sounds, Fusion) and Display. Along the bottom: Radio (now playing, search, every Discover list and favorites), Flow (the whole Flow Map), Mixer (the levels and layers) and Scene (pictures and how they are shown). Each opens a sheet that borrows the page's own controls, so there is one of each and a sheet never pauses the music or changes another layer. Display has three states: all the buttons, Minimal (one slim bar) and Immersive (only the picture; a touch brings the buttons back). With the phone on its side the toolbar is a rail down the right edge and a sheet opens beside it.

Platforms: desktop browsers use the Web Audio engine; the iOS and Android apps use native engines behind the same contract ([`docs/native-audio-contract.md`](docs/native-audio-contract.md)).

## Web audio spike

```bash
cd web
npm install
npm run dev            # http://localhost:5173, press Play
npm test               # unit tests (ranking, gain curves, latest-commit)
npx playwright install chrome firefox webkit
npm run test:browser   # continuity, tier caps, Map drag, loop seams
```

Fixture media is synthetic and rights-free. Regenerate with `python3 tools/make_fixtures.py` (numpy + ffmpeg).

## Media on Cloudflare R2

Bucket `ariosifi`. Put credentials in `.env.local` at the repo root (gitignored):
`R2_ACCOUNT_ENDPOINT`, `R2_BUCKET`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`.
`node web/scripts/r2-sync.mjs` uploads `catalog.json` and `media/**` under `spike/` (skips unchanged files; `--list`, `--dry-run`).
Public URL: https://pub-d2fa6d1c290d40c29ca5098107e19ef1.r2.dev. The app reads it through a same-origin path `/r2/...` (Vite proxy in dev, `web/vercel.json` rewrite in production), so the bucket needs no CORS rule. Rewrite caching is turned off for `/r2/*` because Vercel's cache ignores `Range` headers and would serve every audio request the same cached slice. `npm run dev:r2` / `npm run build:r2` use it.

## Catalog QA

Run from `web/`. They work on the live catalog (`media/catalog.json`) unless `--catalog=` says otherwise; upload changes with `node scripts/r2-sync.mjs`.

```sh
node scripts/catalog.mjs validate              # errors and warnings; exits 1 on errors
node scripts/catalog.mjs coverage              # energy × attention grid per station (--by=genre)
node scripts/catalog.mjs quarantine <id> --note="hum at 1:20"
node scripts/catalog.mjs approve <id>
node scripts/catalog.mjs unpublish <id>        # take down; the record stays so favorites resolve
node scripts/catalog.mjs republish <id>
```

## Soak test

`SOAK_MINUTES=480 npx playwright test soak --trace off` plays for eight hours with four layers, skips, station changes, hidden-tab periods and network drops, then writes `test-results/soak-report.json`. Without `SOAK_MINUTES` it is skipped. Set `PW_CHROMIUM=/path/to/chrome` where Chrome isn't installed.
