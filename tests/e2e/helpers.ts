import { isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';

export const fixture = (name: string) => (isAbsolute(name) ? name : fileURLToPath(new URL(`../fixtures/${name}`, import.meta.url)));

/** Wait until every Astro island on the page has hydrated (the `ssr` attribute is removed). */
export async function waitForHydration(page: Page) {
  await page.waitForFunction(() => !document.querySelector('astro-island[ssr]'), undefined, { timeout: 15_000 });
}

/** Add files through the hidden <input type=file>. */
export async function addFiles(page: Page, names: string[]) {
  await waitForHydration(page);
  const input = page.getByTestId('file-input');
  await input.setInputFiles(names.map(fixture));
}

export async function dismissNotices(page: Page) {
  const buttons = page.locator('[role="alert"] button, [role="status"] button');
  const n = await buttons.count();
  for (let i = n - 1; i >= 0; i--) await buttons.nth(i).click();
}
