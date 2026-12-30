import type { Canvas2DLike, RgbaFrame } from './types';

/**
 * Fixed-size circular buffer of downscaled live canvas frames.
 *
 * Sizzle feeds this immediately after `renderer.syncAndRender()` inside the same
 * requestAnimationFrame callback, while the WebGL drawing buffer is still valid.
 * No `preserveDrawingBuffer: true` is required: drawImage() into a 2D canvas
 * copies the pixels synchronously before the browser composites/clears them.
 *
 * Pure enough to unit-test in Node: inject a `createCanvas` factory.
 */

export interface RingCanvasBufferOptions {
  width?: number;
  height?: number;
  maxFrames?: number;
  fps?: number;
  createCanvas?: () => Canvas2DLike;
}

function defaultCreateCanvas(width: number, height: number): Canvas2DLike {
  if (typeof document === 'undefined') {
    throw new Error('RingCanvasBuffer needs a createCanvas factory outside the browser');
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas as unknown as Canvas2DLike;
}

export class RingCanvasBuffer {
  readonly width: number;
  readonly height: number;
  readonly maxFrames: number;
  readonly fps: number;
  readonly intervalSec: number;

  private readonly createCanvas: () => Canvas2DLike;
  private readonly slots: Canvas2DLike[] = [];
  private start = 0;
  private count = 0;
  private elapsed = 0;

  constructor(options: RingCanvasBufferOptions = {}) {
    this.width = Math.max(1, Math.floor(options.width ?? 320));
    this.height = Math.max(1, Math.floor(options.height ?? 320));
    this.maxFrames = Math.max(1, Math.floor(options.maxFrames ?? 30));
    this.fps = Math.max(1, Math.min(60, options.fps ?? 10));
    this.intervalSec = 1 / this.fps;
    const factory = options.createCanvas;
    this.createCanvas = factory
      ? () => {
          const canvas = factory();
          canvas.width = this.width;
          canvas.height = this.height;
          return canvas;
        }
      : () => defaultCreateCanvas(this.width, this.height);
  }

  get size(): number {
    return this.count;
  }

  /** Returns true when this call actually stored a frame. */
  push(source: unknown, dtSec: number): boolean {
    const dt = Number.isFinite(dtSec) ? Math.max(0, dtSec) : 0;

    if (this.count === 0) {
      this.elapsed = 0;
      return this.capture(source);
    }

    this.elapsed += dt;
    if (this.elapsed + 1e-9 < this.intervalSec) return false;

    // Capture at most one frame per rAF even after a long tab stall, otherwise a
    // 500ms hitch would fill the ring with duplicate frames.
    this.elapsed %= this.intervalSec;
    return this.capture(source);
  }

  /** Force a capture regardless of the throttle (first frame, tests, QA). */
  capture(source: unknown): boolean {
    const slot = this.nextSlot();
    const ctx = slot.getContext('2d');
    if (!ctx) return false;
    ctx.drawImage(source, 0, 0, this.width, this.height);
    return true;
  }

  /** Oldest → newest. */
  getFrames(): Canvas2DLike[] {
    const frames: Canvas2DLike[] = [];
    for (let i = 0; i < this.count; i += 1) {
      frames.push(this.slots[(this.start + i) % this.maxFrames]);
    }
    return frames;
  }

  /** Oldest → newest RGBA snapshots (byteOffset 0, safe for gifenc). */
  getFrameImageData(): RgbaFrame[] {
    const frames: RgbaFrame[] = [];
    for (const slot of this.getFrames()) {
      const ctx = slot.getContext('2d');
      if (!ctx) continue;
      const image = ctx.getImageData(0, 0, this.width, this.height);
      const copy = new Uint8Array(image.data.length);
      copy.set(image.data);
      frames.push({ data: copy, width: this.width, height: this.height });
    }
    return frames;
  }

  clear(): void {
    this.start = 0;
    this.count = 0;
    this.elapsed = 0;
  }

  private nextSlot(): Canvas2DLike {
    if (this.count < this.maxFrames) {
      const index = (this.start + this.count) % this.maxFrames;
      this.ensureSlot(index);
      this.count += 1;
      return this.slots[index];
    }
    const index = this.start;
    this.start = (this.start + 1) % this.maxFrames;
    this.ensureSlot(index);
    return this.slots[index];
  }

  private ensureSlot(index: number): void {
    if (!this.slots[index]) {
      this.slots[index] = this.createCanvas();
    }
  }
}
