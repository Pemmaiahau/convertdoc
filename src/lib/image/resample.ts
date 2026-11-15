/**
 * High-quality resampling with pica (Lanczos/mks2013) on raw RGBA buffers.
 * Works in a worker because `resizeBuffer` needs no canvas.
 */
import type { RawImage } from './raw';

interface PicaInstance {
  resizeBuffer(o: { src: Uint8Array; width: number; height: number; toWidth: number; toHeight: number; filter?: string }): Promise<Uint8Array>;
}
type PicaCtor = new (opts?: { features?: string[] }) => PicaInstance;
let picaInstance: Promise<PicaInstance> | undefined;

async function getPica(): Promise<PicaInstance> {
  picaInstance ??= import('pica').then((mod) => {
    const Pica = ((mod as unknown as { default?: PicaCtor }).default ?? (mod as unknown as PicaCtor)) as PicaCtor;
    return new Pica({ features: ['js', 'wasm'] });
  });
  return picaInstance;
}

export async function resample(img: RawImage, toWidth: number, toHeight: number): Promise<RawImage> {
  const w = Math.max(1, Math.round(toWidth));
  const h = Math.max(1, Math.round(toHeight));
  if (w === img.width && h === img.height) return img;
  const pica = await getPica();
  const src = new Uint8Array(img.data.buffer, img.data.byteOffset, img.data.byteLength);
  const out = await pica.resizeBuffer({ src, width: img.width, height: img.height, toWidth: w, toHeight: h, filter: 'mks2013' });
  return { data: new Uint8ClampedArray(out.buffer, out.byteOffset, out.byteLength), width: w, height: h };
}
