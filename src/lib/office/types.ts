/**
 * ConverterEngine: the seam between the Office tool UIs and the conversion
 * implementation. Only the browser engine exists today; a server engine
 * could implement the same interface later without touching the UI.
 */
export type OfficeInput = 'docx' | 'xlsx' | 'csv' | 'pptx' | 'pdf' | 'image';
export type OfficeOutput = 'pdf' | 'docx' | 'txt' | 'html';

export interface ConvertProgress {
  (percent: number, stage?: string): void;
}

export interface ConvertOptions {
  /** Where supported: 'vector' prints through the browser; 'direct' rasterises. */
  path?: 'vector' | 'direct';
  landscape?: boolean;
  fitToWidth?: boolean;
  quality?: number;
  /** PDF → Word: rebuild text or place page images. */
  mode?: 'text' | 'image';
  /** OCR languages, e.g. ['eng', 'hin']. */
  languages?: string[];
  signal?: AbortSignal;
}

export interface ConvertResult {
  blob: Blob;
  ext: string;
  /** Number of pages/sheets/slides handled. */
  pages?: number;
  /** Extracted text (OCR, PDF → Word) for display. */
  text?: string;
  note?: string;
  /** For vector print: the HTML that was sent to the print dialog. */
  html?: string;
}

export interface ConverterEngine {
  readonly id: string;
  readonly runsOn: 'browser' | 'server';
  supports(input: OfficeInput, output: OfficeOutput): boolean;
  convert(file: File, input: OfficeInput, output: OfficeOutput, options: ConvertOptions, onProgress: ConvertProgress): Promise<ConvertResult>;
}

export class OfficeFileError extends Error {
  constructor(
    message: string,
    public readonly code: 'password' | 'legacy' | 'corrupted' | 'unsupported' | 'empty',
  ) {
    super(message);
    this.name = 'OfficeFileError';
  }
}

export const OFFICE_MAX_BYTES = 25 * 1024 * 1024;
