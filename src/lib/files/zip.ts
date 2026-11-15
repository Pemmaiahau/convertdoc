import { Zip, ZipPassThrough, ZipDeflate } from 'fflate';

export interface ZipEntry {
  name: string;
  blob: Blob;
}

const ALREADY_COMPRESSED = /\.(jpe?g|png|webp|avif|gif|heic|heif|pdf|zip|mp4|mp3|docx|xlsx|pptx)$/i;

/**
 * Build a ZIP from blobs with streaming (low memory) using fflate.
 * Already-compressed formats are stored, everything else is deflated.
 */
export async function zipBlobs(
  entries: ZipEntry[],
  onProgress?: (done: number, total: number) => void,
  signal?: AbortSignal,
): Promise<Blob> {
  const chunks: Uint8Array[] = [];
  const zip = new Zip();
  let finished: () => void = () => {};
  let failed: (e: Error) => void = () => {};
  const done = new Promise<void>((resolve, reject) => {
    finished = resolve;
    failed = reject;
  });
  zip.ondata = (err, chunk, final) => {
    if (err) {
      failed(err);
      return;
    }
    chunks.push(chunk);
    if (final) finished();
  };

  const used = new Set<string>();
  for (let i = 0; i < entries.length; i++) {
    if (signal?.aborted) {
      zip.terminate();
      throw new DOMException('Aborted', 'AbortError');
    }
    const entry = entries[i]!;
    let name = entry.name.replace(/^\/+/, '');
    // Guarantee unique entry names.
    if (used.has(name)) {
      const dot = name.lastIndexOf('.');
      const base = dot > 0 ? name.slice(0, dot) : name;
      const ext = dot > 0 ? name.slice(dot) : '';
      let n = 1;
      while (used.has(`${base} (${n})${ext}`)) n++;
      name = `${base} (${n})${ext}`;
    }
    used.add(name);
    const file = ALREADY_COMPRESSED.test(name) ? new ZipPassThrough(name) : new ZipDeflate(name, { level: 6 });
    file.mtime = new Date();
    zip.add(file);
    const reader = entry.blob.stream().getReader();
    for (;;) {
      const { value, done: eof } = await reader.read();
      if (eof) break;
      file.push(value, false);
    }
    file.push(new Uint8Array(0), true);
    onProgress?.(i + 1, entries.length);
  }
  zip.end();
  await done;
  return new Blob(chunks as BlobPart[], { type: 'application/zip' });
}
