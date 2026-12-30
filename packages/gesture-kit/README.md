# Studio Gesture Hint Kit

Shared, wordless, hand-drawn diegetic control hints (modeled on *Muddy Pig Wash*): bold `#2E231D` ink outline, crisp `#FFFDF8` sticker halo, coral/gold accents, zero words.

The hint is **environment-dynamic** instead of a single static tutorial sticker. It re-resolves live from the actual device + input state:

| Environment | Scene |
|---|---|
| Gyro enabled (sensor-capable handheld) | Phone **rocking left/right** / wrist-flick scenes — the device is the controller, no mouse/finger track |
| Touch device, gyro off | Finger dragging a curved track / upward finger flick |
| Desktop pointer, gyro off | Mouse dragging a curved track / mouse flick |
| Gyro disabled / denied / unsupported | Falls back immediately to touch or pointer scene |

Sensed signals (re-evaluated synchronously on every relevant event, no polling):
- viewport width/height (`visualViewport`, `resize`, `orientationchange`, `screen.orientation`)
- device form factor (`phone` / `tablet` / `desktop` from viewport + pointer class + mobile/WeChat hint)
- pointer class (`(pointer: coarse)` + live `pointerdown` pointerType / `touchstart` refinement)
- gyro hardware/API support (`DeviceOrientationEvent` / `DeviceMotionEvent` / WeChat `wx.startAccelerometer`)
- gyro permission (`Permissions API` accelerometer/gyroscope probes + iOS 13+ `requestPermission` detection + host-authoritative `setGyroPermission(...)`)

## Files

- `gestureHintKit.ts` — pure device/modality resolver + live environment monitor + DOM controller + SVG scene catalog.
- `gesture-hint.css` — hint layout, device/gyro sizing variants, SVG animations, reduced-motion support.
- `gestureHintKit.test.ts` — Node-runnable unit tests for the pure resolver and scene catalog.
- `sync.mjs` — vendor into a game repo with SHA-256 drift checking.

## Commands

```bash
node --experimental-strip-types --test packages/gesture-kit/gestureHintKit.test.ts

node packages/gesture-kit/sync.mjs <game-dir>
node packages/gesture-kit/sync.mjs <game-dir> --check
```

Consumers import from their vendored copy (`src/vendor/gesture-kit/gestureHintKit.ts`) and import `gesture-hint.css` exactly once. Never edit vendored copies; change the central kit and re-run `sync.mjs`.

## Host integration

```ts
import '../vendor/gesture-kit/gesture-hint.css';
import { GestureHintController } from '../vendor/gesture-kit/gestureHintKit';

const hint = new GestureHintController(mountEl);
hint.setSuppressed(menuOrEndOverlayOpen);

// Any user action that already teaches the gesture:
hint.notifyTiltOrDrag();
hint.notifyFlip();
hint.notifyInteraction();

// Keep the hint authoritative and instant when input mode changes:
hint.setInputMode('TOUCH'); // or 'GYRO' / 'touch' / 'gyro'
hint.setGyroPermission('granted'); // 'granted' | 'prompt' | 'denied' | 'unsupported'
```

### Options

```ts
new GestureHintController(mountEl, {
  forcedStage: 'drag' | 'flip' | null, // optional; defaults to ?hint=drag|flip for QA
  respectUrlHint: true,
  bootDelayMs: 1400,
  flipFollowupDelayMs: 4500,
  idleThresholdMs: 12000,
  idleNudgeIntervalMs: 24000,
  loopShowDurationMs: 5600,
});
```

### DOM contract (for QA / styling)

The mounted element `.gesture-hint` exposes:

- `data-stage="drag|flip"`
- `data-modality="gyro|touch|pointer"`
- `data-scene="drag-gyro|drag-touch|drag-pointer|flip-gyro|flip-touch|flip-pointer"`
- `data-device="phone|tablet|desktop"`
- `data-pointer="coarse|fine"`
- `data-gyro-supported="0|1"`, `data-gyro-enabled="0|1"`, `data-gyro-permission="granted|prompt|denied|unsupported"`

Positioning reads the host HUD's `--hud-bottom-h` safe inset when available and uses `var(--layer-hint, 9)` for stacking above the 3D stage / FX layer and below HUD / end overlays.

## Layer rule

Hints are guidance, never chrome: keep `--layer-hint` below the HUD, menu drawer, and end-state menu/scorecard/share overlays. End-state overlays must stay on top of all world-space effects (oil film, grease, cracks, shake).
