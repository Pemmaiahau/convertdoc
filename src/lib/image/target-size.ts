/**
 * Search for encoder settings that produce a file within a byte range.
 * Pure orchestration: the caller supplies `encode` and `resize` callbacks so
 * the algorithm is unit-testable without real codecs.
 */
export interface TargetSizeInput<T> {
  /** Current image (already at the requested dimensions). */
  image: T;
  width: number;
  height: number;
  maxBytes: number;
  /** Optional lower bound ("between 20 and 50 KB"). */
  minBytes?: number;
  /** Encode at a quality 1..100 and return the byte length and payload. */
  encode: (image: T, quality: number) => Promise<{ bytes: number; payload: unknown }>;
  /** Produce a scaled copy. */
  resize: (image: T, width: number, height: number) => Promise<T>;
  /** Whether the format has a quality knob (PNG does not). */
  hasQuality: boolean;
  qualityMin?: number;
  qualityMax?: number;
  /** Maximum dimension-reduction rounds. */
  maxRounds?: number;
  minDimension?: number;
  onProgress?: (fraction: number) => void;
}

export interface TargetSizeResult {
  payload: unknown;
  bytes: number;
  quality: number;
  width: number;
  height: number;
  /** True when the result is within [minBytes, maxBytes]. */
  hit: boolean;
}

export async function fitToTargetSize<T>(input: TargetSizeInput<T>): Promise<TargetSizeResult> {
  const {
    maxBytes,
    minBytes = 0,
    encode,
    resize,
    hasQuality,
    qualityMin = 5,
    qualityMax = 95,
    maxRounds = 8,
    minDimension = 16,
    onProgress,
  } = input;
  let image = input.image;
  let width = input.width;
  let height = input.height;
  let best: TargetSizeResult | undefined;
  let steps = 0;
  const totalSteps = maxRounds * (hasQuality ? 7 : 1);
  const tick = () => onProgress?.(Math.min(1, ++steps / totalSteps));

  for (let round = 0; round < maxRounds; round++) {
    if (hasQuality) {
      // Binary search the highest quality whose size fits under maxBytes.
      let lo = qualityMin;
      let hi = qualityMax;
      let fit: TargetSizeResult | undefined;
      let smallest: TargetSizeResult | undefined;
      while (lo <= hi) {
        const q = Math.floor((lo + hi) / 2);
        const r = await encode(image, q);
        tick();
        const res: TargetSizeResult = { payload: r.payload, bytes: r.bytes, quality: q, width, height, hit: r.bytes <= maxBytes && r.bytes >= minBytes };
        if (!smallest || r.bytes < smallest.bytes) smallest = res;
        if (r.bytes <= maxBytes) {
          fit = res;
          lo = q + 1;
        } else {
          hi = q - 1;
        }
      }
      if (fit) {
        fit.hit = fit.bytes >= minBytes;
        return fit; // largest quality that fits; if below minBytes nothing better exists at this size
      }
      best = smallest;
    } else {
      const r = await encode(image, 100);
      tick();
      const res: TargetSizeResult = { payload: r.payload, bytes: r.bytes, quality: 100, width, height, hit: r.bytes <= maxBytes && r.bytes >= minBytes };
      if (r.bytes <= maxBytes) return res;
      best = res;
    }
    // Still too big at the lowest quality: shrink dimensions. Bytes scale
    // roughly with pixel count, so scale each side by sqrt(target/actual).
    const ratio = Math.sqrt(maxBytes / Math.max(1, best!.bytes)) * 0.92;
    const nw = Math.max(minDimension, Math.floor(width * ratio));
    const nh = Math.max(minDimension, Math.floor(height * ratio));
    if (nw === width && nh === height) break;
    if (nw <= minDimension && nh <= minDimension) break;
    image = await resize(image, nw, nh);
    width = nw;
    height = nh;
  }
  return best!;
}
