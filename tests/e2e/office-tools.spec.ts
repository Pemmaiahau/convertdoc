import { readFileSync, statSync } from 'node:fs';
import JSZip from 'jszip';
import { PDFDocument } from 'pdf-lib';
import { expect, test, type Page } from '@playwright/test';
import { addFiles } from './helpers';

const PROCESS_TIMEOUT = 180_000;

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
  return { name: download.suggestedFilename(), size: statSync(path).size, bytes: readFileSync(path) };
}

const loadPdf = (bytes: Uint8Array) => PDFDocument.load(bytes, { updateMetadata: false });

test.describe('Word to PDF', () => {
  test('direct download renders every page as an image PDF', async ({ page }) => {
    test.setTimeout(240_000);
    await page.goto('/word-to-pdf');
    await addFiles(page, ['sample.docx']);
    await page.getByRole('radio', { name: 'Direct download' }).click();
    await processAll(page);
    const dl = await downloadFirst(page);
    expect(dl.name).toBe('sample.pdf');
    const doc = await loadPdf(dl.bytes);
    expect(doc.getPageCount()).toBe(2);
    expect(doc.getPage(0).getWidth()).toBeCloseTo(595, 0);
  });

  test('vector path opens the print flow and offers the HTML', async ({ page }) => {
    await page.goto('/word-to-pdf');
    await addFiles(page, ['sample.docx']);
    await expect(page.getByTestId('office-path')).toBeVisible();
    await processAll(page);
    await expect(page.getByTestId('output-note')).toContainText(/Print dialog/);
    const dl = await downloadFirst(page);
    expect(dl.name).toBe('sample.html');
    expect(dl.bytes.toString('utf8')).toContain('PixelFit Word fixture');
  });

  test('explains how to handle legacy .doc files', async ({ page }) => {
    await page.goto('/word-to-pdf');
    await addFiles(page, ['legacy.doc']);
    await expect(page.getByTestId('queue-item')).toHaveCount(0);
    await expect(page.getByRole('alert')).toContainText(/Save it as \.docx/);
  });
});

test.describe('Excel to PDF', () => {
  test('xlsx direct download in landscape with sheet selection', async ({ page }) => {
    test.setTimeout(240_000);
    await page.goto('/excel-to-pdf');
    await addFiles(page, ['sample.xlsx']);
    await page.getByRole('radio', { name: 'Direct download' }).click();
    await page.getByTestId('landscape').click();
    await expect(page.getByRole('checkbox', { name: 'Wide' })).toBeChecked();
    await processAll(page);
    const dl = await downloadFirst(page);
    expect(dl.name).toBe('sample.pdf');
    const doc = await loadPdf(dl.bytes);
    expect(doc.getPageCount()).toBeGreaterThanOrEqual(2);
    expect(doc.getPage(0).getWidth()).toBeCloseTo(841.89, 0);
  });

  test('csv direct download produces one page', async ({ page }) => {
    await page.goto('/excel-to-pdf');
    await addFiles(page, ['sample.csv']);
    await page.getByRole('radio', { name: 'Direct download' }).click();
    await processAll(page);
    const dl = await downloadFirst(page);
    expect((await loadPdf(dl.bytes)).getPageCount()).toBe(1);
  });
});

test.describe('PowerPoint to PDF', () => {
  test('lays out slides with pictures and wrapped text', async ({ page }) => {
    await page.goto('/powerpoint-to-pdf');
    await addFiles(page, ['sample.pptx']);
    await processAll(page);
    await expect(page.getByTestId('output-note')).toContainText(/2 slides/);
    const dl = await downloadFirst(page);
    const doc = await loadPdf(dl.bytes);
    expect(doc.getPageCount()).toBe(2);
    expect(doc.getPage(0).getWidth()).toBeCloseTo(960, 0);
    expect(doc.getPage(0).getHeight()).toBeCloseTo(540, 0);
    expect(dl.size).toBeGreaterThan(15_000); // includes the embedded photo
  });
});

test.describe('PDF to Word', () => {
  test('text mode rebuilds paragraphs', async ({ page }) => {
    await page.goto('/pdf-to-word');
    await addFiles(page, ['images.pdf']);
    await processAll(page);
    const dl = await downloadFirst(page);
    expect(dl.name).toBe('images.docx');
    const zip = await JSZip.loadAsync(dl.bytes);
    const xml = await zip.file('word/document.xml')!.async('string');
    expect(xml).toContain('Photo page 1');
    expect(xml).toContain('Photo page 3');
  });

  test('image mode embeds one picture per page', async ({ page }) => {
    test.setTimeout(240_000);
    await page.goto('/pdf-to-word');
    await addFiles(page, ['sample.pdf']);
    await page.getByRole('radio', { name: /Exact look/ }).click();
    await processAll(page);
    const dl = await downloadFirst(page);
    const zip = await JSZip.loadAsync(dl.bytes);
    const media = Object.keys(zip.files).filter((f) => f.startsWith('word/media/'));
    expect(media).toHaveLength(3);
  });
});

test.describe('OCR', () => {
  test('recognises English text in an image (Chromium)', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'OCR is exercised once; language data downloads from a CDN');
    test.setTimeout(300_000);
    await page.goto('/ocr');
    await addFiles(page, ['ocr.png']);
    await expect(page.getByTestId('ocr-lang-eng')).toBeChecked();
    await processAll(page);
    const text = await page.getByTestId('ocr-text').first().textContent();
    expect(text).toMatch(/PixelFit/i);
    expect(text).toContain('20261112');
    const dl = await downloadFirst(page);
    expect(dl.name).toBe('ocr.txt');
    expect(dl.bytes.toString('utf8')).toContain('4500');
  });
});
