# Changelog

## v0.1.0 — 2026-01-02

First public release of Playship: one HTML5 game, five targets, zero runtime dependencies.

### Kits

- `host-kit` — host bridge for web mini-host and platform containers.
- `shell-kit` — shared game shell, overlays, and responsive chrome.
- `viewport-kit` — adaptive viewport and safe-area handling.
- `gesture-kit` — input-adaptive gesture hints.
- `coach-kit` — zero-dependency micro-coaching engine, overlay, and sync tool.
- `share-kit` — zero-backend sharing: pre-baked transport, GIF ring buffer, Code 128-B barcode, 1-bit dithering, and tactile SFX.
- `critic` — audiovisual QA and rehearsal tooling.

### Platforms

- **Web** — Vite target plugin and host bridge.
- **Bilibili Toy** — build, verify, pack, preview, and publish kit.
- **TapTap Play** — pinned official CLI, runtime bridge, verify sync, quality rehearsal, and publish gate with persistent game-link hydration across clean rebuilds.
- **Douyin Xiaozhan** — Feed/Detail build pipeline, runtime bridge, and verification gates.
- **WeChat Mini-Game** — build, verify, upload, and quality gates.

### CLI & standards

- `playship` CLI entry point and cross-target status.
- Shared studio standards and verification scripts (`npm run verify`, including zero-leak hygiene scan).
- Zero runtime dependencies; pure TypeScript kits run directly on Node 22.6+.

[0.1.0]: https://github.com/lizliz404/playship/releases/tag/v0.1.0
