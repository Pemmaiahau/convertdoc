/**
 * Lazy loaders for the WebAssembly codecs. Each `.wasm` is referenced with a
 * `?url` import so Vite emits it as a hashed asset, and we pass `locateFile`
 * so the Emscripten/wasm-bindgen glue finds it in both the page and workers.
 * Nothing here is imported until a codec is first needed.
 */
import type { RawImage } from './raw';

type Loader<T> = () => Promise<T>;
function once<T>(fn: Loader<T>): Loader<T> {
  let p: Promise<T> | undefined;
  return () => (p ??= fn());
}

const jpegEncode = once(async () => {
  const [{ default: encode, init }, { default: wasmUrl }] = await Promise.all([
    import('@jsquash/jpeg/encode'),
    import('@jsquash/jpeg/codec/enc/mozjpeg_enc.wasm?url'),
  ]);
  await init({ locateFile: () => wasmUrl });
  return encode;
});

const jpegDecode = once(async () => {
  const [{ default: decode, init }, { default: wasmUrl }] = await Promise.all([
    import('@jsquash/jpeg/decode'),
    import('@jsquash/jpeg/codec/dec/mozjpeg_dec.wasm?url'),
  ]);
  await init({ locateFile: () => wasmUrl });
  return decode;
});

const pngEncode = once(async () => {
  const [{ default: encode, init }, { default: wasmUrl }] = await Promise.all([
    import('@jsquash/png/encode'),
    import('@jsquash/png/codec/pkg/squoosh_png_bg.wasm?url'),
  ]);
  await init(wasmUrl);
  return encode;
});

const pngDecode = once(async () => {
  const [{ default: decode, init }, { default: wasmUrl }] = await Promise.all([
    import('@jsquash/png/decode'),
    import('@jsquash/png/codec/pkg/squoosh_png_bg.wasm?url'),
  ]);
  await init(wasmUrl);
  return decode;
});

const oxipng = once(async () => {
  // Single-threaded build (no cross-origin isolation → no SharedArrayBuffer).
  const [{ default: init, optimise_raw }, { default: wasmUrl }] = await Promise.all([
    import('@jsquash/oxipng/codec/pkg/squoosh_oxipng.js'),
    import('@jsquash/oxipng/codec/pkg/squoosh_oxipng_bg.wasm?url'),
  ]);
  await init(wasmUrl);
  return optimise_raw;
});

const webpEncode = once(async () => {
  const { simd } = await import('wasm-feature-detect');
  const useSimd = await simd();
  const [{ default: encode, init }, { default: wasmUrl }] = await Promise.all([
    import('@jsquash/webp/encode'),
    useSimd ? import('@jsquash/webp/codec/enc/webp_enc_simd.wasm?url') : import('@jsquash/webp/codec/enc/webp_enc.wasm?url'),
  ]);
  await init({ locateFile: () => wasmUrl });
  return encode;
});

const webpDecode = once(async () => {
  const [{ default: decode, init }, { default: wasmUrl }] = await Promise.all([
    import('@jsquash/webp/decode'),
    import('@jsquash/webp/codec/dec/webp_dec.wasm?url'),
  ]);
  await init({ locateFile: () => wasmUrl });
  return decode;
});

const avifEncode = once(async () => {
  // Force the single-threaded encoder: the MT build needs SharedArrayBuffer.
  const [{ default: factory }, { initEmscriptenModule }, { default: wasmUrl }, meta] = await Promise.all([
    import('@jsquash/avif/codec/enc/avif_enc.js'),
    import('@jsquash/avif/utils.js'),
    import('@jsquash/avif/codec/enc/avif_enc.wasm?url'),
    import('@jsquash/avif/meta.js'),
  ]);
  const module = await initEmscriptenModule(factory, undefined, { locateFile: () => wasmUrl });
  return (img: RawImage, options: Partial<typeof meta.defaultOptions>) => {
    const result = module.encode(img.data, img.width, img.height, { ...meta.defaultOptions, ...options });
    if (!result) throw new Error('AVIF encoding failed');
    return result.buffer as ArrayBuffer;
  };
});

const avifDecode = once(async () => {
  const [{ default: decode, init }, { default: wasmUrl }] = await Promise.all([
    import('@jsquash/avif/decode'),
    import('@jsquash/avif/codec/dec/avif_dec.wasm?url'),
  ]);
  await init({ locateFile: () => wasmUrl });
  return decode;
});

const heif = once(async () => {
  const { default: factory } = await import('libheif-js/libheif-wasm/libheif-bundle.mjs');
  return factory() as Promise<HeifModule>;
});

interface HeifImage {
  get_width(): number;
  get_height(): number;
  display(target: { data: Uint8ClampedArray; width: number; height: number }, cb: (r: { data: Uint8ClampedArray; width: number; height: number } | null) => void): void;
  free?(): void;
}
interface HeifModule {
  HeifDecoder: new () => { decode(bytes: Uint8Array): HeifImage[] };
}

export const codecs = { jpegEncode, jpegDecode, pngEncode, pngDecode, oxipng, webpEncode, webpDecode, avifEncode, avifDecode, heif };
export type { HeifImage, HeifModule };
