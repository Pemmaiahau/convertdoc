/**
 * The browser ConverterEngine: dispatches to the per-format implementations.
 * Everything runs on the user's device; no server engine exists.
 */
import { docxToPdfDirect, docxToPrint } from './docx';
import { recognise, textToDocx, type OcrLang } from './ocr';
import { pdfToDocxImages, pdfToDocxText } from './pdf-to-docx';
import { pptxToPdf } from './pptx';
import { xlsxToPdfDirect, xlsxToPrint, type SheetOptions } from './xlsx';
import type { ConvertOptions, ConvertProgress, ConvertResult, ConverterEngine, OfficeInput, OfficeOutput } from './types';

export interface BrowserConvertOptions extends ConvertOptions {
  scale?: number;
  sheet?: Partial<SheetOptions>;
  dpi?: number;
  /** OCR output: txt or docx. */
  ocrOutput?: 'txt' | 'docx';
  /** For PPTX pictures in exotic formats. */
  imageToJpeg?: (blob: Blob, name: string) => Promise<ArrayBuffer>;
}

const SUPPORT: Record<OfficeInput, OfficeOutput[]> = {
  docx: ['pdf', 'html'],
  xlsx: ['pdf', 'html'],
  csv: ['pdf', 'html'],
  pptx: ['pdf'],
  pdf: ['docx', 'txt'],
  image: ['txt', 'docx'],
};

export const browserEngine: ConverterEngine = {
  id: 'browser',
  runsOn: 'browser',
  supports(input: OfficeInput, output: OfficeOutput) {
    return SUPPORT[input]?.includes(output) ?? false;
  },
  async convert(file: File, input: OfficeInput, output: OfficeOutput, opts: ConvertOptions, onProgress: ConvertProgress): Promise<ConvertResult> {
    const options = opts as BrowserConvertOptions;
    const scale = options.scale ?? 2;
    const quality = options.quality ?? 85;
    switch (input) {
      case 'docx':
        return options.path === 'direct' ? docxToPdfDirect(file, scale, quality, onProgress, options.signal) : docxToPrint(file, onProgress);
      case 'xlsx':
      case 'csv': {
        const sheet: SheetOptions = { landscape: false, fitToWidth: true, gridlines: true, sheets: [], scale, quality, ...options.sheet };
        return options.path === 'direct' ? xlsxToPdfDirect(file, sheet, onProgress, options.signal) : xlsxToPrint(file, sheet, onProgress);
      }
      case 'pptx':
        return pptxToPdf(file, onProgress, options.imageToJpeg ?? (async () => { throw new Error('unsupported picture format'); }), options.signal);
      case 'pdf':
        if (output === 'txt') return recognise(file, (options.languages ?? ['eng']) as OcrLang[], onProgress, options.signal);
        return options.mode === 'image' ? pdfToDocxImages(file, options.dpi ?? 150, onProgress, options.signal) : pdfToDocxText(file, onProgress, options.signal);
      case 'image': {
        const r = await recognise(file, (options.languages ?? ['eng']) as OcrLang[], onProgress, options.signal);
        if (options.ocrOutput === 'docx') return { ...r, blob: await textToDocx(r.text ?? '', file.name), ext: 'docx' };
        return r;
      }
    }
  },
};
