/** Turn the editor's elements into the operations the PDF worker draws. */
import { BASELINE, LINE_HEIGHT, type EditElement, type EditOp, type EditRequest, type TextElement } from '@/lib/pdf/edit-types';
import { getPdfWorker } from '@/lib/pdf/engine';
import { cssFont, fontSource, loadFace, textWidth } from './fonts';

/** Draw text with the browser (any script or symbol) and return it as a PNG. */
async function textImage(el: TextElement, lines: string[]): Promise<EditOp> {
  await loadFace(el.font, el.bold, el.italic);
  const pad = el.size * 0.2;
  const width = Math.max(...lines.map((l) => textWidth(l, el.font, el.size, el.bold, el.italic))) + pad * 2;
  const height = el.size * LINE_HEIGHT * lines.length + pad * 2;
  const scale = Math.min(6, Math.sqrt(8_000_000 / (width * height)));
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(width * scale);
  canvas.height = Math.ceil(height * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas not available');
  ctx.scale(scale, scale);
  ctx.font = cssFont(el.font, el.size, el.bold, el.italic);
  ctx.fillStyle = el.color;
  lines.forEach((line, i) => ctx.fillText(line, pad, pad + el.size * (BASELINE + i * LINE_HEIGHT)));
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('Could not draw the text.');
  return { type: 'image', page: el.page, kind: 'png', bytes: await blob.arrayBuffer(), x: el.x - pad, y: el.y - pad, width: canvas.width / scale, height: canvas.height / scale };
}

export async function buildRequest(elements: EditElement[]): Promise<{ request: EditRequest; asImage: number }> {
  const request: EditRequest = { removals: [], ops: [], fonts: {} };
  const texts: { el: TextElement; lines: string[]; font: Awaited<ReturnType<typeof fontSource>> }[] = [];

  for (const el of elements) {
    if (el.type !== 'text') continue;
    if (el.replaces) request.removals.push({ page: el.page, rect: el.replaces.rect, background: el.replaces.background });
    const lines = el.text.replace(/\t/g, '    ').split(/\r?\n/);
    if (lines.some((l) => l.trim())) texts.push({ el, lines, font: await fontSource(el.font, el.bold, el.italic) });
  }

  const encodable = texts.length ? await getPdfWorker().checkText(texts.map((t) => ({ text: t.el.text, font: t.font.bytes }))) : [];
  let asImage = 0;
  let t = 0;
  // Keep the on-screen stacking order.
  for (const el of elements) {
    if (el.type === 'text') {
      const entry = texts[t];
      if (entry?.el !== el) continue;
      if (encodable[t]) {
        const { source, bytes } = entry.font;
        if (source.kind === 'embedded') request.fonts[source.id] = bytes!;
        request.ops.push({ type: 'text', page: el.page, x: el.x, y: el.y, lines: entry.lines, size: el.size, color: el.color, font: source });
      } else {
        asImage++;
        request.ops.push(await textImage(el, entry.lines));
      }
      t++;
      continue;
    }
    const box = { page: el.page, x: el.x, y: el.y, width: el.width, height: el.height };
    if (el.type === 'whiteout' || el.type === 'highlight') request.ops.push({ type: 'fill', ...box, color: el.color, multiply: el.type === 'highlight' });
    else if (el.type === 'image') {
      const bytes = await (await fetch(el.dataUrl)).arrayBuffer();
      request.ops.push({ type: 'image', ...box, kind: el.dataUrl.startsWith('data:image/jpeg') ? 'jpeg' : 'png', bytes });
    } else request.ops.push({ type: el.type, ...box, color: el.color });
  }
  return { request, asImage };
}
