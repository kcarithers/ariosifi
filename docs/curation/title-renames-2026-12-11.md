# Track title renames: proposal (2026-12-11)

Live catalog: 185 Gemini tracks in 19 stations.

## What's repeated
- Exact repeats: "The Drafting Table" ×5 (Digital Current, Neural Drift, Quiet Groove, Velvet Room ×2), "Geometry of Thought" ×2, "Calculated Drift" ×2.
- Overused words: light 14, morning 13, sunlight 12, hour 9, afternoon 9, drafting 9, table 8, glass 8, geometry 5, measured 5, margin 4, coffee 4, blueprint(s) 4.
- Titles that don't sound like their station: "Glass Laboratory" (Orbital Silence), "Morning Rays at Noon" (Morning Current), "Paper and Oak" (Neural Drift), "Shoreline Drafting" (Pacific Flow).
- Gemini seems to fall back on an "office/desk/study" theme no matter which station it is in.

## Approach
- Rename only redundant or off-station titles (62 of 185). Distinctive titles stay.
- Each new title uses that station's own vocabulary (instruments, places, imagery) and is unique across the whole catalog.
- Track IDs, file URLs, favorites and history don't change (they key on the ID, not the title).
- The original Gemini title is kept in `provenance.geminiTitle`, so any rename can be undone.
- From now on, ingest flags a new title that repeats an existing one or reuses an overused word.

## Proposed renames

| Station | Current title | Proposed title |
|---|---|---|
| Amber Meridian | Sunrise on the Terrace | Saffron Caravan |
| Ancient Kingdoms | Blueprints of Antiquity | The Mason's Ledger |
| Ancient Kingdoms | Morning in the High Basin | Terraces of the High Kingdom |
| Bossa Breeze | Balcony at Midday | Samba for a Slow Street |
| Bossa Breeze | Slow Sun on the Terrace | Café Leblon |
| Clear Skies | Sunlight on the Valley | Mandolin Over the Ridge |
| Clear Skies | Seven AM in the Valley | Porch Swing Picking |
| Clear Skies | Veranda at Noon | Open Gate Farm Road |
| Cloud Drift | Sunlight on Ice | Weightless Halo |
| Digital Current | Calculated Drift | Signal Lock |
| Digital Current | Calculated Motion | Clockwork Current |
| Digital Current | Geometry of Thought | Vector Field |
| Digital Current | Impeccable Geometry | Circuit Run |
| Digital Current | Measured Motion | Steady State Engine |
| Digital Current | The Drafting Table | Night Shift Sequencer |
| Digital Current | The Measured Grid | Grid Runner |
| Ivory Hours | Morning at the Drafting Table | Etude in Soft Pedal |
| Ivory Hours | The Margin of the Page | Felt Hammers |
| Ivory Hours | The Unread Margin | Nocturne for Two Rooms |
| Ivory Hours | The Unwritten Margin | A Slow Waltz Indoors |
| Ivory Hours | Vellum & Margin | Cello Beside the Keys |
| Ivory Hours | The Empty Room at Dawn | Upright in the Hallway |
| Morning Current | Morning Rays at Noon | Sunrise Sequencer |
| Morning Current | Sunlight on the Drafting Table | Uplink at Dawn |
| Morning Current | The Eight AM Geometry | Clear Signal |
| Neural Drift | Geometry of Thought | Synapse Bloom |
| Neural Drift | The Drafting Table | Latent Space |
| Neural Drift | Blueprints for Clarity | Cortex Glow |
| Neural Drift | The Glass Chamber | Quiet Machine Dreams |
| Neural Drift | The Glass Corridor | Data Tide |
| Neural Drift | The Glass Horizon | Synthetic Dawn |
| Neural Drift | Paper and Oak | Holographic Memory |
| Nordic Stillness | Fjord at First Light | Nyckelharpa by the Fjord |
| Nordic Stillness | Glacial Morning Light | Midsummer Birch |
| Nordic Stillness | Low Light Through the Pines | Spruce and Woodsmoke |
| Nordic Stillness | Sunlight on the Low Valley | Hardanger Meadow |
| Open Roads | Morning in the Basin | Two-Lane Reverb |
| Open Roads | Sunday Morning Ascent | Tailwind |
| Orbital Silence | Calculated Drift | Lagrange Point |
| Orbital Silence | Glass Laboratory | Heliopause |
| Orbital Silence | Glass and Gravity | Gravity Well |
| Orbital Silence | Through the Glass Port | Far Side of Saturn |
| Pacific Flow | Shoreline Drafting | Reggae on the Lanai |
| Pacific Flow | Sunlight on the Floorboards | Steel Pan Siesta |
| Pacific Flow | Pacific Morning Light | Trade Wind Groove |
| Quiet Groove | Afternoon Blueprint | Clavinet Strut |
| Quiet Groove | Coffee at Eight | Wah Pedal Wednesday |
| Quiet Groove | Coffee at Ten | Rhodes on Main Street |
| Quiet Groove | Sunlight on the Desk | Hammond Hustle |
| Quiet Groove | The Drafting Table | Pocket Full of Bass |
| Quiet Groove | The Sunlit Draft | Uptown Shuffle |
| Sakura Rain | Morning at the Pavilion | Koto Under Maple |
| Sakura Rain | Sunlight on the Stone Pond | Shamisen in the Moss Garden |
| Soft Analog | Sunday Afternoon Calibration | Cassette Sunset |
| Soft Analog | Measured Hours | Oscillator Dreams |
| Unbroken | The Drafting Board | Loop Without End |
| Unbroken | Blueprints for Quiet | Pattern Engine |
| Unbroken | The Measured Hour | Phase Shift |
| Velvet Room | The Drafting Table | Brushes After Midnight |
| Velvet Room | The Drafting Table (2) | Upright Bass Conversation |
| Velvet Room | Afternoon Geometry | Cool Blue Swing |
| Velvet Room | The Sharpest Hour | Vibraphone After Dark |

Quiet Wonder (3 tracks) has no repeats, so nothing changes there. Pixelated Empire has no tracks in the library yet.

Note: tracks the audit later moves to another station get a new title that fits their new station at the same time.
