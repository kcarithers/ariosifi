# Stillwave

Voice-free listening for focus and everyday listening: continuous instrumental radio steered by a two-axis Flow Map, independent ambient layers, and full-screen environments. Spec: [`docs/spec.md`](docs/spec.md). Plan: [`docs/p0-plan.md`](docs/p0-plan.md). Spike findings: [`docs/spike-report.md`](docs/spike-report.md).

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
To play from the bucket, set `VITE_MEDIA_BASE` to its public URL plus `spike/`, and add a CORS rule allowing GET from the app origin.
