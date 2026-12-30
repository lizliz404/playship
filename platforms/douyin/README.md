# Douyin Xiaozhan Kit (`platforms/douyin`)

Symmetric **Douyin Xiaozhan (抖音小站)** runtime adapter, sync tool, and mechanical verification gates — completing 4-platform symmetry alongside `wechat`, `taptap`, and `bilibili-toy`.

Zero dependencies. Pure TypeScript runtime + Node.js ESM CLI.

## Commands

```bash
node platforms/douyin/dy.mjs doctor
node platforms/douyin/dy.mjs verify <game-dir|douyin-dir> [--json]
node platforms/douyin/dy.mjs sync <game-dir> [--check]
node platforms/douyin/dy.mjs pack <game-dir|douyin-dir> --out-dir <dir>
node platforms/douyin/dy.mjs check <game-dir|douyin-dir> [--json]
node platforms/douyin/dy.mjs preview <game-dir|douyin-dir> [--no-open] [--json]
node platforms/douyin/dy.mjs publish <game-dir|douyin-dir> --dry-run
node platforms/douyin/dy.mjs publish <game-dir|douyin-dir> --confirm
```

## Mechanical Gates (`dy.mjs verify`)

- `openplay.json` present and `detailEntry` exists on disk.
- Mandatory **Feed / Detail split**: `scenes/feed.js` and `detailEntry` exist separately.
- **Landscape Feed guard**: blocks `customDetailEntryButton: true`, `dy.setBtnVisibility()`, and `dy.enterDetail()` when Feed orientation is landscape.
- **No non-contract pointer fields**: blocks `event.canvasX/Y` (use `pointerToCanvasUV()` with `clientX/Y` + `getBoundingClientRect()`).
- **No free-text input**: blocks `<input>` and `<textarea>` in HTML.
- **Analytics & extension hygiene**: blocks tracking scripts and `.map`/`.php`/`.sh`/`.exe` files.
- **Package budget**: total unpacked size `<= 50 MiB`.
- **Runtime sync drift check**: SHA-256 manifest verification via `douyin-kit/douyin-kit.manifest.json`.
- Warnings for `.webp` assets, external `fetch("https://...")`, and missing `deferFeedReady()` / `reportFirstSceneReady()`.

## Runtime Primitives (`runtime/`)

- `createDouyinBridge()` — unified `dy` wrapper for safe area, lifecycle (`init`/`show`/`hide`/`scene`), idempotent `deferFeedReady()`, `enterDetail()`, cloud archive (≤500 KB) with local cache fallback, and `vibrateShort()`.
- `pointerToCanvasUV()` — contract-safe normalized pointer coordinates.
- `computeSymmetricSafeWidth()` — symmetric centered safe width formula `2 * min(cx - sL, sR - cx)` for Feed/Detail UI.
- `isPointInteractive()` — raw safeArea hit-test excluding `avoidAreas`.
