# Adaptive Viewport & Device-Sensing Standard

Status: portable Playship standard. Companion to [`INPUT-AND-UX-STANDARD.md`](./INPUT-AND-UX-STANDARD.md); executable package: [`packages/viewport-kit/`](../packages/viewport-kit/).

This standard applies to every game built with **playship**: 2D canvas, 3D Three.js shells, web, embedded windows, and mini-game sandboxes. It owns how games sense the real viewport and keep the stage, HUD, and hit targets correctly framed on every device.

## 1. Core law: Sense Everything, Hardcode Nothing

Every layout and framing decision must derive from measurements at the moment of use:

```mermaid
flowchart LR
    A[live viewport sensors] --> B[ViewportMetrics]
    B --> C[classifyViewport]
    B --> D[computeAdaptiveFrame]
    D --> E[camera / canvas transform]
    D --> F[HUD + hit boxes]
    A -->|resize, rotate, browser chrome, split window| B
```

- Never use launch-time size as permanent truth, never use a single `760px`-style breakpoint as device truth, and never invent fake capsule or safe-area values on web.
- Viewport class is a diagnostic label, not a layout breakpoint. Frame scale and margins must be continuous functions of width, height, aspect, safe area, capsule geometry, and pointer class.
- A resize is not handled until backing store pixels, logical viewport state, camera/canvas transform, HUD positions, and hit registry all use the same new measurement in the same frame.
- Smooth visual transitions are allowed, but the target frame must already satisfy clipping and safe-area invariants; interpolation must never animate controls into the capsule or offscreen.

## 2. Mandatory sensing contract

### Web / browser / embedded iframe

Measure all applicable inputs:

1. `ResizeObserver` on the actual canvas/stage container. This catches split-screen, iframe, embedded player, browser zoom, and window resizing that a window-only listener can miss.
2. `window.innerWidth` / `window.innerHeight` as layout fallback.
3. `window.visualViewport` resize/scroll signals for mobile browser chrome and pinch-aware scenarios; use it as a sensor even when the canvas box remains the final layout truth.
4. `env(safe-area-inset-top/right/bottom/left)` through a hidden probe element and `getComputedStyle`; browsers do not expose these values directly to JS.
5. `window.devicePixelRatio`, clamped by the game's rendering budget.
6. Pointer coarseness: seed from `matchMedia('(pointer: coarse)')`, then update from real `pointerdown` / touch input. Coarseness is a strong hint, not proof of device class.

### WeChat Mini-Game

Use the central `platforms/wechat/runtime/safeArea.ts` contract:

1. `wx.getWindowInfo()` for window size, DPR, safe area, status bar.
2. `wx.getDeviceInfo()` and `wx.getAppBaseInfo()` for platform/language/SDK context.
3. `wx.getMenuButtonBoundingClientRect()` for the real capsule rect every time layout is computed.
4. `wx.onWindowResize()` for live resize/orientation changes.
5. `wx.getSystemInfoSync()` only inside the centralized compatibility fallback, never scattered through game code.

## 3. Seven canonical viewport classes

These ranges name the canonical scenarios. Classification may use nearest-range scoring so real devices slightly outside the ranges still land in the correct scenario. Ultrawide is handled as `desktop-wide` with stronger aspect-driven visual-scale caps, not as an eighth class.

| Class | Canonical CSS px range | Typical scenario | Fluid framing rule |
|---|---:|---|---|
| `phone-compact` | `360–390 × 640–700` | iPhone SE, compact Android, WeChat inner webview | Width-limited stage usually occupies ~90–94% width; tall subjects keep ~70–80% height. Compress vertical chrome before shrinking play. |
| `phone-tall` | `375–430 × 780–932` | modern portrait phones | Calm paper/stage framing: ~88–94% width when width-limited, ~68–78% height when height-limited. Never waste the tall screen as dead margin. |
| `tablet-portrait` | `744–834 × 1024–1194` | portrait tablets | ~84–90% dominant width, ~68–80% dominant height. Do not linearly upscale a phone layout into giant controls. |
| `small-window` | `480–820 × 450–680` | split-screen, iframe, small browser window | Tighter padding and high height use: ~86–92% width, ~84–92% height for near-matching aspect. Controls must remain visible, never clipped. |
| `laptop` | `1280–1440 × 700–900` | normal laptop browser | Balanced stage: roughly ~72–84% width or ~74–84% height for the limiting dimension; leave calm outer breathing room. |
| `desktop-wide` | `1600–2560 × 900–1440` | large monitors and ultrawide | Keep ~78–86% height for height-limited subjects; cap width/visual scale so the game does not become a wall-sized object. Ultrawide commonly lands near ~56–72% width. |
| `mobile-landscape` | `667–932 × 360–430` | rotated phones | Short height is scarce: use ~86–94% height, minimize vertical chrome, and keep controls inside thumbs and safe areas. |

The percentages are composition targets for the **limiting/dominant fitted dimension**, not simultaneous mathematical constraints. A uniform scale cannot make a square subject fill both 94% of a phone's width and 74% of its height without clipping or distortion. Zero clipping always wins; `occupancyW` / `occupancyH` exist so QA can inspect both dimensions honestly.

## 4. Breathing-room and target invariants

1. **No wall-to-wall smash.** Interactive/stage content must not touch viewport edges. Default dominant occupancy cap is 94%; noninteractive background wash may be full-bleed only when it carries no required reading or hit target.
2. **No postage stamp.** For the game's gameplay-critical subject bounds, `max(occupancyW, occupancyH)` must be at least 70%; the kit's matrix test uses stricter healthy-fill assertions with a neutral probe subject.
3. **Continuous margin curve.** Margins grow smoothly with available height/width and shrink in short/small windows. No visible popping at a single breakpoint. Pure viewport growth must not reduce frame scale for the same subject.
4. **Hit-target floor.** Interactive hit boxes are `>= 48 CSS px` on touch/coarse devices and `>= 36 CSS px` on fine pointers. A smaller glyph is acceptable only inside a transparent hit proxy that meets the floor. Unknown input defaults to 48 px until a fine pointer is observed.
5. **Safe area is mandatory.** No gameplay-critical text, control, or hit box may intersect unsafe top/bottom/side strips.
6. **WeChat capsule clearance is mandatory.** Measured capsule bounds plus at least 8 px are forbidden for game controls. Centered global framing uses the capsule-safe top; local chrome may sit beside the capsule only when rectangle intersection tests prove no overlap plus clearance.
7. **Resize atomicity.** Canvas pixel size, camera projection, logical sim dimensions, HUD coordinates, and hit-test coordinates must never mix old and new viewport generations.

## 5. Required reusable package: `packages/viewport-kit/`

Use `packages/viewport-kit/adaptiveViewport.ts` (`playship/viewport-kit`) as the pure solver. It is dependency-free, DOM-free, ES2019-safe, and directly testable in Node.

```ts
import {
  classifyViewport,
  computeAdaptiveFrame,
  hitTargetFloorPx,
} from 'playship/viewport-kit';

const frame = computeAdaptiveFrame(metrics, {
  x: worldMinX,
  y: worldMinY,
  width: worldWidth,
  height: worldHeight,
}, {
  paddingX: reservedHudX,
  paddingY: reservedHudY,
  maxScale: gameSpecificVisualScaleCap,
});
```

Output contract:

- `deviceClass`: one of the seven canonical classes.
- `scale`: uniform CSS px per subject unit.
- `offsetX` / `offsetY`: affine translation where `screenX = worldX * scale + offsetX` and `screenY = worldY * scale + offsetY`.
- `safeRect`: conservative safe framing rectangle after safe-area and capsule clearance.
- `occupancyW` / `occupancyH`: rendered subject share of the usable safe frame after explicit padding.
- `clipped`: hard boolean; false is required for gameplay-critical bounds.

`subjectBounds` must mean the gameplay-critical subject: puzzle board, handheld console body, arena, or paper stage. Do not include infinite background, decorative particles, or huge empty collar in the bounds; that is how postage stamps happen. Use `paddingX/Y` for HUD-reserved space and `maxScale` for game-specific unit scale caps on large monitors.

For 2D canvas, apply DPR transform first and use the affine mapping directly in CSS px. For Three.js orthographic or perspective shells, use `scale` as the magnification constraint and project the resulting subject center/offset into the camera's view-offset or rig target.

## 6. Mandatory multi-viewport QA matrix

Every UI/layout verification script must cover at least these four viewports:

| Viewport | Expected class |
|---:|---|
| `375 × 667` | `phone-compact` |
| `390 × 844` | `phone-tall` |
| `768 × 560` | `small-window` |
| `1440 × 900` | `laptop` |

For each viewport assert:

1. zero clipping (`clipped === false`) for the gameplay-critical subject;
2. healthy fill: `max(occupancyW, occupancyH) >= 0.70` and neither occupancy exceeds 0.94 without a documented full-bleed exception;
3. all interactive hit boxes meet the pointer-appropriate 48/36 px floor;
4. no control intersects safe-area or capsule-plus-8 px forbidden rectangles;
5. canvas backing store, camera projection, rendered coordinates, and hit-test coordinates use the same viewport generation.

Additional required fixtures when relevant:

- WeChat portrait fixture: `390 × 844`, safe top 44, safe bottom 34, capsule bottom 80 / left 293.
- Landscape-capable games: `844 × 390` (`mobile-landscape`).
- Large-screen games: `1920 × 1080` and at least one ultrawide such as `2560 × 1080`.
- Live resize sweep: grow width through phone/small/laptop/desktop ranges; scale must be nondecreasing for pure growth and clipping must remain false.
- Orientation sequence: portrait phone → landscape phone → small window → laptop, with zero clipping after each transition.

Screenshots are evidence, not proof. Geometry assertions must be mechanical.

## 7. Proven patterns vs. banned anti-patterns

Positive patterns to preserve:

- Propagate a fresh viewport snapshot into the game shell on every resize and keep canvas backing pixels synchronized with DPR.
- Use measured `capsuleBottom` for centered mobile content, clamp WeChat right-side controls against `capsuleLeft`, and anchor bottom chrome with `safeBottom`.
- Treat touch as a runtime input mode rather than a permanent device assumption.
- Measure real `env(safe-area-inset-*)`, use continuous padding rather than a single breakpoint, grow vertical breathing room smoothly on taller screens, fit by the minimum of width/height scale, clamp center positions to prevent edge clipping, and smoothly interpolate frame transitions.

Anti-patterns now banned:

- Hardcoded web `safeTop: 8`, `safeBottom: 8`, `capsuleBottom: 42`, or fake web capsule geometry.
- Binary `width >= 760 && width > height` layout truth as a substitute for continuous viewport sensing.
- Fixed 30–34 px controls with no enlarged hit proxy on coarse input.
- Layout logic that updates canvas pixels but forgets camera, simulation dimensions, HUD, or hit registry.

## 8. Adoption rule

New games must wire `viewport-kit` before their first playable UI milestone. Existing games must migrate the next time their layout, camera, shell, or input code is touched. A deviation is allowed only with a measured note in the game's root `DESIGN.md`, an expiration condition, and a QA fixture proving the exception does not violate clipping, hit-target, safe-area, or capsule rules.
