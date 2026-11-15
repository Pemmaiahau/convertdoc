/**
 * Office + OCR fixtures: sample.docx (docx lib), sample.xlsx/csv (SheetJS),
 * sample.pptx (hand-built OOXML via JSZip), legacy.doc (OLE header stub) and
 * ocr.png (rendered text via Playwright's Chromium). Run after make-fixtures.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const OUT = new URL('../tests/fixtures/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const photo = readFileSync(join(OUT, 'photo.jpg'));

/* ---------- DOCX ---------- */
const docx = await import('docx');
const doc = new docx.Document({
  creator: 'PixelFit',
  title: 'Fixture document',
  sections: [
    {
      children: [
        new docx.Paragraph({ heading: docx.HeadingLevel.HEADING_1, children: [new docx.TextRun('PixelFit Word fixture')] }),
        new docx.Paragraph({
          children: [
            new docx.TextRun('This paragraph is body text with '),
            new docx.TextRun({ text: 'bold', bold: true }),
            new docx.TextRun(' and '),
            new docx.TextRun({ text: 'italic', italics: true }),
            new docx.TextRun(' runs.'),
          ],
        }),
        new docx.Paragraph({ children: [new docx.ImageRun({ type: 'jpg', data: photo, transformation: { width: 320, height: 240 } })] }),
        new docx.Table({
          rows: [1, 2].map(
            (r) =>
              new docx.TableRow({
                children: [1, 2, 3].map((c) => new docx.TableCell({ children: [new docx.Paragraph(`R${r}C${c}`)] })),
              }),
          ),
        }),
        new docx.Paragraph({ children: [new docx.PageBreak()] }),
        new docx.Paragraph({ heading: docx.HeadingLevel.HEADING_2, children: [new docx.TextRun('Second page')] }),
        new docx.Paragraph('Text on the second page.'),
      ],
    },
  ],
});
writeFileSync(join(OUT, 'sample.docx'), await docx.Packer.toBuffer(doc));

/* ---------- XLSX / CSV ---------- */
const XLSX = await import('xlsx');
const wb = XLSX.utils.book_new();
const rows = [
  ['Item', 'Qty', 'Price'],
  ['Apples', 3, 1.2],
  ['Bananas', 12, 0.5],
  ['Cherries', 100, 0.05],
];
XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Fruit');
const wide = [Array.from({ length: 30 }, (_, i) => `Col ${i + 1}`), ...Array.from({ length: 60 }, (_, r) => Array.from({ length: 30 }, (_, c) => r * 30 + c))];
XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(wide), 'Wide');
writeFileSync(join(OUT, 'sample.xlsx'), XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));
writeFileSync(join(OUT, 'sample.csv'), rows.map((r) => r.join(',')).join('\n') + '\n');

/* ---------- PPTX ---------- */
const { default: JSZip } = await import('jszip');
const zip = new JSZip();
const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const slide = (body) =>
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sld ${NS}><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${body}</p:spTree></p:cSld></p:sld>`;
const textBox = (id, x, y, cx, cy, text, sz = 2400, b = 0) =>
  `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="T${id}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm></p:spPr><p:txBody><a:bodyPr/><a:p><a:r><a:rPr lang="en-US" sz="${sz}" b="${b}"/><a:t>${text}</a:t></a:r></a:p></p:txBody></p:sp>`;
const pic = `<p:pic><p:nvPicPr><p:cNvPr id="5" name="Picture"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId2"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="914400" y="2286000"/><a:ext cx="3657600" cy="2743200"/></a:xfrm></p:spPr></p:pic>`;
const RELS = 'xmlns="http://schemas.openxmlformats.org/package/2006/relationships"';
zip.file(
  '[Content_Types].xml',
  `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpeg" ContentType="image/jpeg"/><Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/><Override PartName="/ppt/slides/slide1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/><Override PartName="/ppt/slides/slide2.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/></Types>`,
);
zip.file('_rels/.rels', `<?xml version="1.0" encoding="UTF-8"?><Relationships ${RELS}><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/></Relationships>`);
zip.file(
  'ppt/presentation.xml',
  `<?xml version="1.0" encoding="UTF-8"?><p:presentation ${NS}><p:sldIdLst><p:sldId id="256" r:id="rId2"/><p:sldId id="257" r:id="rId3"/></p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`,
);
zip.file(
  'ppt/_rels/presentation.xml.rels',
  `<?xml version="1.0" encoding="UTF-8"?><Relationships ${RELS}><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide2.xml"/></Relationships>`,
);
zip.file('ppt/slides/slide1.xml', slide(textBox(2, 914400, 457200, 10363200, 1143000, 'PixelFit slide one', 4400, 1) + pic));
zip.file('ppt/slides/_rels/slide1.xml.rels', `<?xml version="1.0" encoding="UTF-8"?><Relationships ${RELS}><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image1.jpeg"/></Relationships>`);
zip.file(
  'ppt/slides/slide2.xml',
  slide(textBox(2, 914400, 457200, 10363200, 1143000, 'Second slide', 3600, 1) + textBox(3, 914400, 2000000, 10363200, 3000000, 'Bullet text that is long enough to wrap onto more than one line inside the text box on the slide.')),
);
zip.file('ppt/slides/_rels/slide2.xml.rels', `<?xml version="1.0" encoding="UTF-8"?><Relationships ${RELS}></Relationships>`);
zip.file('ppt/media/image1.jpeg', photo);
writeFileSync(join(OUT, 'sample.pptx'), await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));

/* ---------- Legacy .doc stub (OLE compound header) ---------- */
writeFileSync(join(OUT, 'legacy.doc'), Buffer.concat([Buffer.from('d0cf11e0a1b11ae1', 'hex'), Buffer.alloc(1024)]));

/* ---------- OCR fixture ---------- */
try {
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const dataUrl = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 900;
    c.height = 260;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, 900, 260);
    ctx.fillStyle = '#000';
    ctx.font = '48px Arial';
    ctx.fillText('PixelFit OCR test', 40, 90);
    ctx.font = '36px Arial';
    ctx.fillText('Invoice number 20261112', 40, 170);
    ctx.fillText('Total amount 4500', 40, 230);
    return c.toDataURL('image/png');
  });
  await browser.close();
  writeFileSync(join(OUT, 'ocr.png'), Buffer.from(dataUrl.split(',')[1], 'base64'));
} catch (err) {
  console.warn('Skipped ocr.png:', err.message);
}

/* ---------- Fillable form PDF (AcroForm) ---------- */
{
  const { PDFDocument, StandardFonts } = await import('pdf-lib');
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const page = pdf.addPage([612, 792]);
  const form = pdf.getForm();
  page.drawText('Application form', { x: 72, y: 730, size: 20, font });
  const label = (t, y) => page.drawText(t, { x: 72, y, size: 11, font });
  label('Full name', 690);
  form.createTextField('fullName').addToPage(page, { x: 180, y: 680, width: 300, height: 22 });
  label('Address', 640);
  const addr = form.createTextField('address');
  addr.enableMultiline();
  addr.addToPage(page, { x: 180, y: 580, width: 300, height: 60 });
  label('Agree to terms', 540);
  form.createCheckBox('agree').addToPage(page, { x: 180, y: 535, width: 16, height: 16 });
  label('Country', 500);
  const dd = form.createDropdown('country');
  dd.addOptions(['India', 'United Kingdom', 'United States']);
  dd.addToPage(page, { x: 180, y: 492, width: 200, height: 22 });
  label('Plan', 450);
  const rg = form.createRadioGroup('plan');
  rg.addOptionToPage('basic', page, { x: 180, y: 445, width: 14, height: 14 });
  rg.addOptionToPage('pro', page, { x: 240, y: 445, width: 14, height: 14 });
  writeFileSync(join(OUT, 'form.pdf'), await pdf.save());
}

console.log('office fixtures written to', OUT);
