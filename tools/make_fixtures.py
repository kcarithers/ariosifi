#!/usr/bin/env python3
"""Make synthetic, rights-free test media for the audio spike.

Music: short instrumental fixtures (chord pads, bass, soft percussion) at several tempos and
Map coordinates, so crossfades and ranking can be tested without real catalog media.
Ambient: seamless loops (rain, fan, ocean, fire). Each file holds a short lead-in, then the loop,
then a short tail, so the player loops between `lead` and `lead + len` and never hits decoder
padding (the same approach Perchy's tools/rainloops.py uses).

Run: python3 tools/make_fixtures.py  (needs numpy and ffmpeg)
Writes web/public/media/** and web/public/catalog.json.
"""
import json, pathlib, subprocess
import numpy as np

root = pathlib.Path(__file__).resolve().parent.parent
pub = root / 'web' / 'public'
SR = 48000
rng = np.random.default_rng(7)


def enc(x, dst, br='128k'):
    """Encode float stereo to AAC in .m4a. Peak kept under about -2 dBTP before encode."""
    x = x / max(1e-9, np.abs(x).max()) * 0.75
    dst.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '2', '-i', '-',
                    '-c:a', 'aac', '-b:a', br, '-map_metadata', '-1', str(dst)],
                   input=x.astype(np.float32).tobytes(), check=True)


def fade(x, a, b):
    n = len(x); ia, ib = int(a * SR), int(b * SR)
    env = np.ones(n)
    env[:ia] = np.sin(np.linspace(0, np.pi / 2, ia)) ** 2
    env[n - ib:] = np.cos(np.linspace(0, np.pi / 2, ib)) ** 2
    return x * env[:, None]


def note(f, dur, kind='pad'):
    t = np.arange(int(dur * SR)) / SR
    if kind == 'pad':
        s = sum(np.sin(2 * np.pi * f * k * t + rng.uniform(0, 6)) / k ** 1.6 for k in range(1, 6))
        env = np.minimum(1, t / 0.8) * np.minimum(1, (dur - t) / 0.8)
    elif kind == 'pluck':
        s = sum(np.sin(2 * np.pi * f * k * t) / k ** 1.2 for k in range(1, 5))
        env = np.exp(-t * 4)
    else:  # bass
        s = np.sin(2 * np.pi * f * t) + 0.3 * np.sin(4 * np.pi * f * t)
        env = np.exp(-t * 2.5)
    return s * env


PROGS = {
    'jazz': [[146.8, 174.6, 220.0, 261.6], [196.0, 246.9, 293.7, 349.2], [130.8, 164.8, 196.0, 246.9], [220.0, 261.6, 329.6, 392.0]],
    'ambient': [[110.0, 164.8, 220.0, 329.6], [98.0, 146.8, 196.0, 293.7]],
    'piano': [[261.6, 329.6, 392.0], [220.0, 261.6, 329.6], [174.6, 220.0, 261.6], [196.0, 246.9, 293.7]],
    'techno': [[110.0, 130.8, 164.8]],
}


def track(genre, bpm, dur, density, perc):
    n = int(dur * SR); out = np.zeros((n, 2))
    beat = 60 / bpm; prog = PROGS[genre]; bar = beat * 4
    t = 0.0; i = 0
    while t < dur:
        chord = prog[i % len(prog)]
        for j, f in enumerate(chord):
            s = note(f, min(bar * 1.05, dur - t), 'pad' if genre in ('ambient', 'jazz') else 'pluck')
            a = int(t * SR); s = s[: n - a]
            pan = 0.3 + 0.4 * (j / max(1, len(chord) - 1))
            out[a:a + len(s), 0] += s * (1 - pan) * 0.25; out[a:a + len(s), 1] += s * pan * 0.25
        if genre != 'ambient':
            b = note(chord[0] / 2, beat * 1.5, 'bass'); a = int(t * SR); b = b[: n - a]
            out[a:a + len(b)] += b[:, None] * 0.3
        t += bar; i += 1
    if perc > 0:  # soft hats / kick-ish thumps
        k = 0; t = 0.0
        while t < dur:
            a = int(t * SR)
            hl = int(0.05 * SR); h = rng.standard_normal(hl) * np.exp(-np.arange(hl) / (0.008 * SR))
            h = np.diff(h, prepend=0)  # brighter
            out[a:a + hl] += (h[: n - a] * perc * 0.12)[:, None]
            if k % 4 == 0:
                kl = int(0.25 * SR); tt = np.arange(kl) / SR
                kk = np.sin(2 * np.pi * (50 + 60 * np.exp(-tt * 30)) * tt) * np.exp(-tt * 12)
                out[a:a + kl] += (kk[: n - a] * perc * 0.5)[:, None]
            t += beat / (2 if density > 0.5 else 1); k += 1
    return fade(out, 1.5, 2.5)


MUSIC = [
    # id, title, genre, bpm, energy, attention, perc, station
    ('trk-velvet-01', 'Brushed Lamplight', 'jazz', 80, 0.35, 0.62, 0.5, 'velvet-room'),
    ('trk-velvet-02', 'Late Set Blue', 'jazz', 92, 0.55, 0.78, 0.7, 'velvet-room'),
    ('trk-velvet-03', 'Quiet Standards', 'jazz', 68, 0.22, 0.40, 0.3, 'velvet-room'),
    ('trk-cloud-01', 'Slow Horizon', 'ambient', 60, 0.10, 0.10, 0.0, 'cloud-drift'),
    ('trk-cloud-02', 'Thermal Layer', 'ambient', 60, 0.25, 0.20, 0.0, 'cloud-drift'),
    ('trk-ivory-01', 'Window Seat', 'piano', 66, 0.18, 0.70, 0.0, 'ivory-hours'),
    ('trk-digital-01', 'Steady Signal', 'techno', 118, 0.85, 0.18, 1.0, 'digital-current'),
    ('trk-digital-02', 'Grid Walk', 'techno', 122, 0.92, 0.35, 1.0, 'digital-current'),
]


def ambient(kind, L):
    n = int((L + 4) * SR)
    w = rng.standard_normal((n, 2))
    if kind == 'rain':  # pink-ish bed + droplets
        f = np.fft.rfft(w, axis=0); fr = np.fft.rfftfreq(n, 1 / SR)
        f *= (1 / np.sqrt(np.maximum(fr, 200)))[:, None] * (fr < 9000)[:, None]
        x = np.fft.irfft(f, n, axis=0)
        x /= np.abs(x).max()
        for _ in range(int(L * 25)):
            a = rng.integers(0, n - 2000); dl = 600
            d = rng.standard_normal(dl) * np.exp(-np.arange(dl) / 90) * rng.uniform(0.05, 0.2)
            x[a:a + dl, rng.integers(0, 2)] += d
    elif kind == 'fan':
        x = np.cumsum(w, axis=0); x -= np.convolve(x[:, 0], np.ones(4801) / 4801, 'same')[:, None]
        t = np.arange(n) / SR
        x = x / np.abs(x).max() + 0.08 * np.sin(2 * np.pi * 60 * t)[:, None] + 0.04 * np.sin(2 * np.pi * 120 * t)[:, None]
    elif kind == 'ocean':
        f = np.fft.rfft(w, axis=0); fr = np.fft.rfftfreq(n, 1 / SR)
        f *= (1 / np.maximum(fr, 40))[:, None] * (fr < 4000)[:, None]
        x = np.fft.irfft(f, n, axis=0); x /= np.abs(x).max()
        t = np.arange(n) / SR
        x *= (0.35 + 0.65 * (0.5 + 0.5 * np.sin(2 * np.pi * t / 9.0)) ** 2)[:, None]
    else:  # fire: low rumble + crackles
        f = np.fft.rfft(w, axis=0); fr = np.fft.rfftfreq(n, 1 / SR)
        f *= (1 / np.maximum(fr, 60))[:, None] * (fr < 1500)[:, None]
        x = np.fft.irfft(f, n, axis=0); x /= np.abs(x).max(); x *= 0.6
        for _ in range(int(L * 6)):
            a = rng.integers(0, n - 800); dl = 400
            x[a:a + dl] += (rng.standard_normal(dl) * np.exp(-np.arange(dl) / 40) * rng.uniform(0.2, 0.7))[:, None]
    return x


def loopify(x, L, X=2.0, lead=0.25, tail=0.5):
    s = int(1.0 * SR); ln = int(L * SR); nx = int(X * SR)
    loop = x[s:s + ln].copy(); ph = np.linspace(0, np.pi / 2, nx)[:, None]
    loop[:nx] = x[s:s + nx] * np.sin(ph) + x[s + ln:s + ln + nx] * np.cos(ph)  # end runs into start
    return np.concatenate([loop[-int(lead * SR):], loop, loop[:int(tail * SR)]]), lead


catalog = {'schemaVersion': 1, 'tracks': [], 'ambient': []}
for tid, title, genre, bpm, energy, attention, perc, station in MUSIC:
    dur = 45.0
    x = track(genre, bpm, dur, attention, perc)
    rel = f'media/music/{tid}.m4a'; enc(x, pub / rel)
    catalog['tracks'].append({'id': tid, 'title': title, 'genre': genre, 'station': station, 'bpm': bpm if genre != 'ambient' else None,
                              'energy': energy, 'attention': attention, 'durationSec': dur, 'url': rel, 'tier': 'free'})
    print(rel)
for aid, title, kind, L in [('amb-rain-glass', 'Rain on glass', 'rain', 30.0), ('amb-fan-box', 'Box fan', 'fan', 20.0),
                            ('amb-ocean-waves', 'Gentle waves', 'ocean', 36.0), ('amb-fire-hearth', 'Fireplace', 'fire', 24.0)]:
    y, lead = loopify(ambient(kind, L), L)
    rel = f'media/ambient/{aid}.m4a'; enc(y * 0.6 / max(1e-9, np.abs(y).max()), pub / rel, '128k')
    catalog['ambient'].append({'id': aid, 'title': title, 'kind': 'loop', 'url': rel, 'loopStart': lead, 'loopEnd': lead + L, 'tier': 'free'})
    print(rel)
catalog['ambient'] += [{'id': 'amb-noise-brown', 'title': 'Brown noise', 'kind': 'procedural', 'color': 'brown', 'tier': 'free'},
                       {'id': 'amb-noise-pink', 'title': 'Pink noise', 'kind': 'procedural', 'color': 'pink', 'tier': 'free'}]
(pub / 'catalog.json').write_text(json.dumps(catalog, indent=1))
print('catalog.json written')
