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
  await expect(page.locator('#station-info')).toContainText('ancient civilizations');
  await page.waitForFunction(() => (window as any).__ariosifi.engine.current?.station === 'ancient-kingdoms', null, { timeout: 20000 });

  const after = await snap(page);
  expect(after.layers[0].id).toBe('amb-rain-glass');
  expect(after.layers[0].startCount).toBe(before.layers[0].startCount);
  // One Discover option at a time: the station replaced the genre.
  const filters = await page.evaluate(() => (window as any).__ariosifi.saved.filters);
  expect(filters.stations).toBe('ancient-kingdoms');
  expect(filters.genres).toBe('');
});

test('Discover shows one option at a time and Flow Map is one of them', async ({ page }) => {
  await page.goto('/?view=discover');
  await page.click('.dc-tabs [data-tab="moods"]');
  await expect(page.locator('.chip[data-facet="moods"]').first()).toBeVisible();
  await expect(page.locator('.chip[data-facet="stations"]')).toHaveCount(0);
  await expect(page.locator('#flowmap')).toBeHidden();
  await page.click('.dc-tabs [data-tab="flow"]');
  await expect(page.locator('.fm-plot')).toBeVisible();
  await expect(page.locator('#dc-chips')).toBeHidden();
});

test('Discover asks first; Cancel changes nothing, OK switches right away', async ({ page }) => {
  await page.goto('/?view=discover');
  await page.click('#play');
  await page.waitForFunction(() => (window as any).__ariosifi?.engine?.current);
  await page.waitForTimeout(2000);
  const first = await page.evaluate(() => (window as any).__ariosifi.engine.current.id);

  await page.click('.chip[data-facet="stations"][data-value="ancient-kingdoms"]');
  await expect(page.locator('#confirm')).toBeVisible();
  await expect(page.locator('#confirm-msg')).toHaveText('Switch to Ancient Kingdoms?');
  await page.click('#confirm-cancel');
  await expect(page.locator('#confirm')).toBeHidden();
  expect(await page.evaluate(() => (window as any).__ariosifi.saved.filters.stations)).toBe('');
  expect(await page.evaluate(() => (window as any).__ariosifi.engine.current.id)).toBe(first);

  await page.click('.chip[data-facet="stations"][data-value="ancient-kingdoms"]');
  await page.click('#confirm-ok');
  // Immediate: the new station starts within a couple of seconds, not at the next phrase boundary.
  await page.waitForFunction(() => (window as any).__ariosifi.engine.current?.station === 'ancient-kingdoms', null, { timeout: 4000 });
  await expect(page.locator('#status')).toContainText('Now playing Ancient Kingdoms');
});

test('OK on a Discover choice starts playback when nothing is playing yet', async ({ page }) => {
  await page.goto('/?view=discover');
  await page.click('.chip[data-facet="stations"][data-value="ancient-kingdoms"]');
  await page.click('#confirm-ok');
  await page.waitForFunction(() => (window as any).__ariosifi?.engine?.current?.station === 'ancient-kingdoms', null, { timeout: 8000 });
  await expect(page.locator('#play')).toHaveAttribute('aria-label', 'Pause');
});

test('?station=ancient-kingdoms preselects the station', async ({ page }) => {
  await page.goto('/?station=ancient-kingdoms');
  await expect(page.locator('.chip.active[data-facet="stations"]')).toHaveAttribute('data-value', 'ancient-kingdoms');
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
