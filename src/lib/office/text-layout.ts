/**
 * Pure text-layout helpers for PDF → Word: turn positioned text items from
 * pdf.js into lines, then paragraphs with simple heading detection.
 */
export interface TextItem {
  str: string;
  /** Baseline x/y in PDF points (origin bottom-left). */
  x: number;
  y: number;
  width: number;
  /** Font size in points (approximate: transform scale). */
  size: number;
  fontName?: string;
}

export interface TextLine {
  y: number;
  size: number;
  x: number;
  text: string;
  bold: boolean;
}

export interface TextParagraph {
  text: string;
  size: number;
  bold: boolean;
  heading: 0 | 1 | 2;
  align: 'left' | 'center';
}

const isBoldFont = (name?: string) => !!name && /bold|black|heavy|semibold|demibold/i.test(name);

/** Cluster items into lines by baseline; join items with spaces where gaps are wide. */
export function groupLines(items: TextItem[]): TextLine[] {
  const sorted = [...items].filter((i) => i.str.length).sort((a, b) => b.y - a.y || a.x - b.x);
  const lines: { y: number; size: number; items: TextItem[] }[] = [];
  for (const it of sorted) {
    const tol = Math.max(2, it.size * 0.45);
    const line = lines.find((l) => Math.abs(l.y - it.y) <= tol);
    if (line) {
      line.items.push(it);
      line.size = Math.max(line.size, it.size);
    } else lines.push({ y: it.y, size: it.size, items: [it] });
  }
  return lines.map((l) => {
    const parts = l.items.sort((a, b) => a.x - b.x);
    let text = '';
    let prevEnd: number | undefined;
    for (const p of parts) {
      const gap = prevEnd == null ? 0 : p.x - prevEnd;
      if (prevEnd != null && gap > p.size * 0.15 && !text.endsWith(' ') && !p.str.startsWith(' ')) text += ' ';
      text += p.str;
      prevEnd = p.x + p.width;
    }
    return { y: l.y, size: l.size, x: parts[0]!.x, text: text.replace(/\s+/g, ' ').trim(), bold: parts.every((p) => isBoldFont(p.fontName)) };
  });
}

/** Merge lines into paragraphs using vertical gaps and font-size changes. */
export function groupParagraphs(lines: TextLine[], pageWidth: number): TextParagraph[] {
  if (!lines.length) return [];
  const sizes = lines.map((l) => l.size).sort((a, b) => a - b);
  const median = sizes[Math.floor(sizes.length / 2)] ?? 12;
  const paragraphs: TextParagraph[] = [];
  let current: { lines: TextLine[]; size: number; bold: boolean } | undefined;
  const flush = () => {
    if (!current) return;
    const text = current.lines.map((l) => l.text).join(' ').replace(/-\s(?=[a-z])/g, '').trim();
    if (!text) {
      current = undefined;
      return;
    }
    const ratio = current.size / median;
    const heading: 0 | 1 | 2 = ratio >= 1.6 ? 1 : ratio >= 1.25 ? 2 : 0;
    const centered = current.lines.every((l) => Math.abs(l.x - (pageWidth - l.text.length * l.size * 0.5) / 2) < pageWidth * 0.12 && l.x > pageWidth * 0.2);
    paragraphs.push({ text, size: current.size, bold: current.bold, heading, align: centered && current.lines.length === 1 ? 'center' : 'left' });
    current = undefined;
  };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!;
    const prev = lines[i - 1];
    const gap = prev ? prev.y - l.y : 0;
    const newPara = !current || !prev || gap > l.size * 1.7 || Math.abs(l.size - current.size) > 1.5 || l.bold !== current.bold;
    if (newPara) {
      flush();
      current = { lines: [l], size: l.size, bold: l.bold };
    } else current!.lines.push(l);
  }
  flush();
  return paragraphs;
}

/** Convenience: items → paragraphs. */
export function layoutPage(items: TextItem[], pageWidth: number): TextParagraph[] {
  return groupParagraphs(groupLines(items), pageWidth);
}
