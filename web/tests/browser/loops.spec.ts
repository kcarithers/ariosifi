import { expect, test } from '@playwright/test';

// SND-03: decode the actual encoded loop files with the browser's own decoder, render across the loop
// seam, and compare the jump at the seam with ordinary sample-to-sample movement in the same file.
test('encoded ambient loops have no click at the loop seam', async ({ page }) => {
  await page.goto('/?view=discover');
  await page.click('#play');
  await page.waitForFunction(() => (window as any).__ariosifi?.engine);
  const results = await page.evaluate(async () => {
    const engine = (window as any).__ariosifi.engine;
    const cat = await (await fetch('catalog.json')).json();
    const out: any[] = [];
    for (const a of cat.ambient.filter((x: any) => x.kind === 'loop')) {
      const sr = 48000;
      const pre = 1.0, post = 1.0;
      const ctx = new OfflineAudioContext(2, Math.round((pre + post) * sr), sr);
      const buf = await engine.decode(a); // the engine's real decode path, seam healing included
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.loopStart = a.loopStart;
      src.loopEnd = a.loopEnd;
      src.connect(ctx.destination);
      src.start(0, a.loopEnd - pre); // seam lands at t = pre
      const r = await ctx.startRendering();
      const seam = Math.round(pre * sr);
      let seamStep = 0;
      const steps: number[] = [];
      for (let c = 0; c < 2; c++) {
        const d = r.getChannelData(c);
        for (let i = 1; i < d.length; i++) {
          const s = Math.abs(d[i] - d[i - 1]);
          if (Math.abs(i - seam) <= 48) seamStep = Math.max(seamStep, s);
          else steps.push(s);
        }
      }
      steps.sort((x, y) => x - y);
      const p999 = steps[Math.floor(steps.length * 0.999)];
      // decoded file vs declared loop: decoder padding must be absorbed by the lead-in
      out.push({ id: a.id, seamStep, p999, decodedSec: buf.duration, loopEnd: a.loopEnd });
    }
    return out;
  });
  console.table(results);
  for (const r of results) {
    expect(r.decodedSec).toBeGreaterThan(r.loopEnd);
    expect(r.seamStep).toBeLessThanOrEqual(r.p999 * 1.5);
  }
});
