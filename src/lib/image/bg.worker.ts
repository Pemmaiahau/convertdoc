/// <reference lib="webworker" />
/**
 * Background removal worker. @imgly/background-removal fetches its ONNX model
 * and the onnxruntime-web WASM from img.ly's public CDN (too large for our
 * 25 MiB asset limit), turns them into blob: URLs and imports the runtime.
 * Running it in a dedicated worker keeps the UI responsive; the worker script
 * is served without a page CSP, so the page's strict policy is unchanged.
 */
import { expose, transfer } from 'comlink';

export interface BgOptions {
  model: 'isnet_quint8' | 'isnet_fp16';
  /** null = transparent PNG; otherwise fill with this colour. */
  background: string | null;
  format: 'png' | 'webp' | 'jpeg';
  quality: number;
}

export interface BgWorkerApi {
  remove(bytes: ArrayBuffer, type: string, opts: BgOptions, onProgress: (stage: 'download' | 'compute', p: number) => void): Promise<{ bytes: ArrayBuffer; mime: string; width: number; height: number }>;
}

const api: BgWorkerApi = {
  async remove(bytes, type, opts, onProgress) {
    const { removeBackground } = await import('@imgly/background-removal');
    const input = new Blob([bytes], { type: type || 'image/png' });
    const png = await removeBackground(input, {
      model: opts.model,
      device: 'cpu',
      output: { format: 'image/png', quality: 1 },
      progress: (key: string, current: number, total: number) => {
        const p = total ? current / total : 0;
        onProgress(key.startsWith('fetch') ? 'download' : 'compute', p);
      },
    });
    const bitmap = await createImageBitmap(png);
    const { width, height } = bitmap;
    let outBlob: Blob;
    if (opts.background == null && opts.format !== 'jpeg') {
      if (opts.format === 'png') {
        bitmap.close();
        outBlob = png;
      } else {
        const c = new OffscreenCanvas(width, height);
        c.getContext('2d')!.drawImage(bitmap, 0, 0);
        bitmap.close();
        outBlob = await c.convertToBlob({ type: 'image/webp', quality: opts.quality / 100 });
      }
    } else {
      const c = new OffscreenCanvas(width, height);
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = opts.background ?? '#ffffff';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(bitmap, 0, 0);
      bitmap.close();
      const mime = opts.format === 'jpeg' ? 'image/jpeg' : opts.format === 'webp' ? 'image/webp' : 'image/png';
      outBlob = await c.convertToBlob({ type: mime, quality: opts.quality / 100 });
    }
    const out = await outBlob.arrayBuffer();
    return transfer({ bytes: out, mime: outBlob.type, width, height }, [out]);
  },
};

expose(api);
