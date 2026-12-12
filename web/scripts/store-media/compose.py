"""Builds the YouTube / Play demo video (1920x1080, 30 fps, H.264 + AAC) from video.mjs output.

The phone footage sits on the right, captions on the left, then an end card. The soundtrack is rebuilt
from the same audio files the app played (timeline.json says which track started when, and where).

Usage: python3 -I compose.py TIMELINE_DIR AUDIO_DIR OUT.mp4
"""
import json, os, subprocess, sys
from bisect import bisect_right
from PIL import Image, ImageDraw, ImageFont, ImageFilter

src, audio_dir, out = sys.argv[1], sys.argv[2], sys.argv[3]
web = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
tl = json.load(open(os.path.join(src, 'timeline.json')))
frames, events = tl['frames'], tl['events']
end_t = next(e['t'] for e in events if e['type'] == 'end')

W, H, FPS = 1920, 1080, 30
OUTRO = 4.0
BG, PANEL, RAISED, INK, DIM, ACCENT = '#0f1819', '#172324', '#1f2e2f', '#eef2ec', '#a9b8b2', '#c5dba8'
F = '/usr/share/fonts/opentype/inter/'
font = lambda w, s: ImageFont.truetype(F + f'Inter-{w}.otf', s)
PULSE = [(2, 12), (5, 12), (8, 6), (12, 18), (16, 6), (19, 12), (22, 12)]


def mark(size):
    """The app logo: sage pulse line on a raised rounded square."""
    k = 4
    im = Image.new('RGBA', (size * k, size * k), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle([0, 0, size * k - 1, size * k - 1], radius=int(size * k * 0.29), fill=RAISED)
    s = size * k * 0.6 / 24
    o = size * k * 0.2
    pts = [(o + x * s, o + y * s) for x, y in PULSE]
    d.line(pts, fill=ACCENT, width=int(2 * s), joint='curve')
    for p in (pts[0], pts[-1]):
        r = s
        d.ellipse([p[0] - r, p[1] - r, p[0] + r, p[1] + r], fill=ACCENT)
    return im.resize((size, size), Image.LANCZOS)


def background():
    bg = Image.new('RGB', (W, H), BG)
    glow = Image.new('RGB', (W, H), BG)
    ImageDraw.Draw(glow).ellipse([900, -200, 2100, 1300], fill='#1a2a2b')
    bg = Image.blend(bg, glow.filter(ImageFilter.GaussianBlur(220)), 1.0)
    d = ImageDraw.Draw(bg)
    m = mark(72)
    bg.paste(m, (150, 96), m)
    d.text((244, 132), 'ariosifi', font=font('Bold', 52), fill=INK, anchor='lm')
    wdt = d.textlength('ariosifi', font=font('Bold', 52))
    d.text((244 + wdt, 132), '.', font=font('Bold', 52), fill=ACCENT, anchor='lm')
    d.text((150, 960), 'Instrumental focus music  ·  ariosifi.app', font=font('Medium', 30), fill=DIM, anchor='lm')
    return bg


def caption_img(text):
    im = Image.new('RGBA', (900, 400), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    f = font('Bold', 74)
    words, lines, cur = text.split(), [], ''
    for w in words:
        t = (cur + ' ' + w).strip()
        if d.textlength(t, font=f) > 860 and cur:
            lines.append(cur)
            cur = w
        else:
            cur = t
    lines.append(cur)
    y = 200 - len(lines) * 46
    for ln in lines:
        d.text((0, y), ln, font=f, fill=INK)
        y += 92
    return im


def outro():
    im = Image.new('RGB', (W, H), BG)
    d = ImageDraw.Draw(im)
    m = mark(170)
    im.paste(m, ((W - 170) // 2, 250), m)
    f = font('Bold', 110)
    wdt = d.textlength('ariosifi.', font=f)
    x = (W - wdt) / 2
    d.text((x, 560), 'ariosifi', font=f, fill=INK, anchor='lm')
    d.text((x + d.textlength('ariosifi', font=f), 560), '.', font=f, fill=ACCENT, anchor='lm')
    d.text((W / 2, 690), 'Find your quiet.', font=font('SemiBold', 58), fill=INK, anchor='mm')
    d.text((W / 2, 790), 'ariosifi.app', font=font('Medium', 38), fill=DIM, anchor='mm')
    return im


APP_H = 1000
APP_W = int(1080 * APP_H / 1920)
APP_X, APP_Y = W - APP_W - 190, (H - APP_H) // 2
mask = Image.new('L', (APP_W * 2, APP_H * 2), 0)
ImageDraw.Draw(mask).rounded_rectangle([0, 0, APP_W * 2 - 1, APP_H * 2 - 1], radius=72, fill=255)
mask = mask.resize((APP_W, APP_H), Image.LANCZOS)

base = background()
ImageDraw.Draw(base).rounded_rectangle([APP_X - 3, APP_Y - 3, APP_X + APP_W + 2, APP_Y + APP_H + 2], radius=40, outline='#2f4142', width=3)
caps = [(e['t'], caption_img(e['text'])) for e in events if e['type'] == 'caption']
cap_t = [c[0] for c in caps]
end_card = outro()
ft = [f['t'] for f in frames]

ff = subprocess.Popen(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{W}x{H}', '-r', str(FPS), '-i', '-',
                       '-c:v', 'libx264', '-preset', 'slow', '-crf', '16', '-pix_fmt', 'yuv420p', os.path.join(src, 'video-only.mp4')], stdin=subprocess.PIPE)
total = end_t + OUTRO
cache = {}
for n in range(int(total * FPS)):
    t = n / FPS
    tt = min(t, end_t)
    i = max(0, bisect_right(ft, tt) - 1)
    if i not in cache:
        cache.clear()
        cache[i] = Image.open(frames[i]['f']).convert('RGB').resize((APP_W, APP_H), Image.LANCZOS)
    fr = base.copy()
    fr.paste(cache[i], (APP_X, APP_Y), mask)
    c = bisect_right(cap_t, tt) - 1
    if c >= 0:
        start = cap_t[c]
        stop = cap_t[c + 1] if c + 1 < len(cap_t) else end_t
        a = min(1, (tt - start) / 0.45, max(0, (stop - tt) / 0.3))
        img = caps[c][1]
        if a < 1:
            img = img.copy()
            img.putalpha(img.getchannel('A').point(lambda v: int(v * a)))
        dy = int((1 - min(1, (tt - start) / 0.45)) * 24)
        fr.paste(img, (150, 340 + dy), img)
    if t > end_t - 0.6:
        fr = Image.blend(fr, end_card, min(1, (t - (end_t - 0.6)) / 0.9))
    ff.stdin.write(fr.tobytes())
ff.stdin.close()
ff.wait()

# ---- Soundtrack: the same files the app played, from where it played them ----
cat = json.load(open(os.path.join(web, 'media/catalog.json')))
mp3 = {}
for root, _, files in os.walk(audio_dir):
    for fn in files:
        if fn.lower().endswith('.mp3'):
            mp3.setdefault(fn, os.path.join(root, fn))
by_id = {t['id']: mp3.get((t.get('provenance') or {}).get('file', '')) for t in cat['tracks']}
tracks = [e for e in events if e['type'] == 'track']
inputs, filters = [], []
for k, e in enumerate(tracks):
    f = by_id.get(e['id'])
    if not f:
        sys.exit(f"no audio file for {e['id']}; re-record so every track played has its own file")
    start = e['t']
    stop = tracks[k + 1]['t'] if k + 1 < len(tracks) else total
    dur = stop - start + 0.8
    inputs += ['-ss', f"{e['pos']:.3f}", '-t', f'{dur:.3f}', '-i', f]
    fo = f'afade=t=out:st={dur - 0.8:.3f}:d=0.8,' if k + 1 < len(tracks) else f'afade=t=out:st={dur - 0.8 - 2.5:.3f}:d=2.5,'
    filters.append(f"[{k}:a]aresample=48000,afade=t=in:d=0.4,{fo}adelay={int(start * 1000)}:all=1[m{k}]")
n = len(tracks)
for e in [e for e in events if e['type'] == 'ambient']:
    f = os.path.join(web, 'public', 'media', 'ambient', e['id'] + '.m4a')
    inputs += ['-stream_loop', '-1', '-t', f"{total - e['t']:.3f}", '-i', f]
    filters.append(f"[{n}:a]aresample=48000,volume=0.35,afade=t=in:d=1.2,afade=t=out:st={total - e['t'] - 3:.3f}:d=2.5,adelay={int(e['t'] * 1000)}:all=1[m{n}]")
    n += 1
mix = ''.join(f'[m{k}]' for k in range(n))
filters.append(f'{mix}amix=inputs={n}:normalize=0:duration=longest,atrim=0:{total:.3f},loudnorm=I=-16:TP=-1.5[a]')
subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', *inputs, '-i', os.path.join(src, 'video-only.mp4'), '-filter_complex', ';'.join(filters),
                '-map', f'{n}:v', '-map', '[a]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-movflags', '+faststart', '-shortest', out], check=True)
print(out, f'{total:.1f} s')
