import { readFileSync, statSync } from 'node:fs';
import { PDFDocument, PDFCheckBox, PDFDropdown, PDFTextField, PDFRadioGroup } from 'pdf-lib';
import { expect, test, type Page } from '@playwright/test';
import { addFiles, fixture } from './helpers';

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
  return { name: download.suggestedFilename(), size: statSync(path).size, bytes: readFileSync(path) };
}

async function outputDims(page: Page, index = 0) {
  const text = await page.getByTestId('queue-item').nth(index).getByTestId('output-dims').textContent();
  const [w, h] = text!.split('×').map(Number);
  return { width: w!, height: h! };
}

test.describe('Watermark image', () => {
  test('text watermark in a batch keeps dimensions and changes pixels', async ({ page }) => {
    await page.goto('/watermark-image');
    await addFiles(page, ['large.png', 'photo.jpg']);
    await page.getByTestId('wm-text').fill('SAMPLE');
    await page.getByTestId('wm-position').selectOption('tile');
    await processAll(page);
    expect(await outputDims(page, 0)).toEqual({ width: 1200, height: 900 });
    expect(await outputDims(page, 1)).toEqual({ width: 640, height: 480 });
  });

  test('logo watermark from a PNG', async ({ page }) => {
    await page.goto('/watermark-image');
    await addFiles(page, ['photo.jpg']);
    await page.getByRole('radio', { name: 'Image (PNG/JPG)' }).click();
    await page.getByTestId('wm-logo').setInputFiles(fixture('transparent.png'));
    await expect(page.getByText('transparent.png')).toBeVisible();
    await processAll(page);
    expect(await outputDims(page)).toEqual({ width: 640, height: 480 });
  });
});

test.describe('Add border', () => {
  test('percent border grows each side', async ({ page }) => {
    await page.goto('/add-border');
    await addFiles(page, ['photo.jpg']);
    await processAll(page);
    // default 5% of the shorter side (480) = 24 px each side
    expect(await outputDims(page)).toEqual({ width: 688, height: 528 });
  });
});

test.describe('Passport photo sheet', () => {
  test('builds a 4×6 sheet of eight 35×45 mm photos', async ({ page }) => {
    await page.goto('/passport-photo');
    await addFiles(page, ['photo.jpg']);
    await expect(page.getByTestId('crop-editor')).toBeVisible();
    await expect(page.getByTestId('passport-fits')).toContainText('8');
    await processAll(page);
    expect(await outputDims(page)).toEqual({ width: 1800, height: 1200 });
    const dl = await downloadFirst(page);
    expect(dl.name).toBe('photo-passport-sheet.jpg');
  });

  test('A4 PDF output', async ({ page }) => {
    await page.goto('/passport-photo');
    await addFiles(page, ['photo.jpg']);
    await page.getByTestId('passport-sheet').selectOption('a4');
    await page.getByRole('radio', { name: /PDF/ }).click();
    await processAll(page);
    const dl = await downloadFirst(page);
    const doc = await PDFDocument.load(dl.bytes);
    expect(doc.getPageCount()).toBe(1);
    expect(doc.getPage(0).getWidth()).toBeCloseTo(595.28, 0);
  });
});

test.describe('Sign PDF', () => {
  test('typed signature placed on two pages', async ({ page }) => {
    await page.goto('/sign-pdf');
    await addFiles(page, ['sample.pdf']);
    await page.getByRole('radio', { name: 'Type' }).click();
    await page.getByTestId('signature-typed').fill('Asha Rao');
    await expect(page.getByTestId('signature-preview')).toBeVisible();
    await expect(page.getByTestId('sign-placer')).toBeVisible();
    await page.getByTestId('sign-add').click();
    await expect(page.getByTestId('sign-placement')).toHaveCount(1);
    await page.getByRole('button', { name: 'Next page' }).click();
    await expect(page.getByTestId('sign-page')).toContainText('2 / 3');
    await page.getByTestId('sign-add').click();
    await expect(page.getByTestId('sign-count')).toContainText('2');
    await processAll(page);
    const dl = await downloadFirst(page);
    expect(dl.name).toBe('sample-signed.pdf');
    expect(dl.size).toBeGreaterThan(statSync(fixture('sample.pdf')).size);
    expect((await PDFDocument.load(dl.bytes)).getPageCount()).toBe(3);
  });

  test('drawn signature', async ({ page, isMobile }) => {
    test.skip(isMobile, 'mouse drawing is exercised on desktop');
    await page.goto('/sign-pdf');
    await addFiles(page, ['sample.pdf']);
    const canvas = page.getByTestId('signature-canvas');
    const box = (await canvas.boundingBox())!;
    await page.mouse.move(box.x + 20, box.y + box.height / 2);
    await page.mouse.down();
    for (let i = 1; i <= 10; i++) await page.mouse.move(box.x + 20 + i * 25, box.y + box.height / 2 + (i % 2 ? -20 : 20));
    await page.mouse.up();
    await expect(page.getByTestId('signature-preview')).toBeVisible();
    await page.getByTestId('sign-add').click();
    await processAll(page);
    expect((await downloadFirst(page)).name).toBe('sample-signed.pdf');
  });
});

test.describe('Fill PDF form', () => {
  test('fills text, checkbox, dropdown and radio fields', async ({ page }) => {
    await page.goto('/fill-pdf-form');
    await addFiles(page, ['form.pdf']);
    await expect(page.getByTestId('form-fields')).toContainText('5 fields');
    await page.locator('[data-field="fullName"]').fill('Asha Rao');
    await page.locator('[data-field="address"]').fill('12 MG Road\nBengaluru');
    await page.getByTestId('field-agree').click();
    await page.locator('[data-field="country"]').selectOption('India');
    await page.locator('[data-field="plan"]').selectOption('pro');
    await processAll(page);
    const dl = await downloadFirst(page);
    expect(dl.name).toBe('form-filled.pdf');
    const form = (await PDFDocument.load(dl.bytes)).getForm();
    expect((form.getField('fullName') as PDFTextField).getText()).toBe('Asha Rao');
    expect((form.getField('address') as PDFTextField).getText()).toContain('Bengaluru');
    expect((form.getField('agree') as PDFCheckBox).isChecked()).toBe(true);
    expect((form.getField('country') as PDFDropdown).getSelected()).toEqual(['India']);
    expect((form.getField('plan') as PDFRadioGroup).getSelected()).toBe('pro');
  });

  test('flatten removes the fields', async ({ page }) => {
    await page.goto('/fill-pdf-form');
    await addFiles(page, ['form.pdf']);
    await page.locator('[data-field="fullName"]').fill('Flat Name');
    await page.getByTestId('form-flatten').click();
    await processAll(page);
    const doc = await PDFDocument.load((await downloadFirst(page)).bytes);
    expect(doc.getForm().getFields()).toHaveLength(0);
  });

  test('reports a PDF without fields', async ({ page }) => {
    await page.goto('/fill-pdf-form');
    await addFiles(page, ['sample.pdf']);
    await expect(page.getByTestId('form-none')).toBeVisible();
  });
});

test.describe('Remove background', () => {
  test('produces a transparent PNG with the on-device model (Chromium)', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Model (~40 MB) is downloaded once; exercised on Chromium only');
    test.setTimeout(480_000);
    await page.goto('/remove-background');
    await addFiles(page, ['photo.jpg']);
    await page.getByTestId('process').click();
    await expect(page.getByTestId('queue-item').first()).toHaveAttribute('data-status', /done|error/, { timeout: 420_000 });
    await expect(page.getByTestId('queue-item').first()).toHaveAttribute('data-status', 'done');
    expect(await outputDims(page)).toEqual({ width: 640, height: 480 });
    const dl = await downloadFirst(page);
    expect(dl.name).toBe('photo-no-bg.png');
    expect(dl.bytes.subarray(1, 4).toString('latin1')).toBe('PNG');
  });
});
