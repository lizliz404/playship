/** Minimal shared types for the zero-dependency studio Share Kit core. */

export type ShareMime = 'image/png' | 'image/gif';

export interface SharePayload {
  /** Game-specific artifact identifier (e.g. 'receipt' | 'gif' | 'polaroid'). */
  format: string;
  blob: Blob;
  file: File;
  filename: string;
  mime: ShareMime;
  /** Share-sheet title (mobile Web Share only). */
  title: string;
  /** Caption that already embeds the play URL for targets that keep text. */
  text: string;
  /** Canonical play URL. Never sent alongside `files` on iOS. */
  url: string;
  /**
   * Pre-baked data URL used by WeChat H5 / preview fallbacks.
   * JPEG for PNG artifacts, GIF for GIF artifacts.
   */
  dataUrl?: string;
}

export type ShareOutcomeKind =
  | 'shared'
  | 'cancelled'
  | 'copied-image'
  | 'downloaded'
  | 'wechat-preview'
  | 'preview-fallback'
  | 'mini-game-shared';

export interface ShareOutcome {
  kind: ShareOutcomeKind;
  filename?: string;
  dataUrl?: string;
  mime?: ShareMime;
  reason?: string;
}

/** Minimal 2D canvas abstraction so the ring buffer can be unit-tested in Node. */
export interface Canvas2DContextLike {
  drawImage(source: unknown, dx: number, dy: number, dw: number, dh: number): void;
  getImageData(sx: number, sy: number, sw: number, sh: number): {
    data: Uint8ClampedArray;
    width: number;
    height: number;
  };
}

export interface Canvas2DLike {
  width: number;
  height: number;
  getContext(type: '2d'): Canvas2DContextLike | null;
}

/** Flat RGBA frame passed to the pure GIF encoder. */
export interface RgbaFrame {
  data: Uint8Array | Uint8ClampedArray;
  width: number;
  height: number;
}

export interface EncodedGif {
  bytes: Uint8Array;
  width: number;
  height: number;
  frameCount: number;
  delayMs: number;
  colors: number;
  frameStep: number;
  withinBudget: boolean;
}
