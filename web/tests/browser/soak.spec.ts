import { expect, test } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { pick } from './helpers';

// Soak test (section 10): long playback with four layers, regular skips, station changes, background
// (hidden) periods and network drops. Skipped unless SOAK_MINUTES is set, e.g.
//   SOAK_MINUTES=480 npx playwright test soak --trace off      (the eight-hour release run)
//   SOAK_MINUTES=10  npx playwright test soak --trace off      (a quick check)
// Writes test-results/soak-report.json. Release bar: no page errors, no ambient restarts caused by music,
// no silence gaps, music recovers after every network drop, bounded memory.
const MINUTES = Number(process.env.SOAK_MINUTES || 0);

test.skip(!MINUTES, 'set SOAK_MINUTES to run the soak test');

test('soak: hours of playback with skips, station changes, hidden tab and network drops', async ({ page, context }) => {
  test.setTimeout((MINUTES + 3) * 60_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('/?view=discover');
  await page.selectOption('#tier', 'plus');
  await pick(page, 'genres', 'Jazz');
  await page.waitForFunction(() => (window as any).__ariosifi?.engine?.current);
  await page.evaluate(async () => {
    const sw = (window as any).__ariosifi;
    const a = (id: string) => sw.catalog.ambient.find((x: any) => x.id === id);
    const e = sw.engine;
    e.crossfadeSec = 3;
    await e.setLayer(1, a('amb-noise-brown'), 0.15);
    await e.setLayer(2, a('amb-fire-hearth'), 0.1);
    await e.setLayer(3, a('amb-stream'), 0.1);
    await e.readMeter(true);
  });
  const snap = () => page.evaluate(() => (window as any).__ariosifi.engine.snapshot());
  const starts0 = (await snap()).layers.map((l: any) => l?.startCount);

  const stations = ['velvet-room', 'ancient-kingdoms', 'digital-current', 'cloud-drift', 'ivory-hours'];
  const samples: any[] = [];
  const events: string[] = [];
  const t0 = Date.now();
  const end = t0 + MINUTES * 60_000;
  let tick = 0;
  let other: any = null;
  while (Date.now() < end) {
    await page.waitForTimeout(5000);
    tick++;
    const min = (Date.now() - t0) / 60_000;
    if (tick % 5 === 0) {
      await page.click('#skip');
      events.push(`${min.toFixed(1)} skip`);
    }
    if (tick % 36 === 0) {
      const s = stations[(tick / 36) % stations.length];
      await pick(page, 'stations', s);
      events.push(`${min.toFixed(1)} station ${s}`);
    }
    // Hide the tab for ~50 s every 6 minutes by bringing another page to the front.
    if (tick % 72 === 20) {
      other = await context.newPage();
      await other.goto('about:blank');
      await other.bringToFront();
      events.push(`${min.toFixed(1)} hidden ${await page.evaluate(() => document.visibilityState)}`);
    }
    if (tick % 72 === 30 && other) {
      await other.close();
      other = null;
      await page.bringToFront();
      events.push(`${min.toFixed(1)} visible`);
    }
    // Drop the network for ~30 s every 8 minutes.
    if (tick % 96 === 48) {
      await page.route('**/media/music/**', (r) => r.abort('internetdisconnected'));
      await context.setOffline(true);
      events.push(`${min.toFixed(1)} offline`);
    }
    if (tick % 96 === 54) {
      await page.unroute('**/media/music/**');
      await context.setOffline(false);
      events.push(`${min.toFixed(1)} online`);
    }
    const s = await snap();
    const m = await page.evaluate(() => (window as any).__ariosifi.engine.readMeter(true));
    const heap = await page.evaluate(() => (performance as any).memory?.usedJSHeapSize ?? 0);
    samples.push({ min: +min.toFixed(2), track: s.music[s.activeVoice]?.id, transitions: s.transitions, stalls: s.stalls, failedLoads: s.failedLoads, starts: s.layers.map((l: any) => l?.startCount), clipped: m.clipped, silence: m.longestSilenceSec, heapMB: +(heap / 1e6).toFixed(1) });
  }
  await page.unroute('**/media/music/**').catch(() => undefined);
  await context.setOffline(false);
  // Music must be playing again shortly after the last disruption.
  await page.waitForFunction(() => {
    const e = (window as any).__ariosifi.engine;
    return e.current && !e.paused;
  }, null, { timeout: 90_000 });

  const last = samples[samples.length - 1];
  const heaps = samples.map((x) => x.heapMB).filter(Boolean);
  const report = {
    minutes: MINUTES,
    samples: samples.length,
    transitions: last.transitions,
    stalls: last.stalls,
    failedLoads: last.failedLoads,
    maxSilenceSec: Math.max(...samples.map((x) => x.silence ?? 0)),
    clippedSamples: samples.reduce((a, x) => a + (x.clipped ?? 0), 0),
    heapMB: { first: heaps[0], max: Math.max(...heaps), last: heaps[heaps.length - 1] },
    ambientRestarts: last.starts.map((n: number, i: number) => n - starts0[i]),
    errors,
    events,
  };
  mkdirSync('test-results', { recursive: true });
  writeFileSync('test-results/soak-report.json', JSON.stringify({ report, samples }, null, 1));
  console.log('soak report', JSON.stringify(report, null, 1));

  expect(errors).toEqual([]);
  expect(report.ambientRestarts).toEqual([0, 0, 0, 0]);
  expect(report.maxSilenceSec).toBeLessThan(0.1);
  expect(report.clippedSamples).toBe(0);
  expect(report.transitions).toBeGreaterThan(MINUTES); // roughly one skip or auto-advance every minute at least
  if (heaps.length > 2) expect(report.heapMB.max - report.heapMB.first).toBeLessThan(60);
});
