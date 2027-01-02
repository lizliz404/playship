# Share Kit (`packages/share-kit`)

Zero-backend, low-intrusion share primitives for web and mini-games.
It covers the hard parts of browser sharing: pre-baked zero-async clicks, platform field
quirks, WeChat H5 long-press previews, a 3-second micro-GIF ring buffer, a clean-room
Code 128-B barcode, Atkinson 1-bit dithering, and zero-asset tactile foley.

- `core/` has **zero runtime dependencies**, zero DOM access at import time, and is safe to
  unit-test in Node.
- `adapters/` are opt-in: `dither.ts` is standalone; `gifExporter.ts` is the only module that
  imports the MIT `gifenc` package. Import adapters only where needed so games that just
  need text/PNG sharing pay 0 bytes for GIF support.
- No React, no build step, no server, no tracking.

## Dependency map

```mermaid
flowchart LR
  P[Pre-baked payload<br/>blob + File + dataUrl] --> T[core/transport.ts]
  T -->|iOS| IOS["share({ files }) only"]
  T -->|Android| AND["share({ files, title, text, url })"]
  T -->|Desktop PNG| CLIP["ClipboardItem → download fallback"]
  T -->|Desktop GIF| DL["download gameplay-clip.gif"]
  T -->|WeChat H5| WX["data: URL long-press preview"]
  T -->|WeChat MiniGame| MG["wx.showShareImageMenu"]
  R[core/ringCanvasBuffer.ts<br/>320×320 @ 10fps] --> G[adapters/gifExporter.ts]
  G -->|gifenc MIT| P
  D[adapters/dither.ts] --> P
  B[core/barcode128.ts] --> P
  S[core/tactileSfx.ts] --> UX[Tear / print / stamp feedback]
```

## Commands

```bash
# Run the isolated kit tests from the repo root (Node 22.6+, no install or build step)
node --experimental-strip-types --test packages/share-kit/shareKit.test.ts
```

The kit runs directly from TypeScript via Node's built-in type stripping; no compiler,
bundler, or npm dependency is required. Projects that use `adapters/gifExporter.ts` must
install `gifenc@^1.0.3` (MIT, ~3.8 KB gz).

## API

```ts
import { sharePayload, detectShareEnv } from './core/transport';
import { RingCanvasBuffer } from './core/ringCanvasBuffer';
import { encodeCode128B, drawCode128B } from './core/barcode128';
import { TactileSfx } from './core/tactileSfx';
import { atkinsonInk } from './adapters/dither';
import { encodeGifUnderBudget, normalizeGifFrames } from './adapters/gifExporter';
```

### `sharePayload(payload, deps)` — `core/transport.ts`

Routes one pre-baked artifact with zero awaits before the platform API (keeps Safari's
transient user activation alive):

| Platform | Behaviour |
|---|---|
| iOS / WebKit mobile | `navigator.share({ files: [file] })` **only** — never `text`/`url` alongside files (WhatsApp iOS drops the image). |
| Android Chrome/Edge | `navigator.share({ files, title, text, url })`, empty strings omitted. |
| Desktop PNG | `navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])`, then `<a download>` fallback. |
| Desktop GIF | `<a download="gameplay-clip.gif">` (browsers reject `image/gif` in `ClipboardItem`). |
| WeChat H5 (`MicroMessenger`) | Returns `wechat-preview` with a JPEG/GIF **data URL**; never `blob:` or `<a download>`. |
| WeChat MiniGame | `Canvas.toTempFilePath` → `wx.showShareImageMenu`, falling back to `wx.shareAppMessage`. |
| Native cancel | `AbortError` (or `code === 20`) resolves `{ kind: 'cancelled' }` silently. |

`detectShareEnv(overrides?)` derives iOS/Android/WeChat/mobile flags from UA, pointer
coarseness, touch points, and `wx` runtime availability. Overrides make tests deterministic.

### `RingCanvasBuffer` — `core/ringCanvasBuffer.ts`

Fixed-capacity circular buffer of downscaled live frames. Feed it immediately after
`renderer.render()` inside the same `requestAnimationFrame` callback — `drawImage()` copies
the WebGL canvas synchronously, so `preserveDrawingBuffer: true` is **not** required.

```ts
const ring = new RingCanvasBuffer({ width: 320, height: 320, maxFrames: 30, fps: 10 });
// each frame, right after render:
ring.push(canvas, frameDt);
// when sharing:
const frames = ring.getFrameImageData(); // oldest → newest, byteOffset 0
```

### `encodeCode128B` / `drawCode128B` — `core/barcode128.ts`

Clean-room Code 128-B encoder for printable ASCII 32–126 with ISO/IEC 15417 symbol table.
`drawCode128B(ctx, text, x, y, width, height, { quietZoneModules: 10 })` draws integer-aligned
bars over existing paper and returns layout metadata (`moduleWidth`, `checksum`, ...).

### `atkinsonInk(image, options?)` — `adapters/dither.ts`

Pure RGBA Atkinson (6/8 error diffusion) 1-bit converter. Preserves transparency (no ink
bleed into transparent neighbours) and auto-levels luminance by percentile so dark/low-
contrast photos produce crisp halftones. Returns opaque black ink pixels + transparent
paper; draw the result over your paper color.

### `encodeGif` / `encodeGifUnderBudget` — `adapters/gifExporter.ts`

Encodes RGBA frames with one shared global palette (`gifenc`), `repeat: 0` infinite loop.
`encodeGifUnderBudget` tries tighter palettes / frame subsampling (preserving duration) until
the byte cap is met:

- `380 KB` — standard share/download cap (S2 default)
- `280 KB` — WeChat H5 cap; base64 data URL stays under ~400 KB

### `TactileSfx` — `core/tactileSfx.ts`

Zero-asset WebAudio foley: `playStepper(i)`, `playTear(step, speed)`, `playPaperRip()`,
`playStamp()`, `playShutter()`, `playTab()`. Creates its AudioContext lazily; call `unlock()`
from a click or pointer gesture before playing delayed animation ticks. Optional `isMuted`
callback.

### `createTearProfile` / `tornTopClip` — `core/tearPattern.ts`

Seeded perforation-nib profile and top-edge clip-path for tearable receipts, adapted from
`jal-co/boarding-pass` (MIT). Pass the pointer grip point so the tear opens where the
finger pulls; progress 0 is a plain rectangle and progress 1 is fully torn.

## Integration recipe (minimum friction)

1. When the result/scorecard opens, call `prime(context)`: draw canvases synchronously, then
   asynchronously pre-bake `Blob`, `File`, JPEG/GIF data URLs, and the micro-GIF. Guard with a
   monotonic `gen` token so re-prime/dispose discards stale async results.
2. Call `navigator.share()` / `clipboard.write()` **synchronously inside** the click /
   `pointerup` handler using the cached payload — never after an `await`.
3. On mobile, show only one compact share icon beside the primary replay button. Never
   auto-open a share sheet on result, and keep all share entry points absent during play.
4. For the WeChat H5 preview, render a bare `<img src="data:...">` that can be long-pressed to
   save; keep the hint below the image and never cover it with a transparent layer.

## WeChat MiniGame hook

Pass `wx` and `wxCanvas` (or a `getWxCanvas()` factory) in `ShareTransportDeps` /
`ShareController`. `env.isWeChatMiniGame` requires both `hasWxRuntime` and a document-less
mini-game host (`isMiniGameHost`); in a normal WebView the H5 preview path wins.

## License notes

MIT / ISC / Apache-2.0 / CC0 only. See `THIRD-PARTY-LICENSES.txt` in this folder:
`gifenc` (MIT), `canvas-dither` Atkinson reference (MIT), JsBarcode Code 128 table reference
(MIT), and receipt interaction inspirations (MIT, no code copied).
