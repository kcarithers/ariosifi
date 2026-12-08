import { expect, test } from '@playwright/test';

const snap = (page: any) => page.evaluate(() => (window as any).__ariosifi.engine.snapshot());

test('choosing Ancient Kingdoms moves music only; sounds keep playing; empty stations explain the gap', async ({ page }) => {
  await page.goto('/');
  await page.selectOption('#f-genres', 'Jazz');
  await page.click('#play');
  await page.waitForFunction(() => (window as any).__ariosifi?.engine?.current);
  await page.waitForTimeout(1500);
  const before = await snap(page);
  expect(before.layers[0]?.id).toBe('amb-rain-glass');

  // An empty combination keeps playback and says why.
  await page.selectOption('#f-stations', 'after-hours');
  await expect(page.locator('#status')).toContainText('No tracks match');
  await page.selectOption('#f-genres', '');
  await page.selectOption('#f-stations', 'ancient-kingdoms');
  await expect(page.locator('#station-info')).toContainText('ancient civilizations');
  await page.waitForFunction(() => (window as any).__ariosifi.engine.current?.station === 'ancient-kingdoms', null, { timeout: 20000 });

  const after = await snap(page);
  expect(after.layers[0].id).toBe('amb-rain-glass');
  expect(after.layers[0].startCount).toBe(before.layers[0].startCount);
  expect(await page.evaluate(() => (window as any).__ariosifi.saved.filters.stations)).toBe('ancient-kingdoms');
});

test('?station=ancient-kingdoms preselects the station', async ({ page }) => {
  await page.goto('/?station=ancient-kingdoms');
  await expect(page.locator('#f-stations')).toHaveValue('ancient-kingdoms');
});
