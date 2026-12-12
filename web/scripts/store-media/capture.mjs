// Google Play screenshots for phone, 7" tablet and 10" tablet (9:16 portrait, ≥1080 px: promo-eligible).
// Needs the store-media server running (serve.mjs) on BASE. Writes PNGs to OUT/<device>/NN-name.png.
// Usage: node scripts/store-media/capture.mjs [OUT]
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { launch, newContext, startMusic, pick, view, sleep } from './lib.mjs';

const OUT = process.argv[2] || 'store-media';
const DEVICES = [
  { name: 'phone', viewport: { width: 432, height: 768 }, deviceScaleFactor: 2.5 }, // 1080×1920
  { name: 'tablet-7', viewport: { width: 576, height: 1024 }, deviceScaleFactor: 2 }, // 1152×2048
  { name: 'tablet-10', viewport: { width: 720, height: 1280 }, deviceScaleFactor: 2 }, // 1440×2560
];

const SHOTS = [
  ['01-map', async () => {}],
  ['02-station', async (p) => { await pick(p, 'stations', 'ivory-hours'); await sleep(1500); }],
  ['03-sonar', async (p) => { await p.selectOption('#mu-look', 'sonar'); await pick(p, 'stations', 'velvet-room'); await sleep(2200); }],
  ['04-weave', async (p) => { await p.selectOption('#mu-look', 'weave'); await pick(p, 'stations', 'quiet-groove'); await sleep(3000); }],
  ['05-rain', async (p) => { await p.selectOption('#mu-look', 'rain'); await pick(p, 'stations', 'bossa-breeze'); await sleep(3500); }],
  ['06-ambiance', async (p) => {
    await view(p, 'ambiance');
    const sel = p.locator('#amb-slots select');
    for (const [i, id] of ['amb-rain-glass', 'amb-fire-hearth', 'amb-wind-gentle'].entries()) { await sel.nth(i).selectOption(id); await sleep(300); }
    await sleep(800);
  }],
  ['07-my-sound', async (p) => { await view(p, 'sound'); await p.selectOption('#ms-show', 'map'); await sleep(900); }],
  ['08-breakdown', async (p) => { await p.selectOption('#ms-show', 'breakdown'); await sleep(700); }],
];

const browser = await launch();
for (const d of DEVICES) {
  const dir = join(OUT, d.name);
  mkdirSync(dir, { recursive: true });
  const ctx = await newContext(browser, { viewport: d.viewport, deviceScaleFactor: d.deviceScaleFactor, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  await startMusic(page);
  await page.selectOption('#mu-look', 'ripple');
  await sleep(3500);
  for (const [name, setup] of SHOTS) {
    await setup(page);
    await page.screenshot({ path: join(dir, `${name}.png`) });
    console.log(d.name, name);
  }
  await ctx.close();
}
await browser.close();
