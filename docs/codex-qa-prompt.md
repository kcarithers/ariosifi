# Codex QA pass for Ariosifi

## Codex environment (one-time)

- Repository: `kcarithers/ariosifi`
- Package versions: Node.js 24
- Setup script:

```sh
cd web
npm ci
npx playwright install --with-deps chromium
echo "export PW_CHROMIUM=\"$(node -e "console.log(require('@playwright/test').chromium.executablePath())")\"" >> ~/.bashrc
```

- Agent internet access: **On**, limited to `ariosifi.app` (plus the common dependencies preset), so it can test the live site. No secrets needed.

## Task prompt (paste into Codex)

You are doing an independent QA review of Ariosifi, a voice-free focus music web app. Another AI built it, so
look with fresh eyes and be skeptical. Read `AGENTS.md` first. The live site is https://ariosifi.app; the code is
in `web/`. Scenes and full screen are hidden on purpose; don't test or report them.

**Do not push code changes or open a large PR.** Your output is a findings report. You may write small throwaway
test scripts to reproduce problems; include them in the report instead of committing them.

1. **Baseline.** Run `npx tsc --noEmit`, `npm test` and `npx playwright test --trace off` in `web/`. Report any
   failures or flaky tests (run the browser suite twice).
2. **Code review.** Read `src/main.ts`, `src/audio/engine.ts`, `src/flow/`, `src/state/`, `src/handoff.ts`,
   `src/ui/`. Look for real bugs: race conditions on rapid play/pause/skip, leaked timers or audio elements,
   unhandled promise rejections, localStorage parse errors on bad or old data, off-by-one in seek/next/back,
   memory growth in long sessions, anything that could route songs through Web Audio on Android.
3. **Main flows**, on the live site and on a local `npm run build && npm run preview` (local uses small fixture
   audio). Use Playwright scripts. Check each and note what breaks:
   - Play, pause, next, back, seek in the bottom player; the station name in the player plays that station.
   - Music map: a ~1 s hold selects a spot (shorter taps must not change music); the hold ring fills.
   - The four Music dropdowns (Browse by, Choice, Look, Draw). Picking a choice the current song already fits
     must not restart the song.
   - Every Look (including Constellation, Tide, Fireflies, Weave, Rain, Ripple, Sonar, Atoms) renders without
     console errors.
   - Shapes: draw with Point/Box/Free, auto-save as "Shape N", pick from Browse by > Shapes, delete.
   - Ambiance: four dropdown slots, each with its own level; changing Ambiance never changes the music.
   - Mixer sync: Music / Ambiance / Fusion mode and the Mixer mutes always agree in both directions.
   - My Sound: listening stats, Today vs All time, turning a station off (off stations never play unless picked).
   - First-run tour: clear localStorage, reload, follow the 3-step tour, "?" replays it.
   - Resume after reload continues mid-song.
   - localStorage handoff: `src/handoff.ts` moves saved data from ariosifi.vercel.app to ariosifi.app through a
     URL fragment. Test it with unit-level reasoning and a crafted fragment; try malformed and oversized input.
   - Corrupt each `ariosifi.*.v1` localStorage key with junk and reload: the app must still start.
4. **Mobile layout** at 412 x 915 (Pixel-class phone) and 360 x 740: no page scrolling on any tab, nothing
   overlapping or cut off, tap targets at least 44 px, dropdowns usable. Screenshot each tab.
5. **Performance.** With CDP CPU throttling at 4x and 6x, measure frame rate on the Music map with each Look,
   long tasks, and memory after 10 minutes of playback with skips. Audio must not stutter or drop.
6. **Accessibility.** Run axe-core on each tab. Check keyboard-only use (tab order, focus visible, Space/Enter on
   controls, the map has a non-pointer way to choose), labels on icon buttons and selects, contrast, and
   `prefers-reduced-motion`.
7. **Network.** On the live site, check `/r2/` audio requests return 206 for Range requests, and how the app
   behaves offline and on a slow 3G profile (errors shown? recovers when back online?).

**Report format.** One Markdown report, findings sorted by severity (Critical, High, Medium, Low, Nit). For each:
a short title, where (file:line or screen), exact steps to reproduce, expected vs actual, and a suggested fix in
one or two sentences. Separate confirmed bugs from suspicions. End with the test results table, screenshots
taken, and the top 5 things you would fix first.
