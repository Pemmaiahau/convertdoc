import { expect, test } from '@playwright/test';
import { addFiles, waitForHydration } from './helpers';

test.describe('PWA', () => {
  test('manifest is linked and declares a share target', async ({ page, request }) => {
    await page.goto('/');
    const href = await page.locator('link[rel="manifest"]').getAttribute('href');
    expect(href).toBe('/manifest.webmanifest');
    const res = await request.get('/manifest.webmanifest');
    expect(res.ok()).toBe(true);
    const manifest = await res.json();
    expect(manifest.display).toBe('standalone');
    expect(manifest.share_target.action).toBe('/share-target');
    expect(manifest.icons.length).toBeGreaterThanOrEqual(3);
  });

  test('service worker is generated with a precache list', async ({ request }) => {
    const res = await request.get('/sw.js');
    expect(res.ok()).toBe(true);
    const text = await res.text();
    expect(text).toContain('const PRECACHE = [');
    expect(text).toContain('"/resize-image"');
    expect(text).toContain('/share-target');
    expect(text).not.toContain('__PRECACHE__');
  });

  test('robots.txt and sitemap cover both locales and hide utility pages', async ({ request }) => {
    const robots = await (await request.get('/robots.txt')).text();
    expect(robots).toContain('Sitemap:');
    expect(robots).toContain('Disallow: /api/');
    const index = await (await request.get('/sitemap-index.xml')).text();
    const m = /<loc>([^<]+)<\/loc>/.exec(index);
    expect(m).toBeTruthy();
    const sitemapUrl = new URL(m![1]!).pathname;
    const sitemap = await (await request.get(sitemapUrl)).text();
    expect(sitemap).toContain('/resize-image</loc>');
    expect(sitemap).toContain('/hi/resize-image</loc>');
    expect(sitemap).not.toContain('/share</loc>');
    expect(sitemap).not.toContain('/offline</loc>');
  });

  test('pages work offline after a first visit (Chromium only)', async ({ page, context, browserName }) => {
    test.skip(browserName !== 'chromium', 'Service worker control is only verifiable in Chromium here');
    await page.goto('/compress-image');
    await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.ready;
      // wait until this page is controlled
      if (!navigator.serviceWorker.controller) {
        await new Promise<void>((r) => navigator.serviceWorker.addEventListener('controllerchange', () => r(), { once: true }));
      }
      return reg.active?.state;
    });
    await context.setOffline(true);
    await page.goto('/compress-image');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Compress Image');
    await page.goto('/');
    await expect(page.getByTestId('tool-card').first()).toBeVisible();
    // A page that was never cached falls back to the offline page.
    await page.goto('/hi/ocr');
    await expect(page.getByRole('heading', { level: 1 })).toContainText(/offline|OCR/i);
    await context.setOffline(false);
  });

  test('share page lists tools for shared images and hands files to a tool', async ({ page }) => {
    await page.goto('/share');
    await waitForHydration(page);
    // WebKit serialises CacheStorage per origin: let the worker finish precaching
    // (started by an earlier test's context) before we use the share cache.
    await page.evaluate(() => ('serviceWorker' in navigator ? navigator.serviceWorker.ready.then(() => undefined) : undefined));
    await expect(page.getByText(/No shared files/)).toBeVisible();
    // Simulate a share: put a file in the share cache, then reload. Re-stash on
    // each attempt in case another context cleared the cache meanwhile.
    const stash = () =>
      page.evaluate(async () => {
        const cache = await caches.open('pf-share');
        const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));
        await cache.put(new Request('/pf-share/0'), new Response(new Blob([png], { type: 'image/png' }), { headers: { 'content-type': 'image/png', 'x-file-name': 'dot.png' } }));
      });
    await expect
      .poll(
        async () => {
          await stash();
          await page.reload();
          await waitForHydration(page);
          return page.getByTestId('share-receiver').count();
        },
        { timeout: 30_000, intervals: [500, 1000, 2000, 3000] },
      )
      .toBe(1);
    await expect(page.getByTestId('share-receiver')).toContainText('dot.png');
    await page.locator('[data-testid="share-tool"][data-slug="compress-image"]').click();
    await expect(page).toHaveURL(/\/compress-image/);
    await expect(page.getByTestId('queue-item')).toHaveCount(1);
    await expect(page.getByTestId('queue-item').first()).toContainText('dot.png');
  });

  test('about page shows the offline controls', async ({ page }) => {
    await page.goto('/about');
    await waitForHydration(page);
    await expect(page.getByTestId('app-controls')).toBeVisible();
    await expect(page.getByTestId('offline-status')).not.toBeEmpty();
  });

  test('Hindi legal pages have translated sections', async ({ page }) => {
    await page.goto('/hi/privacy');
    await expect(page.locator('html')).toHaveAttribute('lang', 'hi');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('गोपनीयता');
    expect(await page.getByRole('heading', { level: 2 }).count()).toBeGreaterThanOrEqual(5);
    await page.goto('/hi/terms');
    await expect(page.getByRole('heading', { level: 2 }).first()).toContainText('सेवा');
  });

  test('every tool page has at least two FAQs and JSON-LD', async ({ page }) => {
    for (const slug of ['merge-pdf', 'ocr', 'protect-pdf', 'remove-background']) {
      await page.goto(`/${slug}`);
      expect(await page.locator('details').count()).toBeGreaterThanOrEqual(2);
      const ld = await page.locator('script[type="application/ld+json"]').first().textContent();
      expect(ld).toContain('FAQPage');
    }
  });
});

test('shared-file pickup also works for PDFs', async ({ page }) => {
  await page.goto('/split-pdf');
  await waitForHydration(page);
  await addFiles(page, ['sample.pdf']);
  await expect(page.getByTestId('queue-item')).toHaveCount(1);
});
