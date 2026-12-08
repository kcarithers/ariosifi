# Ariosifi (working name in this spec: Stillwave) | Focus Music App Specification

**Working name:** Stillwave. **Audience:** Claude Code and the product owner. **Source:** Plan Focus Music App, conversation 6b170f1a-388c-83ea-b31b-be4309cb175a.

> **Name change 2026-12-08:** the product and repo are now called **Ariosifi** (matching its media bucket). "Stillwave" below means Ariosifi.

Build a voice-free listening app for focus, creativity, and everyday listening. Its core interaction is a two-axis Flow Map that tunes continuous instrumental radio. Listeners can mix independent ambient layers and occupy a full-screen visual environment on phones, tablets, and desktop browsers.

The prior conversation supplies product direction, catalog targets, and proposed prices. Priority assignments, technical defaults, and measurable gates added here are planning assumptions where the conversation did not specify them. Two longer source replies were partially available, so their unseen portions are outside the recovered baseline. This handoff is a specification only.

## 1. Priorities and scope

| Priority | Scope |
|---|---|
| P0 — public listening release | Real native iOS and Android playback and desktop web player, guest start and one-tap resume, Music/Soundscapes/Fusion, independent audio buses, continuous Flow Map, free discovery, curated catalog, static full-screen environments, favorites, catalog tooling, Free/Plus checkout and entitlement enforcement |
| P1 — control and retention | Saved full profiles, custom radio, advanced mixer, procedural sound expansion, Sound Shield, familiar/consistent queue policies, focus timer, offline listening, optional time-of-day profiles |
| P2 — personalization and environments | Adaptive Flow, session intensity curves, reasoned ratings, virtual acoustics, subtle animated visuals, dynamic soundscapes, shareable configurations, listening history and optional session statistics, scheduling and widgets |
| P3 — extensions | Native desktop app, private local audio imports with loop preparation, adaptive stems, watch controls, family/business offers, optional paid sound packs |

P0 includes an initial procedural noise implementation if feasible. A mastered loop can cover the same sound at launch while real-time synthesis expands in P1. Publish paid feature descriptions in step with actual availability. A feature-specific rollout may promote a later item once its dependencies and tests pass.

## 2. User experience and discovery

- **UX-01 · P0.** Home centers on Continue Listening, Music, Soundscapes, Fusion, Explore, and curated stations. Resume or begin a guest session in one action from a visible playable selection. Onboarding, task selection, timers, and sign-in are optional for free playback. Keep controls understated and put advanced options behind progressive disclosure. Brand separately from Perchy. Use a dark atmospheric visual direction, restrained typography, and original artwork. Lead marketing with the listening experience.
- **UX-02 · P0.** Support independent discovery by genre, mood, energy/intensity, environment theme, activity, and instrumentation. Include ambient electronic, lo-fi, jazz, classical/piano, acoustic/folk, world, minimal techno, funk, and cinematic instrumentals. Include moods such as calm, reflective, dreamy, cozy, uplifting, and energizing. Activities include reading, coding, deep work, writing, studying, engineering design, creative work, routine work, and decompression. Instruments include piano, guitar, synths, strings, bass, percussion, world instruments, and drones. An environment theme can filter music discovery without changing scenery. A complete environment is a separate explicit action.
- **UX-03 · P1.** Build a continuous custom station from optional genre, mood, instrument, activity, target coordinates, rhythmic/melodic complexity, musical variety, percussion intensity, or familiarity. Let listeners pair it with a background layer through the mixer. Curated, genre, mood, activity, intensity, environment, custom, and personal radio all reference the same track IDs and media assets.
- **Acceptance.** A fresh guest can start instrumental jazz by genre with zero task prompts. A returning listener can resume the last selection, mix, map position, and scenery. A track with several qualifying tags appears in each matching browse path under one ID. An empty filter combination explains the gap and offers a visible way to relax filters. The player never silently changes an explicit constraint or prompts for payment during ordinary free playback.

## 3. Flow Map

**FM-01 · P0.** Make the entire plot selectable. X is **Attention demand**, from Unobtrusive on the left to Engaging on the right. Y is **Energy**, from Low at the bottom to High at the top. These are independent editorial dimensions. Steady minimal techno can be high-energy/low-attention. Expressive solo piano can be low-energy/high-attention. Use a continuous-feeling plot with 100 selectable values per axis. Assumption: store 100 evenly spaced normalized values including both endpoints and display rounded percentages. Any regions, color fields, and examples are guides within one plot.

**FM-02 · P0.** Click, tap, or drag the target marker. Provide two labeled accessible sliders or equivalent keyboard and screen-reader controls with the same range and state. Distinguish the user's target marker from the current track marker by shape, label, and color. Show both numeric pairs and announce committed selections without flooding assistive technology during a drag. Support touch without trapping normal page scrolling outside the plot.

**FM-03 · P0.** Show immediate coordinate feedback during drag, then coalesce queue updates and commit the latest selection. Clicking or tapping a point from an idle listening view explicitly starts eligible radio, subject to the browser's play gesture. During playback, keep the current audio stable while steering the next eligible transition toward the target. Crossfade at a safe boundary. Latest selection wins when requests arrive out of order. Preserve the active station or explicitly selected filters, sound layers, scenery, and acoustic state. Paused playback stays paused while editing an existing session.

**FM-04 · P0/P1.** Rank playable, published, entitled candidates by distance from the target and transition suitability. As a starting assumption, use equally weighted normalized distance and re-rank nearby candidates by recent repeats, tempo, key, loudness, and structural change. Unknown BPM/key are allowed for atmospheric tracks and handled without excluding them. Use Basic discovery and the unfiltered Map in Free. Use advanced combinations and familiarity controls in Plus as available. If coverage is sparse, widen the coordinate radius within hard filters and report that playback is using the closest available tracks. On zero matches, retain healthy playback or show an idle fallback with an explicit filter reset.

**FM-05 · Content.** Score every released track separately for both axes. Use a low/mid/high editorial grid to audit coverage by genre and entitlement, especially high-energy/low-attention. Generate intentionally across the grid, including textured ambient, repetitive downtempo, minimal techno, soft piano, melodic electronic, funk, expressive classical, complex jazz, and progressive instrumental. Refine scores with editor review and aggregate feedback.

**Acceptance.** Corners, edges, and center are reachable using mouse, touch, and keyboard. The screen reader conveys both axes and values. A jazz-only fixture stays jazz when dragged and the target and actual markers can differ. A deterministic fixture with equal transition suitability ranks the nearest eligible candidate first. Rapid dragging commits the latest coordinates with no overlapping transition buildup. Ambient loops preserve continuity throughout. A coverage audit reports counts and distances for each genre and tier and visibly identifies sparse cells before release.

## 4. Independent audio and playback

**AU-01 · P0.** Music mode plays radio alone, Soundscapes plays ambient alone, and Fusion plays both. Mix on the device from discrete assets. Build a music bus with overlapping outgoing/incoming voices for transitions and a separate ambient bus supporting up to four active user layers. Free supports one ambient layer. Each layer has independent selection, gain, and mute. Provide master volume, a quick mixer with music/background controls, and later an advanced mixer with per-layer solo, tone/warmth, stereo width, variation/randomness, distance where assets support it, and event frequency. Preserve gain state when muting or soloing.

**AU-02 · P0.** Keep ambient handles and their playheads alive when the music station, track, or Map target changes. Keep music position when changing rain, artwork, or acoustics. Apply perceptual volume curves and short gain ramps. Gain-stage for maximum allowed layers, crossfades, and events. Use a protective master limiter if required. Test phase, mono fold-down, and stereo on real devices. Compare loudness and transition characteristics before queuing tracks. Preload incoming media within a bounded buffer and avoid calling play before input is ready.

**AU-03 · P0.** Native playback continues while app is backgrounded and screen is locked. Integrate OS audio sessions, lock-screen metadata and controls, headset and Bluetooth commands, route changes, audio focus and interruption rules. Recover music and ambient state independently when appropriate and preserve user pauses. Handle disconnects without unexpectedly switching audible playback to the speaker. Global play/pause controls the active session. Expose skip when music is present.

**AU-04 · P0.** Desktop web is a working player with full mixing and visual controls. Begin playback on a user gesture, support Media Session controls where available, and test actual hidden-tab and sleep behavior. Recover gracefully when policies suspend audio. Publish a supported platform matrix based on device tests. Use one active local playback session per browser profile as a proposed default. On network failures keep healthy local layers running, prefetch and retry within bounds, and show actionable playback status. Offer low-bandwidth media and audio-only mode. Stop visual rendering and unnecessary polling during audio-only/background operation.

**AU-05 · P1/P2.** Add Familiar Flow, Consistent Flow, Gentle Discovery, Endless Discovery, No Surprises, and Repeat Favorite. Apply eligibility first. Familiar favors enjoyed tracks, Consistent minimizes transition deltas, Gentle introduces occasional novelty, Endless favors unheard tracks, No Surprises excludes major structural changes, and Repeat loops the selected track or collection. Plus offline downloads require compatibility and permission checks, checksum verification, resumable or recoverable transfers, quotas and eviction, and visible storage/delete controls. Preserve deliberately saved downloads where quota permits. Decide the entitlement grace period before launch.

**Acceptance.** Play jazz at 70%, rain at 35%, brown noise at 15%, and fireplace at 10% in Plus. Change stations and skip across a crossfade while all three ambient playheads advance through their natural loops. Replace rain or mute fireplace without moving the music playhead or restarting other loops. Switching a background image changes visual state alone. Verify no audible clicks, unexpected silence, clipping, or gaps on actual encoded media. Control a locked phone from its headset, test a call and Bluetooth disconnect, and confirm expected pause/resume. Verify browser blocked playback has a clear recovery action and a failed download never appears ready offline.

## 5. Visual environments and presets

**VE-01 · P0.** Display original high-resolution environment artwork as a full-screen background with responsive landscape and portrait crops, readable controls, and a fallback color while assets load. Build Static Environment, Minimal Player, and Audio Only. Add Living Environment in P2. Full-screen desktop/tablet mode supports a second monitor and hides controls after several idle seconds. Pointer, touch, keyboard, or accessibility focus restores controls. Keep an accessible full-screen exit. Make clock, focus timer, now-playing, and audio visualization independently configurable as available.

| Launch concept | Artwork | Optional ambient and acoustic pairing |
|---|---|---|
| Orbital Observation Deck | Quiet observation lounge overlooking Earth | Ventilation, engine hum, expansive stereo/reverb |
| Mountain Cabin | Warm fireplace and snowy forest | Fire, winter wind, forest, warm intimate acoustics |
| Cathedral | Empty sunlit stone interior | Wind and room tone, spacious reverb |
| Midnight Studio | Quiet studio overlooking a rainy city | Window rain and ventilation, clean/direct |
| Underwater Observatory | Submerged room with panoramic ocean windows | Currents and mechanical hum, diffuse warmth |
| Desert Sanctuary | Panoramic dunes at sunset | Breeze and room tone, warm open sound |

**VE-02 · P0/P2.** Preserve five independent choices: music selection, Map coordinates, ambient mix, visual environment, and optional music acoustics. Selecting a visual changes only visual state. An explicit **Load Complete Environment** action previews and applies the declared visual, sound, and acoustic bundle. Music selection and Map stay as they are unless the user explicitly chooses an included music configuration. Nascent presets may contain static visuals and entitled sounds only. Handle unavailable components visibly without stopping unrelated audio. Acoustics default to Original/bypass. In P2 offer Studio, Cathedral, Cabin, Orbital and other profiles via bounded EQ, convolution reverb, and stereo processing on the music bus with level-matched smooth transitions.

**VE-03 · Content/P2.** Target 15–20 launch scenes and 100+ longer term across cozy, space, nature, urban, architecture, transportation, science fiction, historical, and minimalist collections. Add subtle rain on glass, fireplace flicker, planet drift, waves, sand, leaves, underwater light, and train scenery. Respect reduced-motion settings. Stop motion on minimize, hide, and lock, and suspend visualization work when hidden. Require optimized thumbnails and image variants. Track origin, commercial permissions, and preview/delivery rights.

**Acceptance.** Start instrumental jazz, move the Map, and combine rain with brown noise. Switch to Orbital and confirm music, both layers, and bypass are unchanged. Load the complete preset and check that only its explicitly approved settings change. Verify artwork fills portrait and landscape views with usable controls. Idle controls hide and are restored from the keyboard. A minimized or locked view stops visual work while native audio continues.

## 6. Music catalog and production

**CAT-01 · P0.** Launch floor is 12 curated stations with 30 approved tracks each, about 360 tracks or 30 hours at a five-minute mean. Target 16 × 60, about 960 tracks or 80 hours. Year-one planning target is 3,000 tracks or 250 hours. Count unique approved tracks and duration separately from station memberships. Choose the 12 release stations after quality and coverage review from this pool:

| Station | Musical identity |
|---|---|
| Neural Drift | Atmospheric electronic, subtle pulses, 45–75 BPM when rhythmic |
| After Hours | Warm lo-fi, understated percussion, 70–90 BPM |
| Velvet Room | Soft jazz, brushed drums and bass, 65–95 BPM |
| Desert Mirage | World-inspired oud, drones and soft percussion, 55–85 BPM |
| Digital Current | Minimal techno and progressive electronic, 100–125 BPM |
| Cloud Drift | Airy, slowly evolving ambient |
| Ivory Hours | Minimal piano and strings, 45–75 BPM |
| Quiet Groove | Restrained bass-driven funk, 85–110 BPM |
| Nordic Stillness | Scandinavian ambient and acoustic |
| Pacific Flow | Tropical instrumental and downtempo |
| Clear Skies | Light acoustic and instrumental folk |
| Orbital Silence | Space ambient and drones |
| Morning Current | Bright, gentle instrumental electronic |
| Unbroken | Repetitive minimalist patterns |
| Soft Analog | Warm vintage synthesizers |
| Sakura Rain | Japanese-inspired ambient instrumental |

**CAT-02 · P0.** Produce Minimal, Standard, and Active arrangements across station identities. Keep tracks strictly instrumental with no speech, singing, humming, chants, or vocal chops. Require smooth starts/ends, stable perceived level, restrained percussion and top end, and no surprise effects, abrupt tempo shifts, dramatic drops, or long dead air. An Active arrangement can still be low attention. Use reusable generation templates based on station, instruments, tempo, arrangement, energy, attention, and exclusions. Record model/version, prompt, job ID, seed where available, input provenance, and associated rights. Keep user playback decoupled from provider generation.

**CAT-03 · P0.** Establish a versioned JSON/CSV interchange. Track records include ID, title, stations, primary/secondary genre, mood, instruments, activity/editorial suitability, atmosphere, energy, attention demand, melodic/rhythmic complexity, variability, percussion, BPM/key where known, structural transitions, vocals review, duration, loudness/peak, media variants, rights ID, tier, and publication state. A separate station definition references IDs or filters. Keep private vendor evidence and prompts in the editorial system. Make ingest idempotent and support validation reports, revisions, quarantine, and unpublishing without dangling references.

**CAT-04 · P0.** Run batch generation → ingest masters → technical analysis and fingerprinting → editorial screening and Map tagging → mastering/encoding → real decoder checks → rights approval → publish versioned catalog and assets to delivery storage/CDN. Use audio analysis as a flag and require human approval for vocal absence, distracting artifacts, listenability, and transitions. Check exact and near duplicates. Retain input/output provenance and rights evidence for music, artwork, samples, and impulse responses. Keep rights and approval gates for streaming, standalone sounds, offline copies, and each intended platform. Candidates mentioned in planning include Stable Audio, ElevenLabs Sound Effects, and CC0 or other expressly licensed field recordings. Evaluate sound quality, workflow, economics, and written terms for the actual usage before choosing a provider. Prices and provider terms are verification tasks.

**Acceptance.** Re-import a batch without duplicate tracks or rewritten approved IDs. Quarantine a fixture with humming or incomplete rights evidence. An approved track appears in multiple experiences from one master. A catalog audit reports station counts, Map coverage, duration, entitlement, and approved media renditions. A takedown prevents new streaming/downloads and removes the track from future queue candidates through the defined client refresh process.

## 7. Ambient production and sound catalog

**SND-01 · P0/P1.** Use a hybrid workflow. Generate colored noise with band-limited, DC-free DSP. Use filtered noise and harmonics for fans and mechanical hum, and optionally procedural envelopes and event samples for rain, waves, wind, and fire. Use AI assets, field recordings, or approved licensed recordings where they sound more natural. Back all public assets with the same approval and rights workflow as music. Keep continuous bases independent from optional randomized birds, thunder, and crackles. Set restrained event gain and timing, and let users disable events entirely. Tag drones as pitched or unpitched, with key when known, and favor compatible tones in curated combinations.

| Library family | Long-term count | Examples |
|---|---:|---|
| Colored noise | 8 | White, pink, brown, deep brown, soft white, warm pink, grey, dark |
| Weather | 12 | Gentle and heavy rain, rain on glass/roof/tent/leaves/pavement, tropical rain, distant thunder, blizzard, gentle and mountain wind |
| Water | 10 | Gentle waves, deep surf, coast, stream, creek, river, waterfall, fountain, lake, underwater currents |
| Nature | 12 | Quiet forest, pine wind, autumn leaves, bamboo, morning and distant birds, crickets, cicadas, jungle, desert breeze, meadow, snow forest |
| Indoor/mechanical | 14 | Ceiling and box fans, purifier, A/C, HVAC, fireplace, stove, candle, room tone, computer fan, ventilation, vinyl, aquarium filter, humidifier |
| Transportation | 10 | Aircraft cabin and engine hum, passenger/night/electric trains, road, car rain, ship cabin, sailing vessel, submarine |
| Atmospheric/sci-fi | 14 | Orbital and starship ambience, lab, deep space, underwater station, lunar habitat, electrical hum, planetary storm |
| Drones | 12 | Analog drone, harmonics, atmospheric pads, evolving texture, shimmer, granular/tape textures |
| Quiet work rooms | 8 | Library, office, rainy café without voices, cabin, empty lecture hall, hotel, studio, city apartment |

Target 100 selectable sounds over time. Proposed P0 scope is a representative set spanning the nine families, including pink/brown noise, multiple rain textures, waves, stream, forest, fan, fire, cabin or train ambience, and spacecraft ventilation. Set a fixed launch count after audition and budget review.

**SND-02 · P0.** Prompts specify source, listening perspective, intensity/spectrum, conditions, variation, seamless loop intent, and exclusions. Example: soft light rain heard from inside a quiet room through closed glass, with gently muffled detail and diffuse stable texture. Exclude voices, music unless explicitly tonal, announcements, alarms, abrupt events, hard impacts, and obvious endings. Prepare variations with overlapped, correlation-appropriate fades and authored loop points. Rotate compatible variants without repetitive signatures. Target fan/ventilation 30–60s × 2–3, rain/fire/transport/sci-fi 60–180s × 3–4 where warranted, flowing water 60–120s × 3, ocean/forest/drones 120–300s × 3–4. Procedural sources can run continuously.

**SND-03 · P0.** Starting media settings are WAV masters at 48 kHz and up to 24-bit where supported by the source, AAC or Opus according to platform, 96–128 kbps standard and 192 kbps high quality, plus measured low-bandwidth options. Initially target no more than -2 dBTP for masters and validate decoded and mixed peak headroom separately. Use approximately 2–8s variation crossfades and 0.3–2s start/stop fades as auditioned. Keep ambient beds generally quieter than music and set loudness by listening tests. Trim unwanted silence, DC and artifacts, test phase/mono, decoder padding, real headphones, and extended loop repetition. Store family, perspective, loop points, variations, event bindings, duration, tone/pitch, codecs, QA and rights metadata.

**Acceptance.** Rain, fan, and ocean play through multiple variation boundaries without audible gaps or conspicuous repetition. A transport asset with an announcement is rejected. Disabling thunder stops future thunder events while rain continues. A pitched drone can be excluded from an incompatible curated combination. No layer restarts at a music transition.

## 8. Personal listening tools

- **PR-01 · P0/P1.** Save favorite tracks/stations and resume the last session locally at launch. Add named listening profiles that snapshot station or criteria, Map, volumes, background layers, event controls, visuals, acoustics, timer, and listening policy as supported. Include curated profiles such as Rainy Night Studio, Coding at 2 AM, Mountain Retreat, Quiet Office, First Class Cabin, Forest Library, Desert Workshop, and Underwater Observatory. Profiles can optionally activate by time of day with a manual override. Persist versioned profiles and handle removed or unavailable IDs.
- **PR-02 · P1.** Sound Shield selects masking recipes for office, nearby speech, airplane, household, or transit. Use options such as pink noise plus ventilation, shaped broadband noise, brown noise, or rain. Describe it as sound masking. Honor tier, layer caps, and gain limits. Include optional focus timer durations of 25, 45, 60, 90, 120 minutes, and unlimited. At expiry support continue, fade out, switch to a break soundscape, or subtle tone. Persist a deadline so background suspensions do not restart the timer.
- **PR-03 · P2.** Adaptive Flow learns preferences from opt-in context, favorites/skips, and optional feedback of Too distracting, Just right, or Not stimulating enough. Offer steady, gradual build, gradual wind-down, and adaptive curves with manual override. Operate from metadata and a weighted preference model. Explain suggested changes and provide reset and opt-out. Treat duration as a preference signal. Optional skip reasons include repetitive, energy too high/low, excessive percussion or melody, unwanted vocals, and poor quality.
- **PR-04 · P2/P3.** Dynamic soundscapes such as Living Rainstorm vary rain, wind, and optional events gradually. Offer freeze and disable. Share versioned configurations through links without media files, private library references, or listening history. Opening a link previews available components and handles inaccessible ones. Later support device-local audio import and loop preparation with explicit storage and deletion controls. Optional discovery themes can expand to relaxation and everyday listening while preserving voice-free published content.
- **Acceptance.** Save a profile, reopen it, and compare every supported field. Manual selection overrides an automatic time-of-day transition. Timer expiry applies its selected outcome once, including after backgrounding. Turning off Adaptive Flow prevents automatic preference changes. A shared link contains configuration identifiers only and can open as a guest. A dynamic rain profile freezes at the selected mix without interrupting playback.

## 9. Pricing and entitlement

Proposed launch prices in USD are **Free at $0**, **Plus at $4.99/month**, and **Plus at $29.99/year**. These are product hypotheses. Validate conversion, delivery costs, generation/editing expense, refund/support overhead, and net proceeds before changing prices or introducing new offers.

| Capability | Free | Plus |
|---|---|---|
| Listening | Unlimited within the free catalog | Full published catalog |
| Discovery | Browse all basic categories, choose eligible stations, basic intensity and full two-axis Map | Advanced combined Map filters, custom radio, familiarity and Adaptive Flow as released |
| Mixer | Music plus one basic sound, or that sound alone | Up to four eligible ambient layers, advanced controls as released |
| Visuals | Basic static environments and display modes | Full environment library, animated scenes and optional acoustics as released |
| Persistence | Resume last selection and basic favorites | Named custom environments and unlimited saved configurations |
| Downloads | Streaming | Offline listening as released |

Guest playback precedes checkout. Use provider/store billing and a shared entitlement model with authoritative receipt or purchase verification, account linking where needed, restore purchases, billing management, and refund/expiry reconciliation. Enforce catalog and layer permissions across native/web and downloads. On expiry or downgrade, surface affected components and preserve the saved configuration so it can be restored with access. Use available audio and scenery for a free-tier playback fallback. Proposed rule for existing sessions is to apply a smooth entitled fallback at the next appropriate boundary. Decide service rules for offline grace, device limits, and account sync before billing launch. Verify current platform requirements during implementation.

Deferred commercial experiments include family at $44.99/year, limited founding lifetime at $59.99–89.99, business at $24–30 per user/year, and permanent offline sound packs around $9.99. Keep these out of launch checkout.

**Acceptance.** Guests can explore, play indefinitely, and reach every Map coordinate. Free cannot activate a second ambient layer. Plus unlocks entitled released capabilities on supported clients after verified purchase or restore. Duplicate billing events are idempotent. Expiry, refunds, stale clients, and offline entitlement states follow a documented test matrix. Downgrade preserves the user's saved settings and gracefully substitutes permitted playback.

## 10. Implementation sequence and release gates

1. **Audit Perchy and define shared boundaries.** Identify reusable playback, mixing, caching, catalog, generation, and rights tooling. Keep a separate public brand and app-specific catalog/entitlements. Quillfire Audio Engine is a proposed shared direction. Choose native and web stacks only after verifying repo constraints and measuring playback. Specify typed, versioned contracts for catalog manifests, session state, presets, media, and entitlements. Keep public catalog APIs independent from editorial tooling.
2. **Prove audio on device.** Build a vertical slice with two music transition voices and four independent ambient layers on native and web. Test screen-off, interruptions, route changes, tab suspension, slow networks, codec seams, and gain staging before expanding UI or batch production.
3. **Ship the core listening path.** Add guest home/resume, eligible catalog playback, quick mixer, accessible Map with latest-commit queue behavior, static full-screen artwork, favorites, and catalog QA. Add real launch media incrementally and run coverage reports. Keep selection state, playback state, and presentation state independent at their normal entry points.
4. **Complete public P0.** Integrate checkout and restore, measure hosting and audio delivery, verify rights, finish supported-platform QA, and validate the free experience with real catalog availability. Include obvious recovery for no audio, unsupported media, connectivity failure, and empty catalogs.
5. **Release P1, then P2 and P3.** Build advanced controls, profiles, offline, and Sound Shield on the proven mixer. Layer in acoustics, dynamic audio and visuals, and opt-in personalization with separate compatibility and performance gates.

### Test matrix and exit criteria

| Test layer | Coverage and exit criteria |
|---|---|
| Unit | Axis endpoints/orientation and coordinate normalization, deterministic ranking and tie breaks, filter/entitlement precedence, preference modes, gain curves, timed events, preset and schema migration, billing state machine |
| Integration | Delayed/out-of-order Map requests, queue prefetch and failed asset recovery, continuity across song/station switches, complete preset application, catalog re-import and takedown, checksum/eviction, purchase/restore/expiry |
| Device and browser | Supported iOS/Android versions on representative real phones, Bluetooth/headsets, calls/audio focus, lock-screen, route disconnect, sleep/resume, desktop Chrome/Edge/Firefox/Safari where supported, tablet and full-screen second monitor |
| Audio approval | Listen to transitions and actual encoded loops on headphones, speakers and mono. Verify voice-free output, base/event balance, max-gain mix, stereo/phase, clicks, silence detection, and uninterrupted ambient through repeated transitions |
| Accessibility and visuals | Mouse, keyboard, touch, and screen-reader map operation, independent labels/values, visible focus, contrast over artwork, responsive crops, reduced motion, full-screen exit, and controls after idle |
| Soak and resources | Run an eight-hour representative playback test with several stations and up to four layers including lock/background and network disruptions. Log interruptions, buffer gaps, silent failures, memory, asset retries, battery, and bandwidth. Set per-platform resource budgets from the audio spike before beta. Release requires no crash, no unrecovered nominal-playback stall, and no ambient reset caused by music transitions |
| Release | Signed-off rights and editorial quality, documented free and Plus inventory, device support matrix, vetted billing/restore, verified accessible core flow, no unresolved critical playback defects |

Telemetry should expose startup time, stalls, decoder errors, audio sink/clock stalls, track transitions, missing assets, and purchase recovery. Avoid recording mic audio, claiming productivity improvements, or collecting unnecessary listening history. Use explicit consent for personalization and separate operational telemetry from preference data. Report on content coverage and real-world reliability before tuning recommendation sophistication.

## 11. Assumptions and decisions to confirm

- P0 includes the Flow Map and static full-screen environments because the user singled them out. The exact artist roster, free subset, and 12-station selection remain editorial decisions.
- The 100-value axis representation, latest-commit behavior, two overlapping music voices, default distance ranking, and transparent fallbacks are implementation defaults. Tune crossfade duration, loudness, buffer limits, queue refresh rate, and map coverage thresholds using the playback spike and catalog audition.
- Native means iOS and Android, and desktop starts with the web player. OS support versions, streaming protocol, vendor, identity service, billing services, storage/CDN, and Perchy reuse depend on the repo and platform validation.
- Basic favorites and local resume are available to Free. Complete named profiles, advanced combinations, animated scenery, acoustics, and offline belong to Plus as they ship. Cross-device sync and download grace require a product decision before paid rollout.
- Catalog hours, prices, environment counts, and expansion counts are planning targets. Editorial suitability scores and feedback are listening preferences. Product copy should describe controls and experiences without promising cognitive outcomes.
- No source artwork is included. Create or commission original portrait and landscape assets after establishing style, crops, and rights.

## 12. Claude Code handoff

When implementation is authorized, inspect the repo and relevant Perchy components first. Translate the numbered requirements and acceptance criteria into milestones and report which paths already work, which need real-device validation, and what provider or product decisions block a release. Start with the layer-continuity playback spike, then complete the P0 vertical slice through ordinary guest and Plus entry points. Track scope changes against this document and keep later work independently shippable.
