/// <reference lib="webworker" />
import { expose } from 'comlink';

/**
 * Pass-through engine worker used by tools whose real engine is not built
 * yet, and by the e2e tests of the shared pipeline. It streams the input
 * through in chunks so progress, cancellation and transfer are exercised.
 */
export interface PassthroughApi {
  process(file: File, onProgress: (p: number) => void): Promise<{ bytes: ArrayBuffer; type: string }>;
}

const api: PassthroughApi = {
  async process(file, onProgress) {
    const chunkSize = 1024 * 1024;
    const out = new Uint8Array(file.size);
    let offset = 0;
    while (offset < file.size) {
      const slice = await file.slice(offset, offset + chunkSize).arrayBuffer();
      out.set(new Uint8Array(slice), offset);
      offset += slice.byteLength;
      onProgress(Math.min(99, Math.round((offset / Math.max(1, file.size)) * 100)));
      // Yield so progress messages can flush.
      await new Promise((r) => setTimeout(r, 0));
    }
    onProgress(100);
    return { bytes: out.buffer, type: file.type };
  },
};

expose(api);
