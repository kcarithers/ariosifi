import { expect, test, type Page } from '@playwright/test';
import { pick } from './helpers';

// AU acceptance: Plus mix of jazz 70%, rain 35%, brown noise 15%, fireplace 10%. Change stations and skip
// across crossfades while every ambient playhead keeps advancing and no layer restarts.

const snap = (page: Page) => page.evaluate(() => (window as any).__ariosifi.engine.snapshot());
const meter = (page: Page, reset = false) => page.evaluate((r) => (window as any).__ariosifi.engine.readMeter(r), reset);

test('ambient layers survive music transitions; layer changes never move music', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('/?view=discover');
  await pick(page, 'genres', 'Jazz'); // OK starts playback
  await page.waitForFunction(() => (window as any).__ariosifi?.engine?.current);

  await page.evaluate(async () => {
    const sw = (window as any).__ariosifi;
    const e = sw.engine;
    e.crossfadeSec = 2;
    e.skipFadeSec = 1.5;
    const a = (id: string) => sw.catalog.ambient.find((x: any) => x.id === id);
    e.setMusicVolume(0.7);
    await e.setLayer(0, a('amb-rain-glass'), 0.35);
    await e.setLayer(1, a('amb-noise-brown'), 0.15);
    await e.setLayer(2, a('amb-fire-hearth'), 0.1);
    // keep references to the live source nodes so we can prove they are never replaced
    sw.nodes = [0, 1, 2].map((i) => e.layers[i].node);
  });
  await page.waitForTimeout(2000);
  await meter(page, true);

  const before = await snap(page);
  const starts = before.layers.slice(0, 3).map((l: any) => l.startCount);

  // Skip three times and change station (genre filter) once, letting each crossfade finish.
  const playheads: number[][] = [];
  for (let i = 0; i < 4; i++) {
    if (i === 2) {
      await pick(page, 'genres', 'Ambient');
    }
    await page.click('#skip');
    for (let k = 0; k < 6; k++) {
      await page.waitForTimeout(500);
      const s = await snap(page);
      playheads.push(s.layers.slice(0, 3).map((l: any) => l.playhead));
    }
  }
  const after = await snap(page);
  expect(after.transitions).toBeGreaterThanOrEqual(before.transitions + 4);
  expect(after.failedLoads).toBe(0);
  expect(after.layers.slice(0, 3).map((l: any) => l.startCount)).toEqual(starts);
  const same = await page.evaluate(() => {
    const sw = (window as any).__ariosifi;
    return [0, 1, 2].map((i) => sw.engine.layers[i].node === sw.nodes[i]);
  });
  expect(same).toEqual([true, true, true]);
  // Brown noise is procedural (a running clock); loops advance and wrap at their loop points only.
  const noise = playheads.map((p) => p[1]);
  for (let i = 1; i < noise.length; i++) expect(noise[i]).toBeGreaterThan(noise[i - 1]);

  const m = await meter(page, true);
  console.log('meter across transitions', m);
  expect(m.clipped).toBe(0);
  expect(m.longestSilenceSec).toBeLessThan(0.05);

  // Replace rain and mute fireplace: music must not move back or restart, other layers untouched.
  const t0 = (await snap(page)).music[(await snap(page)).activeVoice];
  await page.evaluate(async () => {
    const sw = (window as any).__ariosifi;
    const e = sw.engine;
    await e.setLayer(0, sw.catalog.ambient.find((x: any) => x.id === 'amb-ocean-waves'), 0.35);
    e.setLayerMute(2, true);
  });
  await page.waitForTimeout(1500);
  const s2 = await snap(page);
  const t1 = s2.music[s2.activeVoice];
  expect(t1.id).toBe(t0.id);
  expect(t1.time).toBeGreaterThan(t0.time + 1);
  expect(s2.layers[0].id).toBe('amb-ocean-waves');
  expect(s2.layers[0].startCount).toBe(starts[0] + 1);
  expect(s2.layers[1].startCount).toBe(starts[1]);
  expect(s2.layers[2].startCount).toBe(starts[2]);
  expect(s2.layers[2].muted).toBe(true);
  expect(s2.layers[2].gainPos).toBe(0.1); // gain preserved through mute
  expect(errors).toEqual([]);
});

test('Free allows one ambient layer; downgrade keeps settings and silences extras', async ({ page }) => {
  await page.goto('/?view=discover');
  await page.click('#play');
  await page.waitForFunction(() => (window as any).__ariosifi?.engine?.current);
  const r = await page.evaluate(async () => {
    const sw = (window as any).__ariosifi;
    const e = sw.engine;
    const a = (id: string) => sw.catalog.ambient.find((x: any) => x.id === id);
    e.setTier('free'); // the app opens everything for now; the engine still enforces plans for later
    const second = await e.setLayer(1, a('amb-fan-box'), 0.5);
    e.setTier('plus');
    const secondPlus = await e.setLayer(1, a('amb-fan-box'), 0.5);
    e.setTier('free');
    return { second, secondPlus, layers: e.snapshot().layers };
  });
  expect(r.second).toBe(false);
  expect(r.secondPlus).toBe(true);
  expect(r.layers[1].suspendedByTier).toBe(true);
  expect(r.layers[1].gainPos).toBe(0.5);
});

test('rapid Map drags commit once with the latest coordinates and stack no transitions', async ({ page }) => {
  await page.goto('/?view=discover');
  await page.click('#play');
  await page.waitForFunction(() => (window as any).__ariosifi?.engine?.current);
  await page.setViewportSize({ width: 1000, height: 1400 });
  await page.click('.dc-tabs [data-tab="flow"]');
  await page.locator('.fm-plot').scrollIntoViewIfNeeded();
  const box = (await page.locator('.fm-plot').boundingBox())!;
  const before = await page.evaluate(() => (window as any).__ariosifi.steer.commits);
  await page.mouse.move(box.x + 10, box.y + box.height - 10);
  await page.mouse.down();
  for (let i = 0; i <= 30; i++) await page.mouse.move(box.x + 10 + (i / 30) * (box.width - 20), box.y + box.height - 10 - (i / 30) * (box.height - 20));
  expect(await page.evaluate(() => (window as any).__ariosifi.steer.commits)).toBe(before); // dragging alone changes nothing
  await page.waitForTimeout(1150); // the 1 s hold
  await page.mouse.up();
  await page.waitForTimeout(400);
  const r = await page.evaluate(() => {
    const sw = (window as any).__ariosifi;
    return { commits: sw.steer.commits, target: sw.saved.target, transitioning: sw.engine.snapshot().transitioning };
  });
  expect(r.commits - before).toBe(1); // one commit, after the hold
  expect(r.target.attention).toBeGreaterThan(0.95);
  expect(r.target.energy).toBeGreaterThan(0.95);
  // keyboard reaches the corners too
  await page.locator('.fm-plot').focus();
  for (let i = 0; i < 10; i++) await page.keyboard.press('Shift+ArrowLeft');
  await page.keyboard.press('Shift+ArrowUp');
  const k = await page.evaluate(() => (window as any).__ariosifi.map.value);
  expect(k).toEqual({ attention: 0, energy: 1 });
});
