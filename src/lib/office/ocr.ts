/**
 * OCR with tesseract.js. The worker and WASM core are served from our own
 * origin (copied to /vendor/tesseract at build time); language data comes from
 * the tessdata CDN (allowed in connect-src) and is cached by the browser.
 */
import { openPdf, renderPage } from '../pdf/pdfjs';
import type { ConvertProgress, ConvertResult } from './types';

export type OcrLang = 'eng' | 'hin';

type Worker = Awaited<ReturnType<typeof import('tesseract.js').createWorker>>;
let workerPromise: Promise<Worker> | undefined;
let workerLangs = '';

async function getWorker(langs: OcrLang[], onProgress: ConvertProgress): Promise<Worker> {
  const key = [...langs].sort().join('+');
  if (workerPromise && workerLangs === key) return workerPromise;
  if (workerPromise) {
    const old = await workerPromise;
    await old.terminate().catch(() => {});
  }
  workerLangs = key;
  workerPromise = (async () => {
    const [{ createWorker, OEM }, { default: workerUrl }] = await Promise.all([import('tesseract.js'), import('tesseract.js/dist/worker.min.js?url')]);
    return createWorker(key, OEM.LSTM_ONLY, {
      workerPath: workerUrl,
      corePath: '/vendor/tesseract',
      langPath: 'https://tessdata.projectnaptha.com/4.0.0',
      logger: (m: { status?: string; progress?: number }) => {
        if (m.status === 'loading language traineddata' || m.status === 'loading tesseract core') onProgress(Math.round((m.progress ?? 0) * 20), 'load');
      },
    });
  })();
  return workerPromise;
}

export async function disposeOcr(): Promise<void> {
  if (!workerPromise) return;
  const w = await workerPromise;
  workerPromise = undefined;
  await w.terminate().catch(() => {});
}

/** Recognise text in an image file or every page of a PDF. */
export async function recognise(file: File, langs: OcrLang[], onProgress: ConvertProgress, signal?: AbortSignal): Promise<ConvertResult> {
  const worker = await getWorker(langs.length ? langs : ['eng'], onProgress);
  onProgress(20, 'recognise');
  const pages: string[] = [];
  const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
  if (isPdf) {
    const doc = await openPdf(file);
    for (let n = 1; n <= doc.numPages; n++) {
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      const r = await renderPage(doc, n, 200 / 72);
      const { data } = await worker.recognize(r.canvas);
      r.canvas.width = r.canvas.height = 0;
      pages.push(data.text.trim());
      onProgress(20 + Math.round((n / doc.numPages) * 78), 'recognise');
    }
  } else {
    const { data } = await worker.recognize(file);
    pages.push(data.text.trim());
  }
  const text = pages.map((t, i) => (pages.length > 1 ? `--- Page ${i + 1} ---\n${t}` : t)).join('\n\n');
  onProgress(100);
  return { blob: new Blob([text], { type: 'text/plain;charset=utf-8' }), ext: 'txt', pages: pages.length, text, note: text.trim() ? `${text.split(/\s+/).filter(Boolean).length} words` : 'No text found' };
}

/** Wrap recognised text into a .docx. */
export async function textToDocx(text: string, title: string): Promise<Blob> {
  const docx = await import('docx');
  const children = text.split(/\n/).map((line) => new docx.Paragraph({ children: [new docx.TextRun({ text: line, size: 22 })], spacing: { after: 80 } }));
  const document = new docx.Document({ creator: 'PixelFit', title, sections: [{ children }] });
  return docx.Packer.toBlob(document);
}
