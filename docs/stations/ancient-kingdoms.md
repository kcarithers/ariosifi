# Ancient Kingdoms station

Source: Kyle's integration brief, 2026-12-08 (project thread). Summary of what is binding for the codebase; the full brief is in the project chat.

- Station id `ancient-kingdoms`, permanent first-class station. No game section, no game functionality, no implied affiliation with Age of Empires, Microsoft or any franchise.
- Primary genre Historical World Instrumental; secondaries World, Medieval Folk, Cinematic Ambient, Orchestral, Acoustic. Genres, moods, activities and instruments are tagged **per track**, never blanket per station.
- 60 original instrumental tracks, 4–7 min, no vocals, no embedded environmental audio.
- Every track has its own energy and attention scores. Coverage across the Map, concentrated at energy 25–80 and attention 10–40.
- Takes part in the global pool when no station/genre filter is set. With the station selected, the Map steers within it; sparse areas widen the radius but never drop the station filter.
- Historical environments (Library of Alexandria, Roman Villa, Medieval Castle Study, Gardens of Babylon, Egyptian Palace, Persian Observatory, Imperial Chinese Pavilion, Japanese Mountain Temple, Greek Academy, Renaissance Workshop, Viking Longhouse, Silk Road Caravanserai) live in the global environment library. Selecting the station never changes sounds or visuals.
- Presets: Civilization Builder, Ancient Scholar, Medieval Workshop, Imperial Strategist, Silk Road Journey (`web/public/catalog/presets.json`). Editable starting points, applied only via Load Complete Environment.
- Same engine, same entitlements. Recommendation in the brief: make it a free station (configurable in `stations.json`).
- Public landing page at `/stations/ancient-kingdoms`.
- Optional manifest fields: `civilization`, `period`.

Implementation map (2026-12-08): station, environment and preset registries in `web/public/catalog/`; per-track tags in `web/public/catalog.json` (8 synthetic placeholder tracks until the Gemini tracks are ingested); discovery filters in `web/src/flow/map.ts` (`matchesFilters`) and the Discover row in the player; tests in `web/tests/unit/ancient-kingdoms.test.ts` and `web/tests/browser/stations.spec.ts`.

Not built yet, by priority (Kyle: musical fit and user selection first): environment picker and Load Complete Environment, preset loading, acoustics (P2), original artwork, `/stations/ancient-kingdoms` landing page.
