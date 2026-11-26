// @vitest-environment node
import { readFileSync } from 'node:fs';
import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, PDFName, PDFRawStream, StandardFonts, decodePDFRawStream, degrees } from 'pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, it } from 'vitest';
import { applyEdits, canEncode } from '../../src/lib/pdf/apply-edits';
import { removeText } from '../../src/lib/pdf/content-text';
import { toSfnt } from '../../src/lib/pdf/woff';
import type { EditRequest } from '../../src/lib/pdf/edit-types';

/** Text items with their position in displayed-page points (y = baseline from top). */
async function textItems(doc: PDFDocument) {
  const pdf = await getDocument({ data: await doc.save(), useSystemFonts: false }).promise;
  const page = await pdf.getPage(1);
  const viewport = page.getViewport({ scale: 1 });
  const content = await page.getTextContent();
  return content.items.flatMap((item) => {
    if (!('str' in item) || !item.str.trim()) return [];
    const [x, y] = viewport.convertToViewportPoint(item.transform[4], item.transform[5]);
    return [{ str: item.str, x: x!, y: y!, width: item.width }];
  });
}

const request = (partial: Partial<EditRequest>): EditRequest => ({ removals: [], ops: [], fonts: {}, ...partial });
const roundTrip = async (doc: PDFDocument) => PDFDocument.load(await doc.save());

describe('removeText', () => {
  const widths = () => ({ bytes: 1 as const, width: () => 500 });
  const run = (source: string, x0: number, x1: number) => {
    const result = removeText(new TextEncoder().encode(source), [{ x0, y0: 0, x1, y1: 100 }], widths);
    return { text: new TextDecoder().decode(result.data), hits: result.hits[0] };
  };

  it('keeps the advance of removed glyphs so later text does not move', () => {
    // 10pt font, 5pt per glyph: "AB CD" with only "AB" inside the target.
    const out = run('BT /F1 10 Tf 0 10 Td (ABCD) Tj ET', 0, 10);
    expect(out.hits).toBe(2);
    expect(out.text).toBe('BT /F1 10 Tf 0 10 Td [-500 -500 <4344>] TJ ET');
  });

  it('leaves untouched streams byte for byte, including inline images', () => {
    const source = 'q BI /W 1 /H 1 /CS /G /BPC 8 ID \x01 EI Q BT /F1 10 Tf 300 10 Td [(a\\)b) -20 <4142>] TJ ET';
    const out = run(source, 0, 10);
    expect(out.hits).toBe(0);
    expect(out.text).toBe(source);
  });
});

describe('applyEdits', () => {
  for (const rotation of [0, 90, 180, 270]) {
    it(`writes text where it was placed on a page rotated ${rotation}°`, async () => {
      const doc = await PDFDocument.create();
      const page = doc.addPage([300, 500]);
      page.setRotation(degrees(rotation));
      page.setCropBox(20, 30, 260, 440);
      const saved = await roundTrip(doc);
      await applyEdits(saved, request({ ops: [{ type: 'text', page: 1, x: 40, y: 100, lines: ['Hello 123'], size: 20, color: '#000000', font: { kind: 'standard', name: 'Helvetica' } }] }));
      const [item] = await textItems(saved);
      expect(item!.str).toBe('Hello 123');
      expect(item!.x).toBeCloseTo(40, 1);
      expect(item!.y).toBeCloseTo(100 + 20 * 0.9, 1);
    });
  }

  it('deletes replaced text and keeps its neighbours in place', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([400, 400]);
    const font = await doc.embedFont(StandardFonts.Helvetica);
    page.drawText('Total: 500 rupees', { x: 50, y: 300, size: 20, font });
    page.drawText('Untouched line', { x: 50, y: 250, size: 20, font });
    const saved = await roundTrip(doc);
    const [before] = await textItems(await roundTrip(saved));
    const x = 50 + font.widthOfTextAtSize('Total: ', 20);
    const width = font.widthOfTextAtSize('500', 20);
    const result = await applyEdits(saved, request({ removals: [{ page: 1, rect: { x, y: 82, width, height: 23 }, background: '#ffffff' }] }));
    expect(result).toEqual({ removed: 1, covered: 0 });
    const items = await textItems(saved);
    const all = items.map((i) => i.str).join('|');
    expect(all).not.toContain('500');
    expect(all).toContain('Total:');
    expect(all).toContain('Untouched line');
    const rupees = items.find((i) => i.str.includes('rupees'))!;
    expect(rupees.x + rupees.width).toBeCloseTo(before!.x + before!.width, 1);
  });

  it('deletes text written with an embedded (two-byte) font', async () => {
    const bytes = readFileSync('node_modules/@fontsource/roboto/files/roboto-latin-400-normal.woff');
    const doc = await PDFDocument.create();
    doc.registerFontkit(fontkit);
    const font = await doc.embedFont(bytes);
    doc.addPage([400, 400]).drawText('Secret Name', { x: 50, y: 300, size: 20, font });
    const saved = await roundTrip(doc);
    const result = await applyEdits(saved, request({ removals: [{ page: 1, rect: { x: 50, y: 82, width: font.widthOfTextAtSize('Secret Name', 20), height: 23 }, background: '#ffffff' }] }));
    expect(result.removed).toBe(1);
    expect(await textItems(saved)).toEqual([]);
  });

  it('paints over areas that have no removable text', async () => {
    const doc = await PDFDocument.create();
    doc.addPage([200, 200]).drawRectangle({ x: 10, y: 10, width: 20, height: 20 });
    const result = await applyEdits(await roundTrip(doc), request({ removals: [{ page: 1, rect: { x: 50, y: 50, width: 40, height: 12 }, background: '#ffffff' }] }));
    expect(result).toEqual({ removed: 0, covered: 1 });
  });

  it('embeds a plain TrueType font, not the WOFF wrapper', async () => {
    const woff = new Uint8Array(readFileSync('node_modules/@fontsource/roboto/files/roboto-latin-400-normal.woff'));
    const sfnt = toSfnt(woff.slice().buffer);
    expect([...sfnt.slice(0, 4)]).toEqual([0, 1, 0, 0]);

    const doc = await PDFDocument.create();
    doc.addPage([300, 300]);
    const saved = await roundTrip(doc);
    await applyEdits(saved, request({ ops: [{ type: 'text', page: 1, x: 20, y: 20, lines: ['Roboto 42'], size: 20, color: '#000000', font: { kind: 'embedded', id: 'r' } }], fonts: { r: woff.slice().buffer } }));
    const files = (await roundTrip(saved)).context
      .enumerateIndirectObjects()
      .flatMap(([, o]) => (o instanceof PDFRawStream && !o.dict.has(PDFName.of('Subtype')) ? [o] : []))
      .map((o) => decodePDFRawStream(o).decode());
    expect(files.some((f) => f.length === sfnt.length && f[0] === 0 && f[1] === 1)).toBe(true);
    expect(files.some((f) => f[0] === 0x77 && f[1] === 0x4f)).toBe(false);
    expect((await textItems(saved))[0]!.str).toBe('Roboto 42');
  });

  it('knows which text a font can encode', () => {
    expect(canEncode('Invoice #42 – €10', undefined)).toBe(true);
    expect(canEncode('₹500', undefined)).toBe(false);
    expect(canEncode('नमस्ते', undefined)).toBe(false);
  });
});
