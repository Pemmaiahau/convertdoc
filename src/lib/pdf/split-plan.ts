import { chunkPages, parsePageGroups, parsePageRange } from '../page-range';

export type SplitMode = 'ranges' | 'every' | 'everyN' | 'selected' | 'size';

export interface SplitOptions {
  mode: SplitMode;
  /** For 'ranges': "1-3,5,8-10" → one file per comma group. */
  ranges: string;
  /** For 'everyN'. */
  n: number;
  /** For 'selected': 1-based pages; one file containing them all (or one per page when `separate`). */
  selected: number[];
  separate: boolean;
  /** For 'size': max bytes per output. */
  maxBytes: number;
}

/**
 * Turn split options into page groups (1-based). Size-based splitting is
 * resolved by the worker since it needs to measure output bytes.
 */
export function planSplit(opts: SplitOptions, pageCount: number): number[][] {
  switch (opts.mode) {
    case 'ranges': {
      const groups = parsePageGroups(opts.ranges, pageCount);
      if (!groups.length) throw new Error('No page ranges given');
      return groups;
    }
    case 'every':
      return chunkPages(pageCount, 1);
    case 'everyN':
      return chunkPages(pageCount, Math.max(1, Math.floor(opts.n)));
    case 'selected': {
      const pages = [...new Set(opts.selected)].filter((p) => p >= 1 && p <= pageCount).sort((a, b) => a - b);
      if (!pages.length) throw new Error('No pages selected');
      return opts.separate ? pages.map((p) => [p]) : [pages];
    }
    case 'size':
      // Placeholder: the worker measures sizes; start from one page per group.
      return chunkPages(pageCount, 1);
  }
}

/** Validate a ranges string, returning a message or null. */
export function validateRanges(ranges: string, pageCount: number): string | null {
  try {
    parsePageRange(ranges, pageCount);
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : 'Invalid range';
  }
}

/** Name suffix for a group, e.g. "pages-1-3" or "page-5". */
export function groupSuffix(group: number[]): string {
  if (group.length === 1) return `page-${group[0]}`;
  const first = group[0]!;
  const last = group[group.length - 1]!;
  const contiguous = group.every((p, i) => p === first + i);
  return contiguous ? `pages-${first}-${last}` : `pages-${group.join('_')}`;
}
