/**
 * Atkinson 1-bit dithering, vendored/adapted from `canvas-dither` v1.0.1.
 *
 * Original: https://github.com/NielsLeenheer/CanvasDither
 * Copyright (c) Niels Leenheer — MIT License.
 * Full license text: see `THIRD-PARTY-LICENSES.txt`.
 *
 * This adaptation:
 *  - accepts raw RGBA `ImageData`-shaped input (no DOM dependency, Node-testable);
 *  - preserves transparency so a dithered object can be composited on paper;
 *  - auto-levels luminance (1%–99% percentile) so the Maillard crust reads crisply
 *    on a thermal receipt instead of collapsing into a muddy gray rectangle;
 *  - returns RGBA ink (black + alpha) rather than grayscale pixels.
 *
 * Atkinson diffuses only 6/8 of each pixel's quantization error, which is what
 * gives thermal-printer / classic-Mac output its characteristic crisp contrast.
 */

export interface AtkinsonImageLike {
  width: number;
  height: number;
  data: Uint8ClampedArray | Uint8Array;
}

export interface AtkinsonOptions {
  /** Pixels below this alpha are treated as paper (never inked). */
  alphaThreshold?: number;
  /** Stretch luminance to full 0–255 before thresholding. */
  autoLevels?: boolean;
  /** Lower percentile for auto-levels, 0..1. */
  lowPercentile?: number;
  /** Upper percentile for auto-levels, 0..1. */
  highPercentile?: number;
  /** Luminance below this becomes ink. */
  threshold?: number;
}

const LUM_R = 0.299;
const LUM_G = 0.587;
const LUM_B = 0.114;

function clampByte(value: number): number {
  return value < 0 ? 0 : value > 255 ? 255 : value;
}

/**
 * Returns RGBA pixels: ink pixels are opaque black, paper pixels are transparent.
 * Callers draw the result over their paper color.
 */
export function atkinsonInk(
  image: AtkinsonImageLike,
  options: AtkinsonOptions = {}
): Uint8ClampedArray {
  const width = Math.max(0, Math.floor(image.width));
  const height = Math.max(0, Math.floor(image.height));
  const src = image.data;
  const out = new Uint8ClampedArray(width * height * 4);
  if (width === 0 || height === 0 || src.length < width * height * 4) return out;

  const alphaThreshold = options.alphaThreshold ?? 24;
  const threshold = options.threshold ?? 129;
  const autoLevels = options.autoLevels ?? true;
  const lowPct = Math.min(0.45, Math.max(0, options.lowPercentile ?? 0.01));
  const highPct = Math.min(0.99, Math.max(0.55, options.highPercentile ?? 0.99));

  const pixelCount = width * height;
  const lum = new Float32Array(pixelCount);
  const opaque = new Uint8Array(pixelCount);

  // Histogram for percentile auto-levels (cheap, deterministic).
  const histogram = new Uint32Array(256);
  let opaqueCount = 0;

  for (let p = 0, i = 0; p < pixelCount; p += 1, i += 4) {
    const a = src[i + 3];
    if (a < alphaThreshold) {
      lum[p] = 255;
      opaque[p] = 0;
      continue;
    }
    const l = src[i] * LUM_R + src[i + 1] * LUM_G + src[i + 2] * LUM_B;
    lum[p] = l;
    opaque[p] = 1;
    histogram[Math.round(clampByte(l))] += 1;
    opaqueCount += 1;
  }

  if (opaqueCount === 0) return out;

  let low = 0;
  let high = 255;
  if (autoLevels) {
    const lowTarget = Math.floor(opaqueCount * lowPct);
    const highTarget = Math.ceil(opaqueCount * highPct);
    let acc = 0;
    for (let v = 0; v < 256; v += 1) {
      acc += histogram[v];
      if (acc >= lowTarget) {
        low = v;
        break;
      }
    }
    acc = 0;
    for (let v = 0; v < 256; v += 1) {
      acc += histogram[v];
      if (acc >= highTarget) {
        high = v;
        break;
      }
    }
    if (high - low < 8) {
      // Flat images (paper, empty pan) should not get amplified into noise.
      low = 0;
      high = 255;
    }
  }

  const range = Math.max(1, high - low);
  if (autoLevels) {
    for (let p = 0; p < pixelCount; p += 1) {
      if (!opaque[p]) continue;
      lum[p] = ((lum[p] - low) / range) * 255;
    }
  }

  // Classic Atkinson error diffusion. Only opaque pixels receive error, so the
  // silhouette stays clean against the paper instead of bleeding ink outward.
  for (let y = 0; y < height; y += 1) {
    const row = y * width;
    for (let x = 0; x < width; x += 1) {
      const p = row + x;
      if (!opaque[p]) continue;

      const oldValue = lum[p];
      const newValue = oldValue < threshold ? 0 : 255;
      const error = Math.floor((oldValue - newValue) / 8);
      const outIndex = p * 4;

      if (newValue === 0) {
        out[outIndex] = 0;
        out[outIndex + 1] = 0;
        out[outIndex + 2] = 0;
        out[outIndex + 3] = 255;
      }

      // 1/8 to each of six neighbours (x+1, x+2, x-1/y+1, x/y+1, x+1/y+1, x/y+2).
      const diffuse = (nx: number, ny: number): void => {
        if (nx < 0 || nx >= width || ny < 0 || ny >= height) return;
        const np = ny * width + nx;
        if (!opaque[np]) return;
        lum[np] += error;
      };

      diffuse(x + 1, y);
      diffuse(x + 2, y);
      diffuse(x - 1, y + 1);
      diffuse(x, y + 1);
      diffuse(x + 1, y + 1);
      diffuse(x, y + 2);
    }
  }

  return out;
}

/** Fraction of opaque pixels that became ink. Useful for tests/QA. */
export function inkRatio(inkRgba: Uint8ClampedArray): number {
  let ink = 0;
  let total = 0;
  for (let i = 0; i < inkRgba.length; i += 4) {
    total += 1;
    if (inkRgba[i + 3] > 0) ink += 1;
  }
  return total === 0 ? 0 : ink / total;
}
