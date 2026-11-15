export interface PdfPageInfo {
  /** Points, after /Rotate is considered (visual size). */
  width: number;
  height: number;
  rotation: number;
}

export interface PdfInfo {
  pages: number;
  sizes: PdfPageInfo[];
  encrypted: boolean;
  hasForm: boolean;
  metadata: PdfMetadata;
  /** Count of image XObjects found (for compress/extract hints). */
  images: number;
}

export interface PdfMetadata {
  title?: string;
  author?: string;
  subject?: string;
  keywords?: string;
  creator?: string;
  producer?: string;
  creationDate?: string;
  modificationDate?: string;
}

export type NumberPosition = 'bottom-center' | 'bottom-left' | 'bottom-right' | 'top-center' | 'top-left' | 'top-right';

export interface PageNumberOptions {
  position: NumberPosition;
  /** Template: {n} page number, {total} page count. */
  format: string;
  fontSize: number;
  /** Margin from the edge in points. */
  margin: number;
  start: number;
  /** 1-based pages to number; empty = all. */
  pages: number[];
  color: string;
}

export type WatermarkPosition = 'center' | 'tile' | 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right' | 'diagonal';

export interface WatermarkOptions {
  kind: 'text' | 'image';
  text: string;
  fontSize: number;
  color: string;
  opacity: number;
  rotation: number;
  position: WatermarkPosition;
  /** Image watermark bytes (PNG or JPEG) and relative width (0..1 of page width). */
  image?: { bytes: ArrayBuffer; kind: 'png' | 'jpeg' };
  imageScale: number;
  pages: number[];
}

export type CompressPreset = 'low' | 'medium' | 'high';

export interface CompressResult {
  bytes: ArrayBuffer;
  originalSize: number;
  imagesProcessed: number;
  imagesSkipped: number;
}

export interface OrganisePage {
  /** 0-based source page index, or 'blank'. */
  src: number | 'blank';
  /** Additional rotation in degrees (0/90/180/270). */
  rotate: number;
}

export interface ImagePlacement {
  bytes: ArrayBuffer;
  kind: 'jpeg' | 'png';
  width: number;
  height: number;
}

export interface ImagesToPdfOptions {
  pageSize: 'a4' | 'letter' | 'legal' | 'a3' | 'a5' | 'fit';
  orientation: 'portrait' | 'landscape' | 'auto';
  /** Margin in points. */
  margin: number;
  fit: 'contain' | 'cover';
  perPage: number;
  /** DPI used for 'fit' page size. */
  dpi: number;
  /** Metadata title. */
  title?: string;
}

export interface ProtectOptions {
  userPassword: string;
  ownerPassword: string;
  allowPrint: boolean;
  allowCopy: boolean;
  allowModify: boolean;
  allowAnnotate: boolean;
}

export interface ExtractedImage {
  bytes: ArrayBuffer;
  mime: string;
  ext: string;
  width: number;
  height: number;
}

/** A signature placement, relative to the displayed page (0..1, top-left origin). */
export interface StampPlacement {
  page: number;
  x: number;
  y: number;
  /** Width as a fraction of the page width; height follows the image ratio. */
  width: number;
}

export type FormValue = string | boolean | string[];

export type FormField =
  | { name: string; type: 'text'; value: string; multiline: boolean; maxLength?: number; readOnly: boolean }
  | { name: string; type: 'checkbox'; value: boolean; readOnly: boolean }
  | { name: string; type: 'radio' | 'dropdown'; value: string; options: string[]; readOnly: boolean }
  | { name: string; type: 'optionlist'; value: string[]; options: string[]; readOnly: boolean };
