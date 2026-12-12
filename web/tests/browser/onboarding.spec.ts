import { expect, test } from '@playwright/test';

// A first-time listener: nothing in storage (Kyle 2026-12-11: a tester didn't know where to start).
test.use({ storageState: { cookies: [], origins: [] } });

test('First run: play pulses, a 3-step tour follows what you do, the steer hint goes after a hold, ? replays', async ({ page }) => {
  await page.goto('/?view=music');
  await expect(page.locator('body')).toHaveClass(/ob-unplayed/);
  const card = page.locator('.ob-card');
  await expect(card).toBeVisible();
  await expect(card.locator('.ob-n')).toHaveText('1 of 3');
  await expect(page.locator('#play')).toHaveClass(/ob-lit/);

  await page.click('#play'); // the tour moves on by itself
  await expect(card.locator('.ob-n')).toHaveText('2 of 3');
  await expect(page.locator('body')).not.toHaveClass(/ob-unplayed/);

  // A quick tap on the map changes nothing and says to hold.
  const box = (await page.locator('#flowmap .fm-plot').boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.7, box.y + box.height * 0.7);
  await expect(page.locator('.fm-holdtip')).toHaveClass(/shown/);
  // A real hold moves on and removes the hint.
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.6);
  await page.mouse.down();
  await page.waitForTimeout(1200);
  await page.mouse.up();
  await expect(card.locator('.ob-n')).toHaveText('3 of 3');
  await expect(page.locator('.ob-chip')).toHaveCount(0);
  await page.click('.ob-card [data-ob="next"]');
  await expect(card).toBeHidden();

  // Shown once.
  await page.reload();
  await page.waitForTimeout(800);
  await expect(card).toBeHidden();
  // ? replays it.
  await page.click('.ob-help');
  await expect(card.locator('.ob-n')).toHaveText('1 of 3');
  await page.click('.ob-card [data-ob="skip"]');
  await expect(card).toBeHidden();
});
