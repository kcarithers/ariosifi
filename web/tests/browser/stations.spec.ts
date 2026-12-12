import { expect, test } from '@playwright/test';
import { pick } from './helpers';

const snap = (page: any) => page.evaluate(() => (window as any).__ariosifi.engine.snapshot());

test('choosing Ancient Kingdoms moves music only; sounds keep playing', async ({ page }) => {
  await page.goto('/?view=discover');
  await pick(page, 'genres', 'Jazz'); // OK starts playback
  await page.waitForFunction(() => (window as any).__ariosifi?.engine?.current);
  await page.waitForTimeout(1500);
  const before = await snap(page);
  expect(before.layers[0]?.id).toBe('amb-rain-glass');

  await pick(page, 'stations', 'ancient-kingdoms');
  await page.waitForFunction(() => (window as any).__ariosifi.engine.current?.station === 'ancient-kingdoms', null, { timeout: 20000 });

  const after = await snap(page);
  expect(after.layers[0].id).toBe('amb-rain-glass');
  expect(after.layers[0].startCount).toBe(before.layers[0].startCount);
  // One Discover option at a time: the station replaced the genre.
  const filters = await page.evaluate(() => (window as any).__ariosifi.saved.filters);
  expect(filters.stations).toBe('ancient-kingdoms');
  expect(filters.genres).toBe('');
});

test('Music is one screen: four dropdowns over one map that stays put', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?view=music');
  for (const id of ['#mu-mode', '#mu-pick', '#mu-look', '#mu-tool']) await expect(page.locator(id)).toBeVisible();
  await expect(page.locator('#view-discover .dc-tabs')).toHaveCount(0);
  await expect(page.locator('.fm-plot')).toBeVisible();
  await expect(page.locator('.chip:visible')).toHaveCount(0);
  await expect(page.locator('.fm-modes')).toBeHidden(); // the tool dropdown replaces these
  // Looks: Ripple, Sonar, Atoms and Constellation (your listening path) are separate options.
  await expect(page.locator('#mu-look option')).toHaveText(['Ripple', 'Sonar', 'Atoms', 'Constellation', 'Tide', 'Fireflies', 'Weave', 'Rain']);
  await page.selectOption('#mu-look', 'constellation');
  expect(await page.evaluate(() => (window as any).__ariosifi.map.sky.style)).toBe('constellation');
  await page.selectOption('#mu-look', 'ripple');
  const y0 = (await page.locator('.fm-plot').boundingBox())!.y;
  await page.mouse.move(200, 300);
  await page.mouse.wheel(0, 900);
  await page.waitForTimeout(300);
  expect((await page.locator('.fm-plot').boundingBox())!.y).toBe(y0);
  // Mode changes only recolor the map; the choice dropdown follows the mode.
  await page.selectOption('#mu-mode', 'moods');
  await expect(page.locator('#mu-pick option').first()).toHaveText('Any mood');
  expect(await page.evaluate(() => (window as any).__ariosifi.saved.filters.moods)).toBe('');
  // Look and tool.
  await page.selectOption('#mu-look', 'sonar');
  await expect(page.locator('#flowmap .fm-sky')).toHaveAttribute('data-style', 'sonar');
  await page.selectOption('#mu-tool', 'box');
  await expect(page.locator('.fm-plot')).toHaveAttribute('data-mode', 'box');
});

test('Picking a choice switches right away; a song that already fits keeps playing', async ({ page }) => {
  await page.goto('/?view=music');
  await page.click('#play');
  await page.waitForFunction(() => (window as any).__ariosifi?.engine?.current);
  await page.waitForFunction(() => !(window as any).__ariosifi.engine.transitioning);
  const cur = await page.evaluate(() => (window as any).__ariosifi.engine.current);
  await pick(page, 'stations', cur.station);
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => (window as any).__ariosifi.engine.current.id)).toBe(cur.id);
  await expect(page.locator('#status')).toContainText('keeps going');
  const other = cur.station === 'ancient-kingdoms' ? 'velvet-room' : 'ancient-kingdoms';
  await pick(page, 'stations', other);
  await page.waitForFunction((st) => (window as any).__ariosifi.engine.current?.station === st, other, { timeout: 4000 });
});

test('A choice starts playback when nothing is playing yet', async ({ page }) => {
  await page.goto('/?view=music');
  await pick(page, 'stations', 'ancient-kingdoms');
  await page.waitForFunction(() => (window as any).__ariosifi?.engine?.current?.station === 'ancient-kingdoms', null, { timeout: 8000 });
  await expect(page.locator('#play')).toHaveAttribute('aria-label', 'Pause');
});

test('?station=ancient-kingdoms preselects the station', async ({ page }) => {
  await page.goto('/?station=ancient-kingdoms');
  await expect(page.locator('#mu-mode')).toHaveValue('stations');
  await expect(page.locator('#mu-pick')).toHaveValue('ancient-kingdoms');
});

test('player bar: position moves, seek jumps, next and back return to the same track', async ({ page }) => {
  await page.goto('/?view=discover');
  await page.click('#play');
  await page.waitForFunction(() => (window as any).__ariosifi?.engine?.current);
  await expect(page.locator('#play')).toHaveAttribute('aria-label', 'Pause');
  await page.waitForTimeout(1500);
  const first = await page.evaluate(() => (window as any).__ariosifi.engine.current.id);
  const t1 = Number(await page.locator('#seek').inputValue());
  expect(t1).toBeGreaterThan(0.5);
  expect(Number(await page.locator('#seek').getAttribute('max'))).toBeGreaterThan(10);

  await page.locator('#seek').evaluate((el: HTMLInputElement) => {
    el.value = '20';
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => (window as any).__ariosifi.engine.position().time)).toBeGreaterThan(19);

  await page.click('#skip');
  await page.waitForFunction((id) => (window as any).__ariosifi.engine.current?.id !== id, first);
  await page.waitForTimeout(3000);
  // Back twice: first press would restart only if >3 s in; seek to start so it goes to the previous track.
  await page.evaluate(() => (window as any).__ariosifi.engine.seek(0));
  await page.click('#prev');
  await page.waitForFunction((id) => (window as any).__ariosifi.engine.current?.id === id, first, { timeout: 10000 });

  await page.click('#play');
  await expect(page.locator('#play')).toHaveAttribute('aria-label', 'Play');
});
