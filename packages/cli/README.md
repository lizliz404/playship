# `@playship/cli` (`packages/cli`)

Zero-dependency multi-target CLI and Vite plugin for shipping HTML5 / Three.js / Canvas games.

## Commands

```bash
playship status [--dir <workspace>] [--json]
playship verify <game|--all> [--target web|taptap|toy|wechat|douyin] [--dry-run]
playship build  <game|--all> [--target web|taptap|toy|wechat|douyin] [--dry-run]
playship pack   <game|--all> --target <taptap|toy|wechat|douyin> [--dry-run]
playship critic <game> [--preset mobile|desktop] [--out <file.mp4>]
playship sync-hub <game|--all>
```

Defaults `--dir` to `process.cwd()` with zero hardcoded workspace paths.

## Files

- `playship.mjs` — workspace discovery, status matrix, target command planner, and runner.
- `viteTargetPlugin.mjs` — pure HTML transformer (`transformTargetHtml`), junk stripper (`stripJunkFiles`), and zero-dep Vite plugin (`viteTargetPlugin`).
- `game.manifest.schema.json` — JSON Schema Draft 2020-12 for per-game `game.manifest.json`.
- `playship.test.mjs` — unit test suite (`node --test`).
