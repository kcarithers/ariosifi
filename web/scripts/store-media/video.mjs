// Records the demo video's app footage: a scripted phone session captured with the CDP screencast
// (sharp, device-pixel frames), plus a log of captions, the playing track and ambient layers over time,
// so compose.py can rebuild the soundtrack from the same audio files. Needs serve.mjs running.
// Usage: node scripts/store-media/video.mjs OUT_DIR
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BASE, launch, newContext, startMusic, pick, view, sleep } from './lib.mjs';

const OUT = process.argv[2] || '/tmp/video';
const FR = join(OUT, 'frames');
mkdirSync(FR, { recursive: true });

// Real 2.5× pixels (an emulated ratio would give the screencast CSS-size frames); phone-size layout via CDP.
const browser = await launch(['--window-size=900,1600', '--force-device-scale-factor=2.5']);
const ctx = await newContext(browser, { viewport: null });
const page = await ctx.newPage();
const cdp = await ctx.newCDPSession(page);
await cdp.send('Emulation.setDeviceMetricsOverride', { width: 432, height: 768, deviceScaleFactor: 0, mobile: true });

// A soft touch marker, so viewers can see where the finger is.
await page.addInitScript(() => {
  addEventListener('DOMContentLoaded', () => {
    const d = document.createElement('div');
    d.style.cssText = 'position:fixed;z-index:99999;width:44px;height:44px;margin:-22px 0 0 -22px;border-radius:50%;background:rgba(255,255,255,.28);border:2px solid rgba(255,255,255,.75);pointer-events:none;opacity:0;transition:opacity .15s, transform .15s;transform:scale(.7)';
    document.body.append(d);
    const show = (e, on) => { d.style.left = e.clientX + 'px'; d.style.top = e.clientY + 'px'; if (on !== undefined) { d.style.opacity = on ? '1' : '0'; d.style.transform = on ? 'scale(1)' : 'scale(.7)'; } };
    addEventListener('pointerdown', (e) => show(e, true), true);
    addEventListener('pointermove', (e) => show(e), true);
    addEventListener('pointerup', (e) => show(e, false), true);
  });
});

await startMusic(page);
// Only tracks whose own audio is on disk, so the soundtrack matches the title on screen.
const have = new Set(await (await fetch(new URL('/__store-media/have.json', BASE))).json());
const ensureReal = async () => {
  for (let i = 0; i < 12; i++) {
    const id = await page.evaluate(() => window.__ariosifi.engine.current?.id);
    if (have.has(id)) return;
    await page.click('#skip');
    await sleep(700);
  }
};
await ensureReal();
await page.selectOption('#mu-look', 'ripple');
await sleep(1500);

const frames = [];
cdp.on('Page.screencastFrame', async ({ data, metadata, sessionId }) => {
  const f = join(FR, `${String(frames.length).padStart(5, '0')}.jpg`);
  frames.push({ f, t: metadata.timestamp });
  writeFileSync(f, Buffer.from(data, 'base64'));
  await cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
});
const events = [];
let t0 = 0;
const now = () => Date.now() / 1000 - t0;
const caption = (text) => events.push({ t: now(), type: 'caption', text });
let lastTrack = null;
const poll = setInterval(async () => {
  try {
    const s = await page.evaluate(() => { const e = window.__ariosifi.engine; return { id: e.current?.id, pos: e.position().time }; });
    if (s.id && s.id !== lastTrack) { lastTrack = s.id; events.push({ t: now(), type: 'track', id: s.id, pos: s.pos }); }
  } catch {}
}, 100);

await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: 1080, maxHeight: 1920, everyNthFrame: 1 });
t0 = Date.now() / 1000;
events.push({ t: 0, type: 'start', wall: t0 });

// 1. The map, playing.
caption('Every dot is a song');
await sleep(4500);

// 2. Hold to steer by energy and attention.
caption('Hold anywhere to steer the mood');
const box = await page.locator('#flowmap').boundingBox();
const at = (fx, fy) => [box.x + box.width * fx, box.y + box.height * fy];
let [x, y] = at(0.3, 0.7);
await page.mouse.move(x, y);
await page.mouse.down();
await sleep(1400);
await page.mouse.up();
await sleep(500);
await ensureReal();
await sleep(2500);

// 3. Pick a station: its outline appears.
caption('Pick a station, genre, mood or activity');
await pick(page, 'stations', 'velvet-room');
await sleep(500);
await ensureReal();
await sleep(4000);

// 4. Looks.
caption('Eight living Looks that move with the music');
for (const look of ['sonar', 'fireflies', 'weave', 'tide']) {
  await page.selectOption('#mu-look', look);
  await sleep(2100);
}

// 5. Ambiance.
caption('Layer rain, fire or waves under any track');
await view(page, 'ambiance');
await sleep(900);
const sel = page.locator('#amb-slots select');
for (const [i, id] of ['amb-rain-glass', 'amb-fire-hearth'].entries()) {
  await sel.nth(i).selectOption(id);
  events.push({ t: now(), type: 'ambient', id });
  await sleep(1300);
}
await sleep(1600);

// 6. My Sound.
caption('See what helps you focus');
await view(page, 'sound');
await sleep(2600);
await page.selectOption('#ms-show', 'breakdown');
await sleep(2600);

// 7. Back to the map to close.
caption('No lyrics. Just focus.');
await view(page, 'music');
await page.selectOption('#mu-look', 'ripple');
await sleep(4000);

await cdp.send('Page.stopScreencast');
clearInterval(poll);
events.push({ t: now(), type: 'end' });
await sleep(300);
writeFileSync(join(OUT, 'timeline.json'), JSON.stringify({ frames: frames.map((x) => ({ f: x.f, t: x.t - t0 })), events }, null, 1));
console.log(`${frames.length} frames over ${now().toFixed(1)} s`);
await browser.close();
