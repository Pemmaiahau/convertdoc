import { expect, test } from '@playwright/test';
import { waitForHydration } from './helpers';

test.describe('Homepage', () => {
  test('renders the hero, trust badge and tool grid', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveTitle(/PixelFit/);
    await expect(page.getByRole('heading', { level: 1 })).toContainText(/stay on your device/i);
    await expect(page.getByTestId('trust-badge').first()).toContainText(/never leave your device/i);
    const cards = page.getByTestId('tool-card');
    await expect(cards.first()).toBeVisible();
    expect(await cards.count()).toBeGreaterThanOrEqual(25);
    // Category sections exist with anchors used by the nav.
    for (const id of ['image-tools', 'pdf-tools', 'office-tools']) {
      await expect(page.locator(`#${id}`)).toBeVisible();
    }
  });

  test('search filters tools by name, keyword and alias', async ({ page }) => {
    await page.goto('/');
    await waitForHydration(page);
    const search = page.getByTestId('tool-search');
    await search.fill('heic');
    const results = page.getByTestId('search-results').getByTestId('tool-card');
    await expect(results.first()).toBeVisible();
    const slugs = await results.evaluateAll((els) => els.map((e) => e.getAttribute('data-slug')));
    expect(slugs).toContain('convert-image');
    await search.fill('zzzz-no-such-tool');
    await expect(page.getByRole('status')).toContainText(/no tools match/i);
  });

  test('tool cards link to their pages', async ({ page }) => {
    await page.goto('/');
    await page.locator('[data-testid="tool-card"][data-slug="resize-image"]').click();
    await expect(page).toHaveURL(/\/resize-image$/);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Resize Image');
  });

  test('has no horizontal scroll', async ({ page }) => {
    await page.goto('/');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  });

  test('header navigation and footer links exist', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('footer').getByRole('link', { name: 'Privacy' })).toHaveAttribute('href', '/privacy');
    await expect(page.locator('footer').getByRole('link', { name: 'About' })).toHaveAttribute('href', '/about');
    await page.locator('footer').getByRole('link', { name: 'Privacy' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Privacy');
  });
});

test.describe('Theme and language', () => {
  test('theme toggle cycles light → dark → system and persists', async ({ page }) => {
    await page.goto('/');
    await waitForHydration(page);
    const toggle = page.getByTestId('theme-toggle');
    await expect(toggle).toHaveAttribute('data-mode', 'system');
    await toggle.click();
    await expect(toggle).toHaveAttribute('data-mode', 'light');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await toggle.click();
    await expect(toggle).toHaveAttribute('data-mode', 'dark');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.getByTestId('theme-toggle')).toHaveAttribute('data-mode', 'dark');
  });

  test('Hindi pages are served with lang="hi" and localised copy', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('link', { name: /हिन्दी/ }).click();
    await expect(page).toHaveURL(/\/hi$/);
    await expect(page.locator('html')).toHaveAttribute('lang', 'hi');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('इमेज और PDF');
    await page.goto('/hi/resize-image');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('रीसाइज़');
    // Switching back keeps the current page.
    await page.getByRole('link', { name: /English/ }).click();
    await expect(page).toHaveURL(/\/resize-image$/);
  });
});

test.describe('SEO', () => {
  test('tool page has canonical, hreflang, description and JSON-LD', async ({ page }) => {
    await page.goto('/split-pdf');
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', /\/split-pdf$/);
    expect(await page.locator('link[rel="alternate"][hreflang="hi"]').getAttribute('href')).toMatch(/\/hi\/split-pdf$/);
    expect(await page.locator('meta[name="description"]').getAttribute('content')).toBeTruthy();
    const ld = await page.locator('script[type="application/ld+json"]').first().textContent();
    expect(ld).toContain('"FAQPage"');
    expect(ld).toContain('"HowTo"');
    await expect(page.getByRole('heading', { name: /frequently asked/i })).toBeVisible();
  });

  test('404 page', async ({ page }) => {
    const res = await page.goto('/this-does-not-exist');
    // astro preview serves 404.html with a 404 status
    expect(res?.status()).toBe(404);
    await expect(page.getByRole('heading', { level: 1 })).toContainText(/not found/i);
  });
});
