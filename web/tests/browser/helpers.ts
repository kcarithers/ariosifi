import type { Page } from '@playwright/test';

/** Choose a Discover option: open its tab, tap the value chip ('' = any), then OK the confirm popup. */
export async function pick(page: Page, facet: string, value: string) {
  await page.click(`.dc-tabs [data-tab="${facet}"]`);
  await page.click(`.chip[data-facet="${facet}"][data-value="${value}"]`);
  await page.click('#confirm-ok');
}
