import { expect, test } from '@playwright/test';

const A = (page: any, fn: string) => page.evaluate(`(() => { const sw = window.__ariosifi; return ${fn}; })()`);

test('Sections are Music, Ambiance, Mixer, Scenes; no Home button; the logo opens Home', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.views button')).toHaveText(['Music', 'Ambiance', 'Mixer', 'Scenes']);
  await expect(page.locator('#view-home')).toBeVisible();
  await page.click('.views [data-view="music"]');
  await expect(page.locator('#dc-h')).toHaveText('Music');
  await page.click('#go-home');
  await expect(page.locator('#view-home')).toBeVisible();
  // Old links still work.
  await page.goto('/?view=discover');
  await expect(page.locator('#view-discover')).toBeVisible();
});

test('Phones open on Music, not Home', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  await page.goto('http://localhost:4173/');
  await expect(page.locator('#view-discover')).toBeVisible();
  await expect(page.locator('#view-home')).toBeHidden();
  await ctx.close();
});

test('Ambiance layers sounds; the Mixer gets a row per sound; scenery never changes', async ({ page }) => {
  await page.goto('/?view=ambiance');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForFunction(() => (window as any).__ariosifi?.saved);
  const scene = await A(page, 'sw.saved.scene');
  // The default mix has rain on; add waves, which starts playback (the tap is the gesture).
  await expect(page.locator('.amb-tile[data-id="amb-rain-glass"]')).toHaveAttribute('aria-pressed', 'true');
  await page.click('.amb-tile[data-id="amb-ocean-waves"]');
  await expect(page.locator('.amb-tile[data-id="amb-ocean-waves"]')).toHaveAttribute('aria-pressed', 'true');
  await page.waitForFunction(() => (window as any).__ariosifi.engine?.snapshot().layers.some((l: any) => l?.id === 'amb-ocean-waves'), null, { timeout: 15000 });
  expect(await A(page, 'sw.saved.scene')).toBe(scene);

  await page.click('.views [data-view="mixer"]');
  await expect(page.locator('#mix-rows .mix-pill')).toHaveText([/All/, /Music/, /Ambiance/, /Rain on glass/, /Gentle waves/]);
  // Tap a name to mute it, tap again to unmute.
  await page.click('#mix-rows [data-bus="music"] .mix-pill');
  await expect(page.locator('#mix-rows [data-bus="music"]')).toHaveClass(/muted/);
  expect(await A(page, 'sw.saved.busMuted.music')).toBe(true);
  await page.click('#mix-rows [data-bus="music"] .mix-pill');
  expect(await A(page, 'sw.saved.busMuted.music')).toBe(false);
  // Turn waves off from the Mixer.
  await page.click('#layers .mix-row:has-text("Gentle waves") .mix-x');
  await expect(page.locator('#layers .mix-row')).toHaveCount(1);
  await page.waitForFunction(() => !(window as any).__ariosifi.engine.snapshot().layers.some((l: any) => l?.id === 'amb-ocean-waves'));
});
