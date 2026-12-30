# Studio TapTap Play Kit

Single source of truth for the studio's **TapTap Play** (`play.taptap.com`) runtime bridge, pinned official CLI, and mechanical verification gates. Symmetry with `_system/wechat-kit/`.

## Commands

```bash
node platforms/taptap/tap.mjs verify <game-dir|dist-dir>
node platforms/taptap/tap.mjs sync <game-dir>
node platforms/taptap/tap.mjs sync <game-dir> --check
node platforms/taptap/tap.mjs dev <game-dir|dist-dir>
node platforms/taptap/tap.mjs quality <game-dir|dist-dir> --json
node platforms/taptap/tap.mjs pack <game-dir|dist-dir> --out-dir <dir>
node platforms/taptap/tap.mjs publish <game-dir|dist-dir> --dry-run
node platforms/taptap/tap.mjs login
```

## Local dependencies

- Official CLI pinned in `vendor/taptap-play.mjs` (`1.0.0+fb883953c8`) and checksum-verified via `vendor/taptap-play.sha256`.
- `playwright-core` is installed locally in this kit (`PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1`) and automatically wired via `XD_QUALITY_PLAYWRIGHT` to the system `/usr/bin/chromium` (`XD_QUALITY_BROWSER`).
- No credentials live in this repository. Auth is stored by the official CLI in `~/.config/xd-games/auth.json` (`0600`) after the creator approves `tap.mjs login`.

## Contract

- `runtime/` is zero-dependency, pure TypeScript (`feedBridge.ts`, `types.ts`, `index.ts`). Games vendor it via `tap.mjs sync <game-dir>` and verify hash parity with `tap.mjs sync <game-dir> --check`.
- `verify` runs SHA-256 vendor integrity, runtime sync drift, dist hygiene, analytics/external-URL/sandbox-API checks, cover/locale checks, `data-feed-anchor` check, AND the official `taptap-play.mjs check --json`.
- `publish` refuses to publish unless `--confirm` is explicitly passed after creator approval; `--dry-run` is the safe default.
