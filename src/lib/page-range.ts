/**
 * Parse page-range strings such as "1-3,5,8-10" into 1-based page numbers.
 * Supports open ranges "5-" (to the end) and "-3" (from the start) and
 * tolerates spaces. Throws on invalid input or out-of-range pages.
 */
export function parsePageRange(input: string, pageCount: number): number[] {
  if (!Number.isInteger(pageCount) || pageCount < 1) throw new RangeError('pageCount must be >= 1');
  const text = input.trim();
  if (!text) throw new Error('Empty page range');
  const pages: number[] = [];
  const seen = new Set<number>();
  for (const rawPart of text.split(/[,;]/)) {
    const part = rawPart.trim();
    if (!part) continue;
    const m = /^(\d*)\s*-\s*(\d*)$/.exec(part);
    let start: number;
    let end: number;
    if (m) {
      const a = m[1] ?? '';
      const b = m[2] ?? '';
      if (a === '' && b === '') throw new Error(`Invalid range "${part}"`);
      start = a === '' ? 1 : Number(a);
      end = b === '' ? pageCount : Number(b);
    } else if (/^\d+$/.test(part)) {
      start = end = Number(part);
    } else {
      throw new Error(`Invalid range "${part}"`);
    }
    if (start < 1 || end > pageCount) {
      throw new RangeError(`Page out of range in "${part}" (document has ${pageCount} pages)`);
    }
    if (start > end) throw new RangeError(`Range "${part}" is reversed`);
    for (let p = start; p <= end; p++) {
      if (!seen.has(p)) {
        seen.add(p);
        pages.push(p);
      }
    }
  }
  if (!pages.length) throw new Error('No pages selected');
  return pages;
}

/** Split a range string into groups, one per comma-separated part. */
export function parsePageGroups(input: string, pageCount: number): number[][] {
  return input
    .split(/[,;]/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((part) => parsePageRange(part, pageCount));
}

/** Chunk 1..pageCount into groups of n pages. */
export function chunkPages(pageCount: number, n: number): number[][] {
  if (!Number.isInteger(n) || n < 1) throw new RangeError('n must be >= 1');
  const out: number[][] = [];
  for (let start = 1; start <= pageCount; start += n) {
    const group: number[] = [];
    for (let p = start; p < start + n && p <= pageCount; p++) group.push(p);
    out.push(group);
  }
  return out;
}

/** Format a list of pages as a compact range string: [1,2,3,5] → "1-3,5". */
export function formatPageRange(pages: number[]): string {
  const sorted = [...new Set(pages)].sort((a, b) => a - b);
  const parts: string[] = [];
  let i = 0;
  while (i < sorted.length) {
    const start = sorted[i]!;
    let end = start;
    while (i + 1 < sorted.length && sorted[i + 1] === end + 1) {
      end = sorted[++i]!;
    }
    parts.push(start === end ? `${start}` : `${start}-${end}`);
    i++;
  }
  return parts.join(',');
}
