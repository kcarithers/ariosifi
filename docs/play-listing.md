# Google Play listing

Paste into Play Console → Grow users → Store presence → Main store listing. Keep it in step with what the
app does today: Android and the web app only (no iOS yet), English only. Pricing (Kyle, 2026-12-12): 7-day free
trial with full use, then $9.99 a year; no free tier after the trial.
Media lives in `docs/play-store/` and is rebuilt with the scripts in `web/scripts/store-media/` (see the end).

## App name (30 max)

Ariosifi: Focus Music Map

## Short description (80 max)

Instrumental focus music and ambient sounds. No ads, no lyrics. 7 days free.

## Full description (4,000 max)

Ariosifi is instrumental music and ambient sound made for working, studying and focus, with no commercials and no lyrics. A whole year costs less than one month of a typical music streaming subscription.

Every song sits on a map by how much energy it has and how much attention it asks for. Hold anywhere on the map and the music moves there: lively background music for chores, quiet background for reading, or immersive tracks for deep work. Nothing in the catalog has lyrics or spoken words, so it stays out of the way of your thoughts.

THE MAP
• Every dot is a song, coloured by its station
• Hold a spot to steer by energy and attention, or draw a box or free shape around the music you want
• Shapes you draw are saved, so you can come back to them
• Eight living Looks that move with the music: Ripple, Sonar, Atoms, Constellation, Tide, Fireflies, Weave and Rain

20 STATIONS AND MORE WAYS TO BROWSE
• Piano and modern classical, instrumental jazz, lo-fi and downtempo, ambient and space ambient, bossa nova, acoustic folk, vintage synths, minimalism, Japanese and Middle Eastern fusion, instrumental rock and more
• Browse by station, genre, mood, energy, activity, instrument or environment
• Heart the songs and stations you love; mark a song "not for me" and it won't come back
• Turn whole stations off so they never play unless you pick them

AMBIANCE
• Layer up to four background sounds under the music: rain on glass, fireplace, gentle waves, flowing stream, wind, box fan, brown and pink noise and more
• Set each sound's level, or play ambiance on its own
• A simple mixer for all, music and ambiance

MY SOUND
• See how long you've listened today and overall, your most played songs and stations, and where your taste sits on the map
• History stays on your device

MADE FOR LONG SESSIONS
• Short crossfades between songs, playback that keeps going with the screen off, and controls on the lock screen
• A short first-run tour shows you how holding the map works

PRICING
• Try everything free for 7 days
• Then $9.99 a year for the full app: every station, Look, sound and feature
• No ads or commercials

About the music: every track is instrumental and was created with AI music tools, then reviewed and sorted into stations by hand. Tracks with any sung or spoken words are removed.

Also on the web at ariosifi.app.

## Keywords used (for reference)

focus music, study music, instrumental music, music for work, concentration, deep work, lo-fi, ambient, piano, jazz, background sounds, rain sounds, white noise, brown noise, calm, reading music

## Category and tags

Category: Music & Audio. Tags: Music, Productivity, Relaxation.

## Graphics (docs/play-store/)

| Asset | File | Size |
|---|---|---|
| App icon | `icon-512.png` | 512×512, 32-bit PNG |
| Feature graphic | `feature-graphic-1024x500.png` | 1024×500, 24-bit PNG |
| Phone screenshots (8) | `phone/01…08.png` | 1080×1920 (9:16) |
| 7-inch tablet screenshots (8) | `tablet-7/01…08.png` | 1152×2048 (9:16) |
| 10-inch tablet screenshots (8) | `tablet-10/01…08.png` | 1440×2560 (9:16) |
| Demo video (for YouTube) | `ariosifi-demo.mp4` | 1920×1080, 30 fps, about 41 s, AAC audio |

All screenshots are 9:16 and at least 1080 px, which Play asks for to be eligible for promotion. Tablet
sections need at least four each. Play wants no device frames and little overlaid text, so the shots are plain.

Screenshot order and alt text (140 max each):
1. `01-map` The music map: every dot is an instrumental song, placed by energy and attention.
2. `02-station` Ivory Hours picked: its outline shows where the station's piano tracks sit on the map.
3. `03-sonar` The Sonar look with the Velvet Room jazz station selected.
4. `04-weave` The Weave look linking songs across the Quiet Groove station.
5. `05-rain` The Rain look over the Bossa Breeze station.
6. `06-ambiance` Ambiance: rain, fireplace and wind layered under the music, each with its own level.
7. `07-my-sound` My Sound: listening time, songs heard and where your taste sits on the map.
8. `08-breakdown` My Sound breakdown: listening time per station.

## Preview video (YouTube)

Play takes a YouTube link: public or unlisted, ads off, embeddable, no timecode in the link. Only the first
30 seconds autoplay, so the app shows from the first frame.

YouTube title: Ariosifi: instrumental focus music on a map you can steer

YouTube description:
Ariosifi is instrumental focus music and ambient sound, with no commercials, laid out on a map by energy and attention. Hold anywhere to steer the mood, pick a station, genre or activity, layer rain or fire underneath, and see what helps you focus. No lyrics, just music. Try it free for 7 days, then $9.99 a year.
Music in this video is from the app's catalog: instrumental tracks created with AI music tools.
Try it at https://ariosifi.app

When uploading, answer YouTube's "altered or synthetic content" question for AI-generated music as YouTube
asks at the time.

## Rebuilding the media

From `web/`, with the original station MP3s unzipped somewhere (AUDIO_DIR):

```
VITE_MEDIA_BASE=/r2/spike/ npx vite build
AUDIO_DIR=~/zips node scripts/store-media/serve.mjs 4180 &      # app + catalog + audio from disk
node scripts/store-media/capture.mjs ../docs/play-store          # 24 screenshots
node scripts/store-media/branding.mjs ../docs/play-store         # icon + feature graphic
node scripts/store-media/video.mjs /tmp/video                    # phone footage + timeline
python3 -I scripts/store-media/compose.py /tmp/video ~/zips ../docs/play-store/ariosifi-demo.mp4
```

The server answers `/r2/spike/*` from `media/catalog.json` and the MP3s, so the shots show the real catalog
without the bucket. The screenshots start as a returning listener with sample listening history and a few
hearts (see `lib.mjs`), so My Sound has something to show.

## Also check

- Screenshots still match the current screens (map dropdowns, Looks list, Ambiance, My Sound).
- The Android launcher icon is still Capacitor's placeholder; it should match `icon-1024.png` before release.
- Data safety form: no account, no ads, listening history stays on the device.
- Pricing in the text must match the app before it goes live: the 7-day trial and the $9.99/year subscription have to be
  set up in Play Console and built into the app (today the app unlocks everything with no billing).
- Play asks listings not to name other apps or brands, so the value line compares to "a typical music streaming
  subscription" rather than naming YouTube or Spotify.
