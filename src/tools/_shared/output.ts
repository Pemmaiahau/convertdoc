import type { QueueItem } from '@/tools/types';
import { DEFAULT_OUTPUT, formatFromMime, type OutputFormat, type OutputSpec } from '@/lib/image/types';
import { KB } from '@/tools/types';

/** 'keep' means "same family as the input"; resolved per file. */
export type FormatChoice = 'keep' | OutputFormat;

/** Shared output options that most image tools expose. */
export interface OutputOptions {
  format: FormatChoice;
  quality: number;
  lossless: boolean;
  background: string;
  stripMetadata: boolean;
  pngOptimise: number;
}

export const DEFAULT_OUTPUT_OPTIONS: OutputOptions = {
  format: 'keep',
  quality: 82,
  lossless: false,
  background: '#ffffff',
  stripMetadata: true,
  pngOptimise: 2,
};

function extOf(name: string): string {
  const i = name.lastIndexOf('.');
  return i >= 0 ? name.slice(i + 1).toLowerCase() : '';
}

/** Resolve the output format for a file when the user chose "keep original". */
export function resolveFormat(choice: FormatChoice, item: Pick<QueueItem, 'type' | 'name'>): OutputFormat {
  if (choice !== 'keep') return choice;
  const ext = extOf(item.name);
  if (item.type === 'image/svg+xml' || ext === 'svg') return 'png';
  if (item.type === 'image/heic' || item.type === 'image/heif' || ext === 'heic' || ext === 'heif') return 'jpeg';
  if (item.type === 'image/x-icon' || item.type === 'image/vnd.microsoft.icon' || ext === 'ico') return 'png';
  if (item.type) return formatFromMime(item.type);
  switch (ext) {
    case 'jpg':
    case 'jpeg':
      return 'jpeg';
    case 'webp':
      return 'webp';
    case 'avif':
      return 'avif';
    case 'gif':
      return 'gif';
    case 'bmp':
      return 'bmp';
    case 'tif':
    case 'tiff':
      return 'tiff';
    default:
      return 'png';
  }
}

export function buildOutputSpec(opts: OutputOptions, item: Pick<QueueItem, 'type' | 'name'>, extra: Partial<OutputSpec> = {}): OutputSpec {
  return {
    ...DEFAULT_OUTPUT,
    format: resolveFormat(opts.format, item),
    quality: opts.quality,
    lossless: opts.lossless,
    background: opts.background,
    keepExif: !opts.stripMetadata,
    pngOptimise: opts.pngOptimise,
    ...extra,
  };
}

export const kbToBytes = (kb: number) => Math.max(1, Math.round(kb * KB));
