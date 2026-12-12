import { expect, test } from '@playwright/test';

const A = (page: any, fn: string) => page.evaluate(`(() => { const sw = window.__ariosifi; return ${fn}; })()`);

test('Sections are Music, Ambiance, Mixer, My Sound (Scenes are off); no Home button; the logo opens Home', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.views button')).toHaveText(['Music', 'Ambiance', 'Mixer', 'My Sound']);
  await expect(page.locator('#view-home')).toBeVisible();
  await page.click('.views [data-view="music"]');
  await expect(page.locator('#dc-h')).toHaveText('Music');
  await page.click('#go-home');
  await expect(page.locator('#view-home')).toBeVisible();
  // Old links still work.
  await page.goto('/?view=discover');
  await expect(page.locator('#view-discover')).toBeVisible();
  await page.goto('/?view=scenes'); // Scenes are switched off: old links land on Music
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

test('Ambiance pre-mixes sounds in dropdown slots; the Mixer has All, Music, Ambiance; scenery never changes', async ({ page }) => {
  await page.goto('/?view=ambiance');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForFunction(() => (window as any).__ariosifi?.saved);
  const scene = await A(page, 'sw.saved.scene');
  const slots = page.locator('#amb-slots .amb-slot');
  await expect(slots).toHaveCount(4);
  // The default mix has rain in slot 1; add waves in slot 2, which starts playback (the choice is the gesture).
  await expect(slots.nth(0).locator('select')).toHaveValue('amb-rain-glass');
  await slots.nth(1).locator('select').selectOption('amb-ocean-waves');
  await page.waitForFunction(() => (window as any).__ariosifi.engine?.snapshot().layers[1]?.id === 'amb-ocean-waves', null, { timeout: 15000 });
  // A sound already in the mix isn't offered twice.
  await expect(slots.nth(2).locator('option[value="amb-rain-glass"]')).toHaveCount(0);
  // Each slot has its own level.
  await slots.nth(1).locator('input[type=range]').fill('0.2');
  expect(await A(page, 'sw.saved.layers[1].gain')).toBeCloseTo(0.2);
  expect(await A(page, 'sw.saved.scene')).toBe(scene);

  await page.click('.views [data-view="mixer"]');
  await expect(page.locator('#mix-rows .mix-pill')).toHaveText([/All/, /Music/, /Ambiance/]);
  await page.click('#mix-rows [data-bus="music"] .mix-pill');
  await expect(page.locator('#mix-rows [data-bus="music"]')).toHaveClass(/muted/);
  expect(await A(page, 'sw.saved.busMuted.music')).toBe(true);
  expect(await A(page, 'sw.saved.mode')).toBe('soundscapes'); // music muted = Ambiance only
  // Ambiance is now the last one on: it can't be muted too, so Mixer and Home stay in agreement.
  await page.click('#mix-rows [data-bus="ambient"] .mix-pill');
  await expect(page.locator('#mix-rows [data-bus="ambient"]')).not.toHaveClass(/muted/);
  expect(await A(page, 'sw.saved.busMuted.ambient')).toBeFalsy();
  expect(await A(page, 'sw.saved.mode')).toBe('soundscapes');
  await page.click('#mix-rows [data-bus="music"] .mix-pill');
  expect(await A(page, 'sw.saved.busMuted.music')).toBe(false);
  expect(await A(page, 'sw.saved.mode')).toBe('fusion');

  // Picking Music (as in full screen) mutes Ambiance in the Mixer; Fusion brings both back.
  await page.evaluate(() => { const r = document.querySelector<HTMLInputElement>('input[name=mode][value=music]')!; r.checked = true; r.dispatchEvent(new Event('change', { bubbles: true })); });
  await expect(page.locator('#mix-rows [data-bus="ambient"]')).toHaveClass(/muted/);
  await expect(page.locator('#mix-rows [data-bus="music"]')).not.toHaveClass(/muted/);
  await page.evaluate(() => { const r = document.querySelector<HTMLInputElement>('input[name=mode][value=fusion]')!; r.checked = true; r.dispatchEvent(new Event('change', { bubbles: true })); });
  await expect(page.locator('#mix-rows [data-bus="ambient"]')).not.toHaveClass(/muted/);

  // Clearing a slot takes the sound out.
  await page.click('.views [data-view="ambiance"]');
  await slots.nth(1).locator('select').selectOption('');
  await page.waitForFunction(() => !(window as any).__ariosifi.engine.snapshot().layers[1]);
});

test('My Sound shows what you heard and loved, by station and on the map; the station under the song plays that station', async ({ page }) => {
  await page.goto('/?view=music');
  await page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem('ariosifi.onboarded.v1', '1'); // first-run tour already seen
  });
  await page.reload();
  await page.click('#play');
  await page.waitForFunction(() => (window as any).__ariosifi?.engine?.current, null, { timeout: 15000 });
  await expect(page.locator('#now-sub')).toBeVisible();
  await expect(page.locator('#status')).toHaveAttribute('data-kind', 'mind'); // state of mind, not "Playing."
  await expect(page.locator('#status')).not.toHaveText('Playing.');
  const st = await A(page, 'sw.engine.current.station');
  await page.click('#now-sub');
  expect(await A(page, 'sw.saved.filters.stations')).toBe(st);
  await page.click('#fav-track');
  await page.waitForTimeout(1500);
  await page.click('.views [data-view="sound"]');
  await expect(page.locator('#ms-tiles .ms-tile')).toHaveCount(5);
  await expect(page.locator('#ms-map circle').first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight)).toBe(true); // one screen
  await page.selectOption('#ms-show', 'breakdown');
  await expect(page.locator('#ms-map')).toBeHidden();
  await expect(page.locator('#ms-rows .ms-row').first()).toContainText('♥ 1');
  await page.selectOption('#ms-by', 'instruments');
  await expect(page.locator('#ms-rows li').first()).toBeVisible();

  // Stations on / off: switching off the playing station moves on and it never comes back.
  await page.click('.views [data-view="sound"]');
  await page.selectOption('#ms-show', 'stations');
  await page.click(`#ms-stations [data-off-station="${st}"]`);
  await expect(page.locator(`#ms-stations [data-off-station="${st}"]`)).toHaveClass(/off/);
  expect(await A(page, 'JSON.parse(localStorage.getItem("ariosifi.favorites.v1")).offStations')).toEqual([st]);
  // Picked directly in Music it still plays; otherwise it never does.
  expect(await A(page, 'sw.pickNext()?.station')).toBe(st);
  const picks: string[] = await A(page, '(sw.saved.filters = {}, Array.from({ length: 30 }, () => sw.pickNext()?.station))');
  expect(picks).not.toContain(st);
  await page.click(`#ms-stations [data-off-station="${st}"]`);
  await expect(page.locator(`#ms-stations [data-off-station="${st}"]`)).not.toHaveClass(/off/);
});

test('Resume picks up mid-song where you left off', async ({ page }) => {
  await page.goto('/?view=music');
  await page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem('ariosifi.onboarded.v1', '1'); // first-run tour already seen
  });
  await page.reload();
  await page.click('#play');
  await page.waitForFunction(() => (window as any).__ariosifi?.engine?.current, null, { timeout: 15000 });
  await page.waitForFunction(() => !(window as any).__ariosifi.engine.transitioning);
  const id = await A(page, 'sw.engine.current.id');
  await page.evaluate(() => (window as any).__ariosifi.engine.seek(20));
  await page.waitForFunction(() => ((window as any).__ariosifi.saved.lastPos ?? 0) >= 19, null, { timeout: 5000 });
  await page.waitForTimeout(300);
  await page.reload();
  await expect(page.locator('#now')).toHaveText(/^Resume /);
  await page.click('#play');
  await page.waitForFunction(() => (window as any).__ariosifi?.engine?.current, null, { timeout: 15000 });
  expect(await A(page, 'sw.engine.current.id')).toBe(id);
  await page.waitForFunction(() => (window as any).__ariosifi.engine.position().time >= 18, null, { timeout: 6000 });
});
