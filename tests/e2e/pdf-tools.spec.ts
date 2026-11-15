import { readFileSync, statSync } from 'node:fs';
import { PDFDocument } from 'pdf-lib';
import { expect, test, type Page } from '@playwright/test';
import { addFiles, waitForHydration } from './helpers';

const PROCESS_TIMEOUT = 120_000;

async function processAll(page: Page) {
  await page.getByTestId('process').click();
  const items = page.getByTestId('queue-item');
  const n = await items.count();
  for (let i = 0; i < n; i++) await expect(items.nth(i)).toHaveAttribute('data-status', /done|error/, { timeout: PROCESS_TIMEOUT });
  for (let i = 0; i < n; i++) {
    if ((await items.nth(i).getAttribute('data-status')) === 'error') throw new Error(`Item ${i} failed: ${await items.nth(i).textContent()}`);
  }
}

async function downloadFirst(page: Page) {
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('download-one').first().click()]);
  const path = (await download.path())!;
  return { name: download.suggestedFilename(), path, size: statSync(path).size, bytes: readFileSync(path) };
}

async function loadPdf(bytes: Uint8Array, opts: { ignoreEncryption?: boolean } = {}) {
  return PDFDocument.load(bytes, { ...opts, updateMetadata: false });
}

test.describe('Image to PDF', () => {
  test('combines images into one PDF with a grid layout', async ({ page }) => {
    await page.goto('/image-to-pdf');
    await addFiles(page, ['large.png', 'photo.jpg', 'sample.heic']);
    await expect(page.getByTestId('move-down').first()).toBeVisible();
    await page.getByTestId('per-page').selectOption('2');
    await processAll(page);
    const dl = await downloadFirst(page);
    expect(dl.name).toBe('large-and-2-more.pdf');
    const doc = await loadPdf(dl.bytes);
    expect(doc.getPageCount()).toBe(2);
    // "Auto" orientation follows the first image (1200×900 → landscape A4).
    expect(doc.getPage(0).getWidth()).toBeCloseTo(841.89, 0);
    expect(doc.getPage(0).getHeight()).toBeCloseTo(595.28, 0);
  });

  test('page size "same as image" and compression', async ({ page }) => {
    await page.goto('/image-to-pdf');
    await addFiles(page, ['large.png']);
    await page.getByTestId('page-size').selectOption('fit');
    await page.getByTestId('compress-images').click();
    await processAll(page);
    const dl = await downloadFirst(page);
    const doc = await loadPdf(dl.bytes);
    expect(doc.getPageCount()).toBe(1);
    expect(doc.getPage(0).getWidth()).toBeCloseTo(900, 0); // 1200 px @ 96 DPI
    expect(dl.size).toBeLessThan(statSync(new URL('../fixtures/large.png', import.meta.url)).size);
  });
});

test.describe('Merge', () => {
  test('merges PDFs and an image in the chosen order', async ({ page }) => {
    await page.goto('/merge-pdf');
    await addFiles(page, ['sample.pdf', 'hundred-pages.pdf', 'sample.png']);
    // Move the image to the top.
    await page.getByTestId('queue-item').nth(2).getByTestId('move-up').click();
    await page.getByTestId('queue-item').nth(1).getByTestId('move-up').click();
    await expect(page.getByTestId('queue-item').first()).toContainText('sample.png');
    await processAll(page);
    const dl = await downloadFirst(page);
    expect(dl.name).toBe('merged.pdf');
    const doc = await loadPdf(dl.bytes);
    expect(doc.getPageCount()).toBe(104);
    expect(doc.getPage(0).getWidth()).toBe(64); // the PNG became the first page at its pixel size
  });
});

test.describe('Split', () => {
  test('every N pages produces a ZIP of parts', async ({ page }) => {
    await page.goto('/split-pdf');
    await addFiles(page, ['hundred-pages.pdf']);
    await page.getByRole('radio', { name: 'Every N pages' }).click();
    await page.getByTestId('split-n').fill('30');
    await processAll(page);
    await expect(page.getByTestId('output-note')).toContainText('4 files');
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('download-all').click()]);
    expect(download.suggestedFilename()).toBe('pixelfit-split-pdf.zip');
  });

  test('page ranges and selected pages from thumbnails', async ({ page }) => {
    await page.goto('/split-pdf');
    await addFiles(page, ['sample.pdf']);
    await page.getByTestId('split-ranges').fill('1-2,3');
    await processAll(page);
    await expect(page.getByTestId('output-note')).toContainText('2 files');
    let dl = await downloadFirst(page);
    expect(dl.name).toBe('sample-pages-1-2.pdf');
    expect((await loadPdf(dl.bytes)).getPageCount()).toBe(2);

    await page.getByRole('button', { name: 'Clear all' }).click();
    await addFiles(page, ['sample.pdf']);
    await page.getByRole('radio', { name: 'Selected pages' }).click();
    await expect(page.getByTestId('page-thumb')).toHaveCount(3);
    await page.locator('[data-testid="page-thumb"][data-page="1"]').click();
    await page.locator('[data-testid="page-thumb"][data-page="3"]').click();
    await processAll(page);
    dl = await downloadFirst(page);
    expect(dl.name).toBe('sample-pages-1_3.pdf');
    expect((await loadPdf(dl.bytes)).getPageCount()).toBe(2);
  });

  test('split by file size', async ({ page }) => {
    await page.goto('/split-pdf');
    await addFiles(page, ['images.pdf']);
    await page.getByRole('radio', { name: 'By file size' }).click();
    await page.getByTestId('split-size').fill('10'); // every page carries the 18 KB photo, so each page is its own part
    await processAll(page);
    await expect(page.getByTestId('output-note')).toContainText('3 files');
  });

  test('rejects an invalid range inline', async ({ page }) => {
    await page.goto('/split-pdf');
    await addFiles(page, ['sample.pdf']);
    await page.getByTestId('split-ranges').fill('7-9');
    await expect(page.getByRole('alert')).toContainText(/out of range/);
  });
});

test.describe('Organise', () => {
  test('delete, rotate, duplicate and insert blank pages', async ({ page }) => {
    await page.goto('/organize-pdf');
    await addFiles(page, ['sample.pdf']);
    const pages = page.getByTestId('organise-page');
    await expect(pages).toHaveCount(3);
    await pages.nth(1).getByTestId('page-delete').click();
    await expect(pages).toHaveCount(2);
    await pages.nth(0).getByTestId('page-rotate').click();
    await expect(pages.nth(0)).toHaveAttribute('data-rotate', '90');
    await pages.nth(1).getByTestId('page-duplicate').click();
    await pages.nth(0).getByTestId('page-blank').click();
    await expect(pages).toHaveCount(4);
    await expect(pages.nth(1)).toHaveAttribute('data-src', 'blank');
    await processAll(page);
    const dl = await downloadFirst(page);
    const doc = await loadPdf(dl.bytes);
    expect(doc.getPageCount()).toBe(4);
    expect(doc.getPage(0).getRotation().angle).toBe(90);
  });
});

test.describe('PDF to images', () => {
  test('renders selected pages at a DPI', async ({ page }) => {
    await page.goto('/pdf-to-jpg');
    await addFiles(page, ['sample.pdf']);
    await page.getByTestId('dpi').selectOption('72');
    await page.getByTestId('pages').fill('1-2');
    await processAll(page);
    await expect(page.getByTestId('output-note')).toContainText('2 pages');
    await expect(page.getByTestId('output-dims')).toContainText('612×792');
    const dl = await downloadFirst(page);
    expect(dl.name).toBe('sample-page-1.jpg');
    expect(dl.bytes[0]).toBe(0xff);
  });

  test('extracts embedded images', async ({ page }) => {
    await page.goto('/pdf-to-jpg');
    await addFiles(page, ['images.pdf']);
    await page.getByRole('radio', { name: /Extract embedded/ }).click();
    await processAll(page);
    await expect(page.getByTestId('output-note')).toContainText('1 image');
    const dl = await downloadFirst(page);
    expect(dl.name).toBe('images-image-1.jpg');
    expect(dl.size).toBe(statSync(new URL('../fixtures/photo.jpg', import.meta.url)).size);
  });

  test('reports when there are no embedded images', async ({ page }) => {
    await page.goto('/pdf-to-jpg');
    await addFiles(page, ['sample.pdf']);
    await page.getByRole('radio', { name: /Extract embedded/ }).click();
    await page.getByTestId('process').click();
    await expect(page.getByTestId('queue-item').first()).toHaveAttribute('data-status', 'error', { timeout: PROCESS_TIMEOUT });
    await expect(page.getByTestId('queue-item').first()).toContainText(/No embedded images/);
  });
});

test.describe('Compress PDF', () => {
  test('recompresses embedded photos and keeps text', async ({ page }) => {
    await page.goto('/compress-pdf');
    await addFiles(page, ['images.pdf']);
    await page.getByRole('radio', { name: /High/ }).click();
    await processAll(page);
    await expect(page.getByTestId('output-note')).toContainText(/1 image recompressed/);
    const dl = await downloadFirst(page);
    expect(dl.size).toBeLessThan(statSync(new URL('../fixtures/images.pdf', import.meta.url)).size);
    expect((await loadPdf(dl.bytes)).getPageCount()).toBe(3);
  });

  test('keeps the original when nothing shrinks', async ({ page }) => {
    await page.goto('/compress-pdf');
    await addFiles(page, ['sample.pdf']);
    await processAll(page);
    await expect(page.getByTestId('queue-item').first()).toContainText(/original kept|smaller|Same size/);
  });
});

test.describe('Rotate, numbers, watermark, metadata', () => {
  test('rotate pages', async ({ page }) => {
    await page.goto('/rotate-pdf');
    await addFiles(page, ['sample.pdf']);
    await page.getByRole('radio', { name: '180°' }).click();
    await page.getByTestId('pages').fill('2');
    await processAll(page);
    const doc = await loadPdf((await downloadFirst(page)).bytes);
    expect(doc.getPage(0).getRotation().angle).toBe(0);
    expect(doc.getPage(1).getRotation().angle).toBe(180);
  });

  test('page numbers and text watermark add content', async ({ page }) => {
    await page.goto('/add-page-numbers');
    await addFiles(page, ['sample.pdf']);
    await page.getByTestId('number-format').fill('Page {n} of {total}');
    await processAll(page);
    let dl = await downloadFirst(page);
    expect((await loadPdf(dl.bytes)).getPageCount()).toBe(3);
    const before = statSync(new URL('../fixtures/sample.pdf', import.meta.url)).size;
    expect(dl.size).toBeGreaterThan(before);

    await page.goto('/watermark-pdf');
    await addFiles(page, ['sample.pdf']);
    await page.getByTestId('watermark-text').fill('DRAFT');
    await page.getByTestId('watermark-position').selectOption('tile');
    await processAll(page);
    dl = await downloadFirst(page);
    expect(dl.size).toBeGreaterThan(before);
  });

  test('edit metadata', async ({ page }) => {
    await page.goto('/edit-pdf-metadata');
    await addFiles(page, ['images.pdf']);
    await expect(page.getByTestId('meta-title')).toHaveAttribute('placeholder', 'Fixture with images');
    await page.getByTestId('meta-title').fill('Renamed by test');
    await page.getByTestId('meta-author').fill('Playwright');
    await processAll(page);
    const doc = await loadPdf((await downloadFirst(page)).bytes);
    expect(doc.getTitle()).toBe('Renamed by test');
    expect(doc.getAuthor()).toBe('Playwright');
  });
});

test.describe('Protect and unlock', () => {
  test('encrypts with a password and decrypts it again', async ({ page }) => {
    test.setTimeout(240_000);
    await page.goto('/protect-pdf');
    await addFiles(page, ['sample.pdf']);
    await page.getByTestId('user-password').fill('s3cret');
    await processAll(page);
    const protectedDl = await downloadFirst(page);
    expect(protectedDl.name).toBe('sample-protected.pdf');
    await expect(loadPdf(protectedDl.bytes)).rejects.toThrow(/encrypted/i);

    await page.goto('/unlock-pdf');
    await waitForHydration(page);
    await page.getByTestId('file-input').setInputFiles({ name: 'sample-protected.pdf', mimeType: 'application/pdf', buffer: protectedDl.bytes });
    await expect(page.getByTestId('queue-item')).toHaveCount(1);
    await page.getByTestId('unlock-password').fill('wrong');
    await page.getByTestId('process').click();
    await expect(page.getByTestId('queue-item').first()).toHaveAttribute('data-status', 'error', { timeout: PROCESS_TIMEOUT });
    await expect(page.getByTestId('queue-item').first()).toContainText(/password/i);

    await page.getByTestId('unlock-password').fill('s3cret');
    await page.getByTestId('retry-all').click();
    await processAll(page);
    const unlocked = await downloadFirst(page);
    expect(unlocked.name).toBe('sample-protected-unlocked.pdf');
    const doc = await loadPdf(unlocked.bytes);
    expect(doc.getPageCount()).toBe(3);
  });

  test('other tools refuse a protected PDF with a helpful message', async ({ page }) => {
    await page.goto('/rotate-pdf');
    await addFiles(page, ['protected.pdf']);
    await expect(page.getByTestId('queue-item')).toHaveCount(0);
    await expect(page.getByRole('alert')).toContainText(/password-protected/);
  });
});
