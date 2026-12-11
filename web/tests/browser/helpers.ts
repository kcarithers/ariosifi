import type { Page } from '@playwright/test';

/** Choose music on the one-screen Music view: Browse by (mode), then the choice ('' = any). Switches at once. */
export async function pick(page: Page, facet: string, value: string) {
  await page.selectOption('#mu-mode', facet);
  await page.selectOption('#mu-pick', value);
}
