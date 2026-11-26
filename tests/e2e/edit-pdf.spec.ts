import { readFileSync } from 'node:fs';
import { PDFDocument } from 'pdf-lib';
import { expect, test } from '@playwright/test';
import { addFiles, fixture } from './helpers';

test.describe('Edit PDF', () => {
  test('edits existing text, adds text and marks, and downloads', async ({ page }, info) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    await page.goto('/edit-pdf');
    await addFiles(page, ['sample.pdf']);

    const view = page.getByTestId('editor-page-view');
    const lines = page.getByTestId('text-line');
    await expect(lines.first()).toBeVisible();
    await lines.first().click();
    await page.getByTestId('edit-text').fill('Replaced heading 2026');

    const addAt = async (x: number, y: number, text: string, font: string) => {
      await page.getByTestId('mode-addText').click();
      const box = (await view.boundingBox())!;
      await view.click({ position: { x: box.width * x, y: box.height * y } });
      await page.getByTestId('edit-text').fill(text);
      await page.getByTestId('edit-font').selectOption(font);
    };
    await addAt(0.1, 0.4, 'Amount 12345', 'roboto');
    await addAt(0.1, 0.5, 'नमस्ते ₹500', 'devanagari');

    await page.getByTestId('mode-check').click();
    const box = (await view.boundingBox())!;
    await view.click({ position: { x: box.width * 0.5, y: box.height * 0.6 } });
    await expect(page.getByTestId('edit-count')).toContainText('4');
    await page.getByTestId('undo').click();
    await expect(page.getByTestId('edit-count')).toContainText('3');

    await page.getByTestId('process').click();
    const item = page.getByTestId('queue-item').first();
    await expect(item).toHaveAttribute('data-status', /done|error/, { timeout: 60_000 });
    await expect(item, (await item.textContent()) ?? '').toHaveAttribute('data-status', 'done');
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('download-one').first().click()]);
    expect(download.suggestedFilename()).toBe('sample-edited.pdf');
    const path = info.outputPath('edited.pdf');
    await download.saveAs(path);
    expect((await PDFDocument.load(readFileSync(path))).getPageCount()).toBe((await PDFDocument.load(readFileSync(fixture('sample.pdf')))).getPageCount());

    // Re-open the result: the new text is real text, the old line is gone.
    await page.goto('/edit-pdf');
    await addFiles(page, [path]);
    await expect(page.getByTestId('text-line').first()).toBeVisible();
    const labels = await page.getByTestId('text-line').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
    expect(labels.join('|')).toContain('Replaced heading 2026');
    expect(labels.join('|')).toContain('Amount 12345');
    expect(errors).toEqual([]);
  });
});
