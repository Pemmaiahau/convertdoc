import type { FitMode } from '../units';
import type { RawImage, Rect } from './raw';
import type { BorderSpec, ImageWatermark } from './overlay';

export type OutputFormat = 'jpeg' | 'png' | 'webp' | 'avif' | 'gif' | 'bmp' | 'tiff' | 'ico';

export const OUTPUT_FORMATS: { value: OutputFormat; label: string; mime: string; ext: string; hasAlpha: boolean; hasQuality: boolean }[] = [
  { value: 'jpeg', label: 'JPG', mime: 'image/jpeg', ext: 'jpg', hasAlpha: false, hasQuality: true },
  { value: 'png', label: 'PNG', mime: 'image/png', ext: 'png', hasAlpha: true, hasQuality: false },
  { value: 'webp', label: 'WebP', mime: 'image/webp', ext: 'webp', hasAlpha: true, hasQuality: true },
  { value: 'avif', label: 'AVIF', mime: 'image/avif', ext: 'avif', hasAlpha: true, hasQuality: true },
  { value: 'gif', label: 'GIF', mime: 'image/gif', ext: 'gif', hasAlpha: true, hasQuality: false },
  { value: 'bmp', label: 'BMP', mime: 'image/bmp', ext: 'bmp', hasAlpha: true, hasQuality: false },
  { value: 'tiff', label: 'TIFF', mime: 'image/tiff', ext: 'tiff', hasAlpha: true, hasQuality: false },
  { value: 'ico', label: 'ICO (favicon)', mime: 'image/x-icon', ext: 'ico', hasAlpha: true, hasQuality: false },
];

export function formatInfo(format: OutputFormat) {
  return OUTPUT_FORMATS.find((f) => f.value === format)!;
}

/** Map a sniffed/declared MIME type to an output format (for "keep original"). */
export function formatFromMime(mime: string): OutputFormat {
  switch (mime) {
    case 'image/jpeg':
      return 'jpeg';
    case 'image/webp':
      return 'webp';
    case 'image/avif':
      return 'avif';
    case 'image/gif':
      return 'gif';
    case 'image/bmp':
      return 'bmp';
    case 'image/tiff':
      return 'tiff';
    case 'image/x-icon':
    case 'image/vnd.microsoft.icon':
      return 'ico';
    default:
      return 'png';
  }
}

export interface ResizeSpec {
  width: number;
  height: number;
  fit: FitMode;
  /** Hex colour for padding (contain) or null for transparent. */
  background: string | null;
  noEnlarge: boolean;
}

export interface OutputSpec {
  format: OutputFormat;
  /** 1..100 for lossy formats. */
  quality: number;
  /** Lossless mode for WebP/AVIF; PNG is always lossless. */
  lossless: boolean;
  /** Background colour used when the format cannot keep alpha. */
  background: string;
  /** DPI written into JPEG (JFIF), PNG (pHYs), BMP and TIFF. */
  dpi?: number;
  /** Keep EXIF from the source (JPEG → JPEG only). Orientation is reset to 1. */
  keepExif: boolean;
  /** OxiPNG optimisation level 0..6 (PNG only; 0 = skip). */
  pngOptimise: number;
  /** ICO sizes to include. */
  icoSizes: number[];
  /** Encoder effort for AVIF (0 fastest .. 10 slowest). */
  avifSpeed?: number;
}

export interface TargetSizeSpec {
  maxBytes: number;
  minBytes?: number;
}

export interface ImageJob {
  /** Apply EXIF orientation before anything else. */
  autoOrient: boolean;
  rotate: 0 | 90 | 180 | 270;
  flipH: boolean;
  flipV: boolean;
  /** Crop rectangle in source pixels (after orientation). */
  crop?: Rect;
  resize?: ResizeSpec;
  /** Drawn after resizing. */
  watermark?: ImageWatermark;
  /** Added after the watermark (grows the canvas). */
  border?: BorderSpec;
  output: OutputSpec;
  targetSize?: TargetSizeSpec;
  /** For animated GIF / multi-page TIFF inputs. */
  frames: 'first' | 'all';
  /** Strip all metadata (default true: outputs are rebuilt from pixels). */
  stripMetadata: boolean;
  /**
   * Lossless metadata removal only (EXIF tool): bytes are rewritten without
   * re-encoding. Only valid for JPEG/PNG/WebP inputs.
   */
  losslessStripOnly?: boolean;
}

export const DEFAULT_OUTPUT: OutputSpec = {
  format: 'jpeg',
  quality: 82,
  lossless: false,
  background: '#ffffff',
  keepExif: false,
  pngOptimise: 2,
  icoSizes: [16, 32, 48, 64, 128, 256],
  avifSpeed: 6,
};

export interface ProbeResult {
  width: number;
  height: number;
  /** MIME detected from bytes. */
  type: string;
  frames: number;
  orientation?: number;
  dpi?: number;
  hasAlpha: boolean;
}

export interface JobOutput {
  /** Primary output bytes. */
  bytes: ArrayBuffer;
  mime: string;
  ext: string;
  width: number;
  height: number;
  /** Extra files (e.g. every GIF frame / TIFF page). */
  extras?: { bytes: ArrayBuffer; mime: string; ext: string; suffix: string }[];
  note?: string;
  quality?: number;
}

/** Input to the worker: either file bytes or already-decoded pixels (SVG). */
export type JobSource =
  | { kind: 'bytes'; bytes: ArrayBuffer; type: string; name: string }
  | { kind: 'raw'; image: RawImage; type: string; name: string };
