# Studio Bilibili Toy Kit

Single source of truth for the studio's **Bilibili Toy** (`www.bilibili.com/toy`) SDK bridge, pinned `toy_doctor.py` validator, ZIP packer, and two-stage preview-then-confirm release gates. Symmetry with `_system/wechat-kit/`.

## Commands

```bash
node platforms/bilibili-toy/toy-kit.mjs doctor
node platforms/bilibili-toy/toy-kit.mjs verify <game-dir|dist-dir>
node platforms/bilibili-toy/toy-kit.mjs sync <game-dir>
node platforms/bilibili-toy/toy-kit.mjs sync <game-dir> --check
node platforms/bilibili-toy/toy-kit.mjs pack <game-dir|dist-dir> --out-dir <dir>
node platforms/bilibili-toy/toy-kit.mjs preview <game-dir> --dry-run
node platforms/bilibili-toy/toy-kit.mjs preview <game-dir>
node platforms/bilibili-toy/toy-kit.mjs submit <game-dir> --confirm-preview
```

## Official CLI install (creator consent required)

The official `toy` Go binary is **not** downloaded automatically without creator consent:

```bash
curl -fsSL https://boss.hdslb.com/toy-cli/toy/install.sh | bash
toy login
```

Optional official Agent Skill:

```bash
npx skills add bilibili/toy -a codex -g
```

## Safety contract

- `vendor/toy_doctor.py` (MIT, upstream `bilibili/toy`) is checksum-verified via `vendor/toy_doctor.sha256`.
- `verify` enforces: `index.html < 1 MiB` uncompressed (`307000`), total `< 50 MiB`, relative paths (`base: './'`), valid slug `[A-Za-z0-9_-]{1,64}`, distinct `poster` (4:3 PNG/JPG) & `icon` (square PNG/JPG), no iframes/analytics/third-party logins/external payment links, runtime hash drift, and `toy_doctor.py --json`.
- `preview` never passes `--yes` and writes `.toy-preview-pending.json` with a SHA-256 tree fingerprint covering `dist/`, `poster`, and `icon`.
- `submit` refuses to run unless `--confirm-preview` is passed AND the SHA-256 tree fingerprint still matches the reviewed preview.
- `runtime/toyBridge.ts` batches cloud storage writes, applies exponential backoff on `307044`, caches monotonic best scores for idempotent leaderboard submission, and falls back gracefully outside the Bilibili App container.
