import { GIFEncoder, applyPalette, quantize } from 'gifenc';
import type { EncodedGif, RgbaFrame } from '../core/types';

/**
 * Thin, deterministic wrapper around MIT `gifenc` (Matt DesLauriers).
 * See `THIRD-PARTY-LICENSES.txt`.
 *
 * We quantize ONE shared global palette from a handful of representative frames
 * and reuse it for every frame. Per-frame palettes roughly double the byte size
 * and make long-press/GIF sharing hit the WeChat size wall.
 */

export interface EncodeGifOptions {
  width: number;
  height: number;
  /** Frame delay in ms (GIF stores centiseconds). */
  delayMs?: number;
  /** 0 = loop forever. */
  repeat?: number;
  /** Palette size for the shared global palette. */
  colors?: number;
}

export interface EncodeGifBudgetOptions extends EncodeGifOptions {
  maxBytes: number;
  /** [colors, frameStep] attempts in order; frameStep keeps every Nth frame and scales delay. */
  attempts?: ReadonlyArray<readonly [number, number]>;
}

const DEFAULT_ATTEMPTS: ReadonlyArray<readonly [number, number]> = [
  [64, 1],
  [40, 1],
  [24, 1],
  [16, 1],
  [12, 2],
  [8, 2],
  [6, 3],
  [4, 4],
];

function assertFrame(frame: RgbaFrame, width: number, height: number): Uint8Array {
  if (frame.width !== width || frame.height !== height) {
    throw new RangeError(
      `GIF frame size ${frame.width}x${frame.height} does not match ${width}x${height}`
    );
  }
  const expected = width * height * 4;
  if (frame.data.length !== expected) {
    throw new RangeError(`GIF frame has ${frame.data.length} bytes, expected ${expected}`);
  }
  // gifenc wraps the passed view's `.buffer` in a Uint32Array, so byteOffset must be 0.
  if (frame.data instanceof Uint8Array && frame.data.byteOffset === 0 && frame.data.byteLength === expected) {
    return frame.data;
  }
  return new Uint8Array(frame.data);
}

function buildPaletteSource(
  frames: RgbaFrame[],
  width: number,
  height: number
): Uint8Array {
  const frameBytes = width * height * 4;
  if (frames.length <= 4) {
    const sampleCount = frames.length;
    // Sample every pixel for tiny frame counts, otherwise stride to keep quantize fast.
    const stride = frames.length === 1 ? 1 : 2;
    const strideBytes = stride * 4;
    const pixelsPerFrame = Math.ceil((width * height) / stride);
    const out = new Uint8Array(pixelsPerFrame * sampleCount * 4);
    let write = 0;
    for (const frame of frames) {
      const data = frame.data;
      for (let i = 0; i < frameBytes; i += strideBytes) {
        out[write] = data[i];
        out[write + 1] = data[i + 1];
        out[write + 2] = data[i + 2];
        out[write + 3] = 255;
        write += 4;
      }
    }
    return write === out.length ? out : out.slice(0, write);
  }
  // More frames: sample up to 4 evenly spaced ones.
  const picks = [0, Math.floor(frames.length / 3), Math.floor((2 * frames.length) / 3), frames.length - 1];
  return buildPaletteSource(picks.map((i) => frames[i]), width, height);
}

/**
 * Encode RGBA frames into a looping GIF89a buffer with a shared palette.
 * Never throws on palette-size overflow (gifenc quantizes to <= requested colors).
 */
export function encodeGif(
  frames: RgbaFrame[],
  options: EncodeGifOptions
): Uint8Array {
  const width = Math.floor(options.width);
  const height = Math.floor(options.height);
  if (frames.length === 0) throw new RangeError('encodeGif requires at least one frame');
  if (width <= 0 || height <= 0) throw new RangeError('encodeGif requires positive dimensions');

  const delayMs = Math.max(20, Math.round(options.delayMs ?? 100));
  const repeat = options.repeat ?? 0;
  const colors = Math.min(256, Math.max(2, Math.floor(options.colors ?? 64)));

  const checked = frames.map((frame) => assertFrame(frame, width, height));
  const paletteSource = buildPaletteSource(
    checked.map((data) => ({ data, width, height })),
    width,
    height
  );
  const palette = quantize(paletteSource, colors, { format: 'rgb565' });
  const gif = GIFEncoder();

  for (let i = 0; i < checked.length; i += 1) {
    const indexed = applyPalette(checked[i], palette, 'rgb565');
    if (i === 0) {
      gif.writeFrame(indexed, width, height, { palette, delay: delayMs, repeat });
    } else {
      gif.writeFrame(indexed, width, height, { delay: delayMs });
    }
  }
  gif.finish();
  return gif.bytes();
}

/** Sample every `step`th frame, preserving total loop duration via delay scaling. */
export function subsampleFrames(
  frames: RgbaFrame[],
  step: number
): { frames: RgbaFrame[]; step: number } {
  const safeStep = Math.max(1, Math.floor(step));
  if (safeStep === 1) return { frames, step: 1 };
  const sampled = frames.filter((_, index) => index % safeStep === 0);
  return { frames: sampled.length > 0 ? sampled : [frames[0]], step: safeStep };
}

/** Encode while tightening palette size / frame rate until the byte cap is met. */
export function encodeGifUnderBudget(
  frames: RgbaFrame[],
  options: EncodeGifBudgetOptions
): EncodedGif & { bytes: Uint8Array } {
  if (frames.length === 0) throw new RangeError('encodeGifUnderBudget requires at least one frame');
  const width = Math.floor(options.width);
  const height = Math.floor(options.height);
  const baseDelay = Math.max(20, Math.round(options.delayMs ?? 100));
  const repeat = options.repeat ?? 0;
  const attempts = options.attempts ?? DEFAULT_ATTEMPTS;
  const maxBytes = Math.max(64, Math.floor(options.maxBytes));

  let smallest: EncodedGif | null = null;

  for (const [colors, frameStep] of attempts) {
    const sampled = subsampleFrames(frames, frameStep);
    const delay = baseDelay * sampled.step;
    const bytes = encodeGif(sampled.frames, {
      width,
      height,
      delayMs: delay,
      repeat,
      colors,
    });
    const result: EncodedGif = {
      bytes,
      width,
      height,
      frameCount: sampled.frames.length,
      delayMs: delay,
      colors,
      frameStep: sampled.step,
      withinBudget: bytes.length <= maxBytes,
    };
    if (!smallest || bytes.length < smallest.bytes.length) smallest = result;
    if (result.withinBudget) return result;
  }

  return smallest as EncodedGif;
}

/**
 * Repeat/slice frames to a fixed frame count so a short cooking session still
 * produces a steady 3-second loop (30 frames @ 10 fps).
 */
export function normalizeGifFrames(frames: RgbaFrame[], targetCount: number): RgbaFrame[] {
  if (frames.length === 0) return frames;
  const count = Math.max(1, Math.floor(targetCount));
  const out: RgbaFrame[] = [];
  for (let i = 0; i < count; i += 1) {
    out.push(frames[i % frames.length]);
  }
  return out;
}

/** Copy an ImageData-shaped object into a byteOffset-0 RGBA frame. */
export function rgbaFrameFromImageData(image: {
  data: Uint8ClampedArray | Uint8Array;
  width: number;
  height: number;
}): RgbaFrame {
  const copy = new Uint8ClampedArray(image.data.length);
  copy.set(image.data);
  return {
    data: new Uint8Array(copy.buffer, 0, copy.byteLength),
    width: image.width,
    height: image.height,
  };
}
