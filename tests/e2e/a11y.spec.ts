import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { addFiles } from './helpers';

const PAGES = ['/', '/hi', '/resize-image', '/split-pdf', '/word-to-pdf', '/sign-pdf', '/passport-photo', '/fill-pdf-form', '/edit-pdf', '/remove-background', '/add-border', '/hi/resize-image', '/about', '/privacy', '/terms', '/contact'];

for (const path of PAGES) {
  test(`@a11y ${path} has no WCAG 2.2 AA violations`, async ({ page }) => {
    await page.goto(path);
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
      .exclude('astro-dev-toolbar')
      .analyze();
    expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
  });
}

test('@a11y tool page with queued and processed files has no violations', async ({ page }) => {
  await page.goto('/compress-image');
  await addFiles(page, ['sample.png', 'sample.pdf']);
  await page.getByTestId('process').click();
  await expect(page.getByTestId('queue-item').first()).toHaveAttribute('data-status', 'done', { timeout: 15_000 });
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
});

test('@a11y skip link and landmarks', async ({ page, isMobile, browserName }) => {
  test.skip(isMobile || browserName === 'webkit', 'Tab focus order is only meaningful with a hardware keyboard');
  await page.goto('/');
  await expect(page.getByRole('main')).toBeVisible();
  await expect(page.getByRole('contentinfo')).toBeVisible();
  await expect(page.getByRole('banner')).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: /skip to content/i })).toBeFocused();
});
