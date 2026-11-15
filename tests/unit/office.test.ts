// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { groupLines, groupParagraphs, layoutPage, type TextItem } from '@/lib/office/text-layout';
import { emuToPt, parseRels, parseSlideXml, resolvePath } from '@/lib/office/pptx';

const item = (str: string, x: number, y: number, size = 12, fontName = 'Helvetica'): TextItem => ({ str, x, y, width: str.length * size * 0.5, size, fontName });

describe('text layout', () => {
  it('joins items on the same baseline with spaces where there are gaps', () => {
    const lines = groupLines([item('Hello', 72, 700), item('world', 72 + 5 * 6 + 4, 700), item('!', 72 + 5 * 6 + 4 + 30 + 4, 700.3)]);
    expect(lines).toHaveLength(1);
    expect(lines[0]!.text).toBe('Hello world !');
  });
  it('separates lines and orders them top to bottom', () => {
    const lines = groupLines([item('second', 72, 680), item('first', 72, 700)]);
    expect(lines.map((l) => l.text)).toEqual(['first', 'second']);
  });
  it('builds paragraphs from gaps and detects headings', () => {
    const items = [
      item('Title', 200, 740, 24, 'Helvetica-Bold'),
      item('Body line one', 72, 700),
      item('body line two', 72, 686),
      item('New paragraph', 72, 650),
    ];
    const paras = groupParagraphs(groupLines(items), 612);
    expect(paras).toHaveLength(3);
    expect(paras[0]).toMatchObject({ text: 'Title', heading: 1, bold: true });
    expect(paras[1]!.text).toBe('Body line one body line two');
    expect(paras[2]!.text).toBe('New paragraph');
  });
  it('removes hyphenation at line ends', () => {
    const paras = layoutPage([item('conver-', 72, 700), item('sion works', 72, 686)], 612);
    expect(paras[0]!.text).toBe('conversion works');
  });
});

describe('pptx parsing', () => {
  it('converts EMU and resolves relationship paths', () => {
    expect(emuToPt(12700)).toBe(1);
    expect(emuToPt(9144000)).toBe(720);
    expect(resolvePath('ppt/slides', '../media/image1.png')).toBe('ppt/media/image1.png');
    expect(resolvePath('ppt', 'slides/slide1.xml')).toBe('ppt/slides/slide1.xml');
    expect(resolvePath('ppt/slides', '/ppt/media/x.png')).toBe('ppt/media/x.png');
    const rels = parseRels(
      `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId2" Type="x" Target="../media/image1.png"/></Relationships>`,
      'ppt/slides',
    );
    expect(rels).toEqual({ rId2: 'ppt/media/image1.png' });
  });
  it('extracts positioned text boxes and pictures from slide XML', () => {
    const xml = `<?xml version="1.0"?>
<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <p:cSld><p:spTree>
    <p:sp><p:spPr><a:xfrm><a:off x="914400" y="457200"/><a:ext cx="7315200" cy="914400"/></a:xfrm></p:spPr>
      <p:txBody><a:p><a:pPr algn="ctr"/><a:r><a:rPr sz="4400" b="1"/><a:t>Hello </a:t></a:r><a:r><a:t>deck</a:t></a:r></a:p><a:p><a:r><a:t>Second line</a:t></a:r></a:p></p:txBody></p:sp>
    <p:sp><p:txBody><a:p><a:r><a:t>No position</a:t></a:r></a:p></p:txBody></p:sp>
    <p:pic><p:blipFill><a:blip r:embed="rId2"/></p:blipFill><p:spPr><a:xfrm><a:off x="1270000" y="2540000"/><a:ext cx="2540000" cy="1270000"/></a:xfrm></p:spPr></p:pic>
  </p:spTree></p:cSld></p:sld>`;
    const slide = parseSlideXml(xml, { rId2: 'ppt/media/image1.png' }, 720, 540);
    expect(slide.texts).toHaveLength(2);
    expect(slide.texts[0]).toMatchObject({ x: 72, y: 36, w: 576, h: 72 });
    expect(slide.texts[0]!.paragraphs[0]).toMatchObject({ text: 'Hello deck', size: 44, bold: true, align: 'ctr' });
    expect(slide.texts[0]!.paragraphs[1]!.text).toBe('Second line');
    expect(slide.texts[1]!.paragraphs[0]!.text).toBe('No position');
    expect(slide.pictures).toEqual([{ x: 100, y: 200, w: 200, h: 100, path: 'ppt/media/image1.png' }]);
  });
});
