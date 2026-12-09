import type { Page } from '@playwright/test';

/** Choose a Discover option: open its tab, then tap the value chip ('' = any). */
export async function pick(page: Page, facet: string, value: string) {
  await page.click(`.dc-tabs [data-tab="${facet}"]`);
  await page.click(`.chip[data-facet="${facet}"][data-value="${value}"]`);
}
