# Studio Viewport Kit

Pure solver for the studio's permanent adaptive viewport standard. It turns measured device/viewport facts into a clipping-safe frame for 2D canvas games, 3D shells, web games, embedded windows, and WeChat Mini-Games.

- Zero dependencies, zero DOM/BOM access, ES2019-safe TypeScript.
- `adaptiveViewport.ts` is intentionally under 300 lines.
- Tests run directly in Node; no build step.

## Commands

```bash
node --experimental-strip-types --test packages/viewport-kit/adaptiveViewport.test.ts
```

## API

```ts
import {
  classifyViewport,
  computeAdaptiveFrame,
  hitTargetFloorPx,
} from './adaptiveViewport';
```

### `classifyViewport(metrics)`

Returns one of:

```ts
'phone-compact' | 'phone-tall' | 'tablet-portrait' | 'small-window' |
'laptop' | 'desktop-wide' | 'mobile-landscape'
```

Classification uses the canonical dimension ranges plus aspect/pointer affinity. It is a scenario label, not a breakpoint system.

### `computeAdaptiveFrame(viewport, subjectBounds, options?)`

Input shape:

```ts
const frame = computeAdaptiveFrame({
  width: 390,
  height: 844,
  safeTop: 44,
  safeBottom: 34,
  capsuleBottom: 80,   // measured WeChat capsule only; omit on normal web
  pointer: 'coarse',
}, {
  x: 0,
  y: 0,
  width: 100,
  height: 50,
}, {
  paddingX: 0,
  paddingY: 0,
  alignX: 'center',
  alignY: 'center',
  maxScale: 4,
});
```

Output:

| Field | Meaning |
|---|---|
| `deviceClass` | Canonical viewport scenario. |
| `scale` | Uniform CSS px per subject unit. |
| `offsetX` / `offsetY` | Translation for `screenX = worldX * scale + offsetX`, `screenY = worldY * scale + offsetY`. |
| `safeRect` | Safe frame after device insets and capsule-plus-clearance reservation. |
| `occupancyW` / `occupancyH` | Subject fill ratio inside the usable safe frame after explicit padding. |
| `clipped` | `true` when the subject cannot fit or input geometry is degenerate. Must be `false` for gameplay-critical content. |

`subjectBounds` should contain only gameplay-critical geometry (board, arena, console body, paper stage), not infinite backgrounds or decorative particles. Use `paddingX/Y` to reserve HUD strips and `maxScale` for game-specific visual scale caps on large displays.

### `hitTargetFloorPx(pointer)`

Returns `48` for coarse/unknown input and `36` for fine pointers. Apply this to hit boxes, not merely visual glyph size.

## Browser wiring pattern

The solver is pure by design; the game owns sensing. A browser adapter should:

1. Measure the real canvas/stage box with `ResizeObserver`.
2. Listen to `window.visualViewport` resize/scroll where available, plus `orientationchange`.
3. Read `window.innerWidth/Height` as fallback.
4. Read `env(safe-area-inset-*)` through a hidden probe element's computed style.
5. Seed pointer class from `matchMedia('(pointer: coarse)')` and update it from real pointer/touch events.
6. On every signal, synchronize backing-store pixels and recompute the frame before the next render/hit-test generation.

Sketch:

```ts
function syncViewport() {
  const rect = stage.getBoundingClientRect();
  const vv = window.visualViewport;
  const metrics = {
    width: rect.width || (vv ? vv.width : window.innerWidth),
    height: rect.height || (vv ? vv.height : window.innerHeight),
    dpr: Math.min(window.devicePixelRatio || 1, 2),
    safeTop: probePadding('top'),
    safeRight: probePadding('right'),
    safeBottom: probePadding('bottom'),
    safeLeft: probePadding('left'),
    pointer: coarsePointerObserved ? 'coarse' : 'fine',
  };
  frame = computeAdaptiveFrame(metrics, subjectBounds, frameOptions);
}
```

Do not pass fake capsule values on web. `capsuleBottom` / `capsule` are for measured WeChat geometry.

## WeChat wiring pattern

Use `platforms/wechat/runtime/safeArea.ts`:

```ts
const snap = readSafeArea(wxApi);
const frame = computeAdaptiveFrame({
  width: snap.width,
  height: snap.height,
  dpr: snap.dpr,
  safeTop: snap.safeTop,
  safeRight: snap.safeRight,
  safeBottom: snap.safeBottom,
  safeLeft: snap.safeLeft,
  capsule: snap.capsule,
  capsuleBottom: snap.capsuleBottom,
  capsuleLeft: snap.capsuleLeft,
  pointer: snap.isDesktop ? 'fine' : 'coarse',
}, subjectBounds);
```

Register `wx.onWindowResize` and rerun the same measurement + frame computation path. Never scatter `getSystemInfoSync` through game code.

## 2D canvas use

Render and hit-test in CSS px after applying the DPR transform:

```ts
const screenX = worldX * frame.scale + frame.offsetX;
const screenY = worldY * frame.scale + frame.offsetY;
```

Use the same transform for drawing and hit registration. If either uses raw device pixels while the other uses CSS px, hit drift is guaranteed.

## Three.js use

Use `scale` as the required magnification at the subject plane.

- Orthographic cameras: derive half extents as `cssW / (2 * scale)` and `cssH / (2 * scale)`, then shift the camera/rig so the projected subject center lands at the screen position implied by `offsetX/offsetY`.
- Perspective cameras: derive FOV or camera distance from the required pixels-per-unit at the subject distance, then verify projected bounds in QA.
- Keep interpolation outside the solver. The solver returns the current target frame; the camera/rig may ease toward it as long as the target itself is clipping-safe.

## QA contract

Game verification scripts must cover at least `375×667`, `390×844`, `768×560`, and `1440×900`, assert zero clipping, healthy dominant fill, correct hit floors, and capsule/safe-area clearance. See [`../../standards/ADAPTIVE-VIEWPORT-STANDARD.md`](../../standards/ADAPTIVE-VIEWPORT-STANDARD.md) for the mandatory matrix and adoption rules.
