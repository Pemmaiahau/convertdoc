/**
 * Edit PDF data model. Every coordinate is in PDF points relative to the page
 * *as displayed* (after /Rotate and the crop box), origin top-left, y down.
 * That is the same space pdf.js renders at scale 1.
 */

export interface EditRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface ElementBase {
  id: string;
  /** 1-based page number. */
  page: number;
}

export interface TextElement extends ElementBase {
  type: 'text';
  /** Left edge and top of the first line. */
  x: number;
  y: number;
  text: string;
  /** Font key, see src/tools/edit-pdf/fonts.ts. */
  font: string;
  size: number;
  color: string;
  bold: boolean;
  italic: boolean;
  /** Set when this element replaces text that was already on the page. */
  replaces?: ReplacedText;
}

export interface ReplacedText {
  /** Area of the original text. */
  rect: EditRect;
  /** Page colour behind it, used when the characters cannot be removed. */
  background: string;
  original: string;
}

export interface BoxElement extends ElementBase, EditRect {
  type: 'whiteout' | 'highlight';
  color: string;
}

export interface ImageElement extends ElementBase, EditRect {
  type: 'image';
  dataUrl: string;
}

export interface MarkElement extends ElementBase, EditRect {
  type: 'check' | 'cross';
  color: string;
}

export type EditElement = TextElement | BoxElement | ImageElement | MarkElement;

/** Distance from the top of a line to its baseline, as a fraction of size. */
export const BASELINE = 0.9;
/** Line height as a fraction of size. */
export const LINE_HEIGHT = 1.2;

/* ---------- What the worker receives ---------- */

export type FontSource =
  /** One of the 14 standard PDF fonts, by its PostScript name. */
  | { kind: 'standard'; name: string }
  | { kind: 'embedded'; id: string };

export type EditOp =
  | { type: 'text'; page: number; x: number; y: number; lines: string[]; size: number; color: string; font: FontSource }
  | ({ type: 'fill'; page: number; color: string; multiply?: boolean } & EditRect)
  | ({ type: 'image'; page: number; kind: 'png' | 'jpeg'; bytes: ArrayBuffer } & EditRect)
  | ({ type: 'check' | 'cross'; page: number; color: string } & EditRect);

export interface TextRemoval {
  page: number;
  rect: EditRect;
  background: string;
}

export interface EditRequest {
  removals: TextRemoval[];
  ops: EditOp[];
  /** Font files referenced by `{ kind: 'embedded' }` sources. */
  fonts: Record<string, ArrayBuffer>;
}

export interface EditResult {
  bytes: ArrayBuffer;
  /** Replaced areas whose characters were deleted from the page. */
  removed: number;
  /** Replaced areas that could only be painted over. */
  covered: number;
}
