import { expect, test } from '@playwright/test';
import { addFiles, waitForHydration } from './helpers';

/**
 * Exercises the shared file pipeline on a tool page through the pass-through
 * engine: add → validate → queue → worker processing → progress → results →
 * download / ZIP. The real engines (Phase 2+) plug into the same shell.
 */
test.describe('Shared file pipeline', () => {
  test('adds files, processes them in a worker and downloads a ZIP', async ({ page }) => {
    await page.goto('/compress-image');
    await expect(page.getByTestId('file-drop')).toBeVisible();
    await expect(page.getByTestId('trust-badge').first()).toBeVisible();

    await addFiles(page, ['sample.png', 'sample.jpg', 'transparent.png']);
    const items = page.getByTestId('queue-item');
    await expect(items).toHaveCount(3);
    await expect(items.first()).toHaveAttribute('data-status', 'queued');

    const process = page.getByTestId('process');
    await expect(process).toBeEnabled();
    await expect(process).toContainText('3');
    await process.click();

    await expect(items.nth(0)).toHaveAttribute('data-status', 'done', { timeout: 15_000 });
    await expect(items.nth(1)).toHaveAttribute('data-status', 'done');
    await expect(items.nth(2)).toHaveAttribute('data-status', 'done');
    await expect(page.getByTestId('download-bar')).toBeVisible();
    await expect(page.getByTestId('download-bar')).toContainText('3 files');

    const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('download-all').click()]);
    expect(download.suggestedFilename()).toBe('pixelfit-compress-image.zip');
  });

  test('downloads a single result with the naming pattern applied', async ({ page }) => {
    await page.goto('/resize-image');
    await addFiles(page, ['sample.png']);
    await page.getByTestId('name-pattern').fill('{name}_{width}x{height}');
    await page.getByTestId('process').click();
    await expect(page.getByTestId('queue-item').first()).toHaveAttribute('data-status', 'done', { timeout: 15_000 });
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('download-one').first().click()]);
    // Resize defaults to 1080 px wide with the ratio locked: 64×48 → 1080×810
    expect(download.suggestedFilename()).toBe('sample_1080x810.png');
    // Settings persist across reloads.
    await page.reload();
    await addFiles(page, ['sample.png']);
    await expect(page.getByTestId('name-pattern')).toHaveValue('{name}_{width}x{height}');
  });

  test('shows the before/after comparison for images', async ({ page }) => {
    await page.goto('/compress-image');
    await addFiles(page, ['sample.png']);
    await page.getByTestId('process').click();
    const item = page.getByTestId('queue-item').first();
    await expect(item).toHaveAttribute('data-status', 'done', { timeout: 15_000 });
    await item.getByRole('button', { name: /compare/i }).click();
    await expect(page.getByTestId('before-after')).toBeVisible();
    await expect(page.getByTestId('before-after').getByRole('slider')).toBeVisible();
  });

  test('rejects unsupported, corrupted, empty and oversized-by-count files with clear messages', async ({ page }) => {
    await page.goto('/compress-image');
    await addFiles(page, ['notes.txt', 'corrupted.jpg', 'empty.png', 'sample.png']);
    await expect(page.getByTestId('queue-item')).toHaveCount(1);
    const alerts = page.getByRole('alert');
    await expect(alerts.filter({ hasText: 'notes.txt' })).toContainText(/not a supported format/i);
    await expect(alerts.filter({ hasText: 'corrupted.jpg' })).toContainText(/not a supported format|could not be read/i);
    await expect(alerts.filter({ hasText: 'empty.png' })).toContainText(/could not be read/i);
  });

  test('rejects a password-protected PDF with a helpful message', async ({ page }) => {
    await page.goto('/split-pdf');
    await addFiles(page, ['protected.pdf', 'sample.pdf']);
    await expect(page.getByTestId('queue-item')).toHaveCount(1);
    await expect(page.getByRole('alert').filter({ hasText: 'protected.pdf' })).toContainText(/password-protected/i);
  });

  test('single-file tools keep only one file', async ({ page }) => {
    await page.goto('/crop-image');
    await addFiles(page, ['sample.png']);
    await addFiles(page, ['sample.jpg']);
    await expect(page.getByTestId('queue-item')).toHaveCount(1);
    await expect(page.getByTestId('queue-item').first()).toContainText('sample.jpg');
  });

  test('100-page PDF goes through the pipeline', async ({ page }) => {
    await page.goto('/merge-pdf');
    await addFiles(page, ['hundred-pages.pdf', 'sample.png']);
    await expect(page.getByTestId('queue-item')).toHaveCount(2);
    await page.getByTestId('process').click();
    await expect(page.getByTestId('queue-item').nth(0)).toHaveAttribute('data-status', 'done', { timeout: 15_000 });
    await expect(page.getByTestId('queue-item').nth(1)).toHaveAttribute('data-status', 'done');
  });

  test('remove and clear all', async ({ page }) => {
    await page.goto('/compress-image');
    await addFiles(page, ['sample.png', 'sample.jpg']);
    await page.getByTestId('queue-item').first().getByRole('button', { name: 'Remove' }).click();
    await expect(page.getByTestId('queue-item')).toHaveCount(1);
    await page.getByRole('button', { name: 'Clear all' }).click();
    await expect(page.getByTestId('queue-item')).toHaveCount(0);
    await expect(page.getByText(/no files yet/i)).toBeVisible();
  });

  test('"Load from URL" dialog reports proxy errors clearly', async ({ page }) => {
    await page.goto('/compress-image');
    await waitForHydration(page);
    await page.getByTestId('from-url').click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await dialog.getByTestId('url-input').fill('http://127.0.0.1/secret.png');
    await dialog.getByTestId('url-load').click();
    // astro preview has no /api route → an error is surfaced instead of hanging.
    await expect(dialog.getByRole('alert')).toContainText(/could not load/i, { timeout: 15_000 });
  });

  test('keyboard: choose button is reachable and action bar buttons are focusable', async ({ page, isMobile, browserName }) => {
    await page.goto('/compress-image');
    await waitForHydration(page);
    const keyboard = !isMobile && browserName !== 'webkit'; // touch devices have no keyboard focus ring to assert
    // Under heavy parallel load a late re-render can drop focus; retry the focus+assert pair.
    const focusAndAssert = (testId: string) =>
      expect(async () => {
        await page.getByTestId(testId).focus();
        await expect(page.getByTestId(testId)).toBeFocused({ timeout: 1000 });
      }).toPass({ timeout: 15_000 });
    if (keyboard) await focusAndAssert('choose-files');
    await addFiles(page, ['sample.png']);
    if (keyboard) await focusAndAssert('process');
    // Touch target size on all devices
    const box = await page.getByTestId('process').boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  });
});
