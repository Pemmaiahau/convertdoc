declare module 'utif' {
  interface IFD {
    width: number;
    height: number;
    data?: Uint8Array;
    [tag: string]: unknown;
  }
  const UTIF: {
    decode(buffer: ArrayBuffer): IFD[];
    decodeImage(buffer: ArrayBuffer, ifd: IFD): void;
    toRGBA8(ifd: IFD): Uint8Array;
    encodeImage(rgba: Uint8Array, w: number, h: number, metadata?: Record<string, unknown>): ArrayBuffer;
  };
  export default UTIF;
}

declare module 'libheif-js/libheif-wasm/libheif-bundle.mjs' {
  const factory: (overrides?: Record<string, unknown>) => Promise<unknown>;
  export default factory;
}

declare module 'gifenc' {
  export type PaletteFormat = 'rgb565' | 'rgb444' | 'rgba4444';
  export function quantize(rgba: Uint8Array | Uint8ClampedArray, maxColors: number, options?: { format?: PaletteFormat; oneBitAlpha?: boolean | number; clearAlpha?: boolean; clearAlphaThreshold?: number; clearAlphaColor?: number }): number[][];
  export function applyPalette(rgba: Uint8Array | Uint8ClampedArray, palette: number[][], format?: PaletteFormat): Uint8Array;
  export function nearestColorIndex(palette: number[][], pixel: number[]): number;
  export interface GIFEncoderInstance {
    writeFrame(index: Uint8Array, width: number, height: number, opts?: { palette?: number[][]; first?: boolean; transparent?: boolean; transparentIndex?: number; delay?: number; repeat?: number; dispose?: number }): void;
    finish(): void;
    bytes(): Uint8Array;
    bytesView(): Uint8Array;
    reset(): void;
  }
  export function GIFEncoder(opts?: { auto?: boolean; initialCapacity?: number }): GIFEncoderInstance;
}

declare module '@jsquash/avif/utils.js' {
  export function initEmscriptenModule<T = { encode(data: Uint8ClampedArray, w: number, h: number, options: unknown): Uint8Array | null }>(
    factory: unknown,
    wasmModule?: WebAssembly.Module,
    overrides?: Record<string, unknown>,
  ): Promise<T>;
}

declare module '@jsquash/avif/meta.js' {
  export const defaultOptions: {
    quality: number;
    qualityAlpha: number;
    denoiseLevel: number;
    tileColsLog2: number;
    tileRowsLog2: number;
    speed: number;
    subsample: number;
    chromaDeltaQ: boolean;
    sharpness: number;
    tune: number;
    enableSharpYUV: boolean;
    bitDepth: number;
  };
}

declare module '@jsquash/avif/codec/enc/avif_enc.js' {
  const factory: unknown;
  export default factory;
}

declare module '@jsquash/oxipng/codec/pkg/squoosh_oxipng.js' {
  export default function init(input?: string | URL | Request | BufferSource | WebAssembly.Module): Promise<unknown>;
  export function optimise(data: Uint8Array, level: number, interlace: boolean, optimiseAlpha: boolean): Uint8Array;
  export function optimise_raw(data: Uint8ClampedArray | Uint8Array, width: number, height: number, level: number, interlace: boolean, optimiseAlpha: boolean): Uint8Array;
}

declare module '@neslinesli93/qpdf-wasm/dist/qpdf.wasm?url' {
  const url: string;
  export default url;
}
