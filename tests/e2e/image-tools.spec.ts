import { statSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { addFiles, waitForHydration } from './helpers';

const PROCESS_TIMEOUT = 90_000;

async function processAll(page: Page) {
  await page.getByTestId('process').click();
  const items = page.getByTestId('queue-item');
  const n = await items.count();
  for (let i = 0; i < n; i++) {
    await expect(items.nth(i)).toHaveAttribute('data-status', /done|error/, { timeout: PROCESS_TIMEOUT });
  }
  for (let i = 0; i < n; i++) {
    const status = await items.nth(i).getAttribute('data-status');
    if (status === 'error') throw new Error(`Item ${i} failed: ${await items.nth(i).textContent()}`);
  }
}

async function outputDims(page: Page, index = 0) {
  const text = await page.getByTestId('queue-item').nth(index).getByTestId('output-dims').textContent();
  const [w, h] = text!.split('×').map(Number);
  return { width: w!, height: h! };
}

async function outputBytes(page: Page, index = 0) {
  return Number(await page.getByTestId('queue-item').nth(index).getByTestId('output-size').getAttribute('data-bytes'));
}

async function downloadFirst(page: Page) {
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('download-one').first().click()]);
  const path = await download.path();
  return { name: download.suggestedFilename(), size: path ? statSync(path).size : 0 };
}

test.describe('Resize', () => {
  test('resizes by pixels with locked ratio', async ({ page }) => {
    await page.goto('/resize-image');
    await addFiles(page, ['large.png']);
    await page.getByTestId('resize-width').fill('300');
    await expect(page.getByTestId('resize-height')).toHaveValue('225');
    await processAll(page);
    expect(await outputDims(page)).toEqual({ width: 300, height: 225 });
    const dl = await downloadFirst(page);
    expect(dl.name).toBe('large.png');
  });

  test('resizes by physical size at a DPI', async ({ page }) => {
    await page.goto('/resize-image');
    await addFiles(page, ['photo.jpg']);
    await page.getByRole('radio', { name: 'cm / mm / in' }).click();
    await page.getByTestId('phys-width').fill('3.5');
    await page.getByTestId('phys-height').fill('4.5');
    await page.getByTestId('dpi').selectOption('300');
    await expect(page.getByTestId('resize-preview')).toContainText('413×531 @ 300 DPI');
    await processAll(page);
    expect(await outputDims(page)).toEqual({ width: 413, height: 531 });
  });

  test('hits a target file size in KB', async ({ page }) => {
    await page.goto('/resize-image');
    await addFiles(page, ['photo.jpg']);
    await page.getByTestId('target-enabled').click();
    await page.getByTestId('target-max').fill('20');
    await processAll(page);
    const bytes = await outputBytes(page);
    expect(bytes).toBeLessThanOrEqual(20 * 1024);
    expect(bytes).toBeGreaterThan(1024);
    await expect(page.getByTestId('output-note')).toContainText(/Quality \d+/);
  });

  test('applies an Indian exam preset with its KB limit', async ({ page }) => {
    await page.goto('/resize-image');
    await addFiles(page, ['photo.jpg']);
    await page.getByRole('radio', { name: 'Preset' }).click();
    await page.getByTestId('preset').selectOption('ssc-photo');
    await expect(page.getByTestId('preset-info')).toContainText(/verify/i);
    await processAll(page);
    const dims = await outputDims(page);
    expect(dims).toEqual({ width: 138, height: 177 });
    const bytes = await outputBytes(page);
    expect(bytes).toBeLessThanOrEqual(50 * 1024);
    expect(bytes).toBeGreaterThanOrEqual(20 * 1024);
  });

  test('percent mode and separate settings per image', async ({ page }) => {
    await page.goto('/resize-image');
    await addFiles(page, ['large.png', 'photo.jpg']);
    await page.getByRole('radio', { name: 'Percent' }).click();
    await page.getByTestId('resize-percent').fill('25');
    await processAll(page);
    expect(await outputDims(page, 0)).toEqual({ width: 300, height: 225 });
    expect(await outputDims(page, 1)).toEqual({ width: 160, height: 120 });
  });
});

test.describe('Compress', () => {
  test('lossy JPG output is much smaller and shows savings', async ({ page }) => {
    await page.goto('/compress-image');
    await addFiles(page, ['large.png']);
    await page.getByTestId('output-format').selectOption('jpeg');
    await processAll(page);
    const bytes = await outputBytes(page);
    expect(bytes).toBeLessThan(statSync(new URL('../fixtures/large.png', import.meta.url)).size / 2);
    await expect(page.getByTestId('queue-item').first()).toContainText(/% smaller/);
  });

  test('never returns a larger file when keeping the format', async ({ page }) => {
    await page.goto('/compress-image');
    await addFiles(page, ['sample.gif']);
    await processAll(page);
    const bytes = await outputBytes(page);
    expect(bytes).toBeLessThanOrEqual(43);
  });
});

test.describe('Convert', () => {
  test('transparent PNG → JPG flattens on the chosen background', async ({ page }) => {
    await page.goto('/convert-image');
    await addFiles(page, ['transparent.png']);
    await page.getByTestId('output-format').selectOption('jpeg');
    await processAll(page);
    expect(await outputDims(page)).toEqual({ width: 64, height: 64 });
    const dl = await downloadFirst(page);
    expect(dl.name).toBe('transparent.jpg');
  });

  test('SVG, GIF, BMP, HEIC and multi-page TIFF convert to PNG', async ({ page }) => {
    test.setTimeout(180_000);
    await page.goto('/convert-image');
    await addFiles(page, ['sample.svg', 'sample.gif', 'sample.bmp', 'sample.heic', 'multipage.tiff']);
    await expect(page.getByTestId('queue-item')).toHaveCount(5);
    await page.getByTestId('output-format').selectOption('png');
    await page.getByRole('radio', { name: /All frames/ }).click();
    await processAll(page);
    expect(await outputDims(page, 0)).toEqual({ width: 100, height: 60 });
    expect(await outputDims(page, 1)).toEqual({ width: 1, height: 1 });
    expect(await outputDims(page, 2)).toEqual({ width: 2, height: 2 });
    const heic = await outputDims(page, 3);
    expect(heic.width).toBeGreaterThan(100);
    expect(await outputDims(page, 4)).toEqual({ width: 120, height: 80 });
    // The TIFF has two pages → an extra file, so the ZIP counts 6 files.
    await expect(page.getByTestId('download-bar')).toContainText('6 files');
  });

  test('WebP, AVIF and ICO favicon pack', async ({ page }) => {
    test.setTimeout(180_000);
    await page.goto('/convert-image');
    await addFiles(page, ['photo.jpg']);
    await page.getByTestId('output-format').selectOption('webp');
    await processAll(page);
    let dl = await downloadFirst(page);
    expect(dl.name).toBe('photo.webp');
    expect(dl.size).toBeGreaterThan(100);

    await page.getByTestId('queue-item').first().getByRole('button', { name: 'Remove' }).click();
    await addFiles(page, ['photo.jpg']);
    await page.getByTestId('output-format').selectOption('ico');
    await page.getByRole('checkbox', { name: '256' }).uncheck();
    await processAll(page);
    dl = await downloadFirst(page);
    expect(dl.name).toBe('photo.ico');
    expect(dl.size).toBeGreaterThan(1000);

    await page.getByTestId('queue-item').first().getByRole('button', { name: 'Remove' }).click();
    await addFiles(page, ['sample.png']);
    await page.getByTestId('output-format').selectOption('avif');
    await processAll(page);
    dl = await downloadFirst(page);
    expect(dl.name).toBe('sample.avif');
    expect(dl.size).toBeGreaterThan(50);
  });
});

test.describe('Crop', () => {
  test('fixed ratio crop with undo/redo', async ({ page }) => {
    await page.goto('/crop-image');
    await addFiles(page, ['large.png']);
    await expect(page.getByTestId('crop-size')).toContainText('1200×900');
    await page.getByTestId('crop-ratio').selectOption('1:1');
    await expect(page.getByTestId('crop-size')).toContainText('900×900');
    await page.getByTestId('crop-undo').click();
    await expect(page.getByTestId('crop-size')).toContainText('1200×900');
    await page.getByTestId('crop-redo').click();
    await expect(page.getByTestId('crop-size')).toContainText('900×900');
    await processAll(page);
    expect(await outputDims(page)).toEqual({ width: 900, height: 900 });
  });

  test('keyboard nudges the crop box', async ({ page, isMobile }) => {
    test.skip(isMobile, 'keyboard only');
    await page.goto('/crop-image');
    await addFiles(page, ['large.png']);
    await page.getByTestId('crop-ratio').selectOption('1:1');
    const app = page.getByRole('application');
    await app.focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Shift+ArrowRight');
    await expect(page.getByTestId('crop-size')).toContainText('900×900');
    await processAll(page);
    expect(await outputDims(page)).toEqual({ width: 900, height: 900 });
  });
});

test.describe('Rotate / flip', () => {
  test('auto-fixes EXIF orientation and rotates by 90°', async ({ page }) => {
    await page.goto('/rotate-image');
    await addFiles(page, ['exif.jpg', 'large.png']);
    // exif.jpg is 640×480 stored with orientation 6 → upright is 480×640; +90° → 640×480
    await processAll(page);
    expect(await outputDims(page, 0)).toEqual({ width: 640, height: 480 });
    expect(await outputDims(page, 1)).toEqual({ width: 900, height: 1200 });
  });

  test('rotation 0 with auto-orient only', async ({ page }) => {
    await page.goto('/rotate-image');
    await addFiles(page, ['exif.jpg']);
    await page.getByRole('radio', { name: '0°', exact: true }).click();
    await processAll(page);
    expect(await outputDims(page)).toEqual({ width: 480, height: 640 });
  });
});

test.describe('EXIF', () => {
  test('shows metadata including GPS and removes it losslessly', async ({ page }) => {
    await page.goto('/exif-remover');
    await addFiles(page, ['exif.jpg']);
    const table = page.getByTestId('exif-table');
    await expect(table).toContainText('GPS location');
    await expect(table).toContainText('28.61');
    await expect(table).toContainText('Fixture Cam');
    await processAll(page);
    await expect(page.getByTestId('output-note')).toContainText('Metadata removed');
    const before = statSync(new URL('../fixtures/exif.jpg', import.meta.url)).size;
    expect(await outputBytes(page)).toBeLessThan(before);
    expect(await outputBytes(page)).toBeGreaterThan(before - 400);
  });

  test('reports when a file has no metadata', async ({ page }) => {
    await page.goto('/exif-remover');
    await addFiles(page, ['sample.png']);
    await expect(page.getByTestId('exif-none')).toBeVisible();
  });
});
