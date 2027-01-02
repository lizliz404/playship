export {
  CODE128B_MODULO,
  CODE128B_PATTERNS,
  CODE128B_START,
  CODE128B_STOP,
  drawCode128B,
  encodeCode128B,
  type Barcode2DContext,
  type BarcodeLayout,
  type Code128BEncoding,
} from './core/barcode128.ts';

export {
  RingCanvasBuffer,
  type RingCanvasBufferOptions,
} from './core/ringCanvasBuffer.ts';

export {
  TactileSfx,
  type TactileSfxOptions,
} from './core/tactileSfx.ts';

export {
  TEAR_CUT,
  TEAR_PITCH,
  TEAR_SPAN,
  TEAR_STEP,
  createTearProfile,
  tornTopClip,
  type TearProfile,
} from './core/tearPattern.ts';

export {
  detectShareEnv,
  isAbortError,
  isShareMimeSupported,
  sharePayload,
  type ShareEnv,
  type ShareNavigator,
  type ShareTransportDeps,
  type WeChatCanvasLike,
  type WeChatMiniGameLike,
} from './core/transport.ts';

export type {
  Canvas2DContextLike,
  Canvas2DLike,
  EncodedGif,
  RgbaFrame,
  ShareMime,
  ShareOutcome,
  ShareOutcomeKind,
  SharePayload,
} from './core/types.ts';
