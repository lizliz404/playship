# `AGENTS.md` — 100X Agent-Native Operating Manual for `playship`

This repository is engineered to be operated by AI coding agents (**Claude Code, Gemini CLI, Antigravity, Codex, Devin**) with zero guesswork and zero accidental publishes.

## Core Commands

```bash
# Always verify after edits to playship itself
npm test
npm run verify:hygiene

# Inspect any game workspace (defaults to process.cwd() if --dir is omitted)
node bin/playship.mjs status --dir <workspace>
node bin/playship.mjs status --dir <workspace> --json

# Build / Verify / Pack a game target (never publishes)
node bin/playship.mjs build  <game> --dir <workspace> --target <web|taptap|toy|wechat|douyin>
node bin/playship.mjs verify <game> --dir <workspace> --target <web|taptap|toy|wechat|douyin>
node bin/playship.mjs pack   <game> --dir <workspace> --target <taptap|toy|wechat|douyin>

# Record Cold-Start Critic audiovisual MP4
node bin/playship.mjs critic <game> --dir <workspace> --preset mobile --out <file.mp4>
```

## 1-Shot Porting Playbook (All 4 Platforms)

Never scatter platform branches inside core simulation code (`src/sim/`, physics, rules). Keep game state pure, bind to `packages/host-kit`, and ship each platform as a thin wrapper.

### 1. WeChat Mini-Game (`platforms/wechat/wx.mjs`)
- Sync runtime: `node platforms/wechat/wx.mjs sync <game-dir>`
- Check drift: `node platforms/wechat/wx.mjs sync <game-dir> --check`
- Verify gates: `node platforms/wechat/wx.mjs verify <game-dir|dist-dir>`
- Pack artifact: `node platforms/wechat/wx.mjs pack <game-dir|dist-dir> --out-dir <dir>`
- Dry-run upload: `node platforms/wechat/wx.mjs upload <game-dir|dist-dir> --dry-run --preview`
- **Key rule**: Load secrets only from external env files; never commit keys or AppSecrets.

### 2. Douyin Xiaozhan (`platforms/douyin/dy.mjs`)
- Check CLI availability: `node platforms/douyin/dy.mjs doctor`
- Sync runtime: `node platforms/douyin/dy.mjs sync <game-dir>`
- Verify gates: `node platforms/douyin/dy.mjs verify <game-dir|douyin-dir>`
- Pack ZIP: `node platforms/douyin/dy.mjs pack <game-dir|douyin-dir> --out-dir <dir>`
- Official check/preview (when official CLI is installed & logged in):
  - `node platforms/douyin/dy.mjs check <game-dir|douyin-dir> --json`
  - `node platforms/douyin/dy.mjs preview <game-dir|douyin-dir> --no-open --json`
- **Key rules**:
  - Split `scenes/feed.js` and `openplay.json`'s `detailEntry` (even if gameplay overlaps).
  - Landscape Feed MUST keep `customDetailEntryButton: false` and MUST NOT call `dy.setBtnVisibility()` or `dy.enterDetail()`.
  - Use `pointerToCanvasUV()` (`clientX/Y` + `getBoundingClientRect()`). **Never** read `event.canvasX/Y`.
  - No free-text `<input>` / `<textarea>`. No external analytics or runtime `fetch("https://...")`.
  - Call `dy.deferFeedReady()` and invoke its callback once the first frame is live and interactive.
  - Keep `.glb` textures intact; transcode `.webp` to `.jpg`/`.png` rather than stripping textures.

### 3. Bilibili Toy (`platforms/bilibili-toy/toy-kit.mjs`)
- Check CLI/doctor: `node platforms/bilibili-toy/toy-kit.mjs doctor`
- Sync runtime: `node platforms/bilibili-toy/toy-kit.mjs sync <game-dir>`
- Verify gates (runs SHA-256-pinned `toy_doctor.py`): `node platforms/bilibili-toy/toy-kit.mjs verify <game-dir|dist-dir>`
- Pack ZIP: `node platforms/bilibili-toy/toy-kit.mjs pack <game-dir|dist-dir> --out-dir <dir>`
- Dry-run preview: `node platforms/bilibili-toy/toy-kit.mjs preview <game-dir> --dry-run`
- **Key rules**:
  - `index.html <= 1 MiB`, total package `<= 50 MiB`.
  - Relative asset paths only (`./...`). Zero `<iframe>`, zero analytics, zero third-party login links.
  - `poster` (4:3) and `icon` (square) must be distinct `.png`/`.jpg`/`.jpeg` files.
  - Note: `slug` is **immutable after publish**. Always start with `visibility: "link-only"`.

### 4. TapTap Play (`platforms/taptap/tap.mjs`)
- Sync runtime: `node platforms/taptap/tap.mjs sync <game-dir>`
- Verify gates (runs SHA-256-pinned `taptap-play.mjs check`): `node platforms/taptap/tap.mjs verify <game-dir|dist-dir>`
- Pack artifact: `node platforms/taptap/tap.mjs pack <game-dir|dist-dir> --out-dir <dir>`
- Local sandbox preview: `node platforms/taptap/tap.mjs dev <game-dir|dist-dir>`
- Rehearsal: `node platforms/taptap/tap.mjs quality <game-dir|dist-dir> --json`
- Dry-run publish: `node platforms/taptap/tap.mjs publish <game-dir|dist-dir> --dry-run`
- **Key rules**:
  - `<= 32 MiB` total, `<= 500` files, `<= 8 MiB` per file, cover `<= 300 KiB`.
  - Must include `data-feed-anchor` in `index.html`, `locales/zh-CN.json` & `locales/en.json` with `_meta.title`, and honest `devModel` in `game.json`.
  - Strictly free and ad-free: zero rewarded-ad copy or `createRewardedVideoAd`.

## Intro 5-Dimension Quality Bar

Before asking a human to review any game's entry screen, verify all five dimensions using `packages/shell-kit` and a real mobile (390×844) screenshot or Cold-Start Critic MP4:

1. **Impressive** — t=0ms flash-free boot curtain matching first-frame sky/horizon color; crisp typography and live world immediately visible.
2. **Captivating** — Live animated canvas behind glass; never block the center viewport with a dim opaque modal slab.
3. **Eye-catching** — Clear focal hierarchy with high-contrast kinetic title and `>= 48px` primary CTA.
4. **Interesting** — Zero wall-of-text: eyebrow `<= 4` words, hook `<= 10` words, CTA `<= 4` words (`buildIntroHeroSpec()` enforces this).
5. **Tempting** — Tactile spring hover/press feedback, subtle shimmer sweep, and immediate first-action affordance via `packages/gesture-kit` (and optional progressive micro-coaching via `packages/coach-kit`).

## Standards Reference

Read the portable standards in `standards/` before modifying UX, layout, audio, or game docs:
- `standards/INPUT-AND-UX-STANDARD.md`
- `standards/ADAPTIVE-VIEWPORT-STANDARD.md`
- `standards/BGM-AUDIO-STANDARD.md`
- `standards/KERNEL-MD-GUIDE.md`

## Hard Safety Boundaries

- **NEVER auto-publish or upload** to production without explicit creator confirmation flags:
  - WeChat: requires `--upload` or `--preview` (no `--dry-run`)
  - Douyin: requires `--confirm`
  - Bilibili Toy: requires `--confirm-preview` after creator opens `preview_url`
  - TapTap Play: requires `--confirm`
- **NEVER commit** credentials, `.env` files, private keys, personal paths, or `node_modules/`.
- **NEVER bypass** failing verification gates, drift checks, or vendor SHA-256 checks — fix the root cause instead.
- **Cold-Start Gate**: Do not declare a user-facing game release ready until a fresh zero-context reviewer returns `PASS` on a recorded `critic/` MP4 playthrough.
