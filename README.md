<div align="center">

# `playship`

### Build once. Ship HTML5 / Three.js / Canvas games to Web, WeChat Mini-Game, Douyin Xiaozhan, Bilibili Toy & TapTap Play — with a Multimodal Cold-Start Critic.

**Zero runtime dependencies. Pure TypeScript contracts. Mechanical platform gates. Agent-native by design.**

*一次开发，五端发布。专为 HTML5 / Three.js / Canvas 游戏打造的零依赖多端工程套件与冷启动音画评审器。*

[![Node](https://img.shields.io/badge/node-%3E%3D22.6-brightgreen?style=flat-square)](#quick-start)
[![Dependencies](https://img.shields.io/badge/runtime_deps-0-blue?style=flat-square)](#architecture)
[![Platforms](https://img.shields.io/badge/targets-5_platforms-ff6b2b?style=flat-square)](#platform-matrix--mechanical-gates)
[![License](https://img.shields.io/badge/license-MIT-black?style=flat-square)](LICENSE)

</div>

---

Shipping a web game to **one** Chinese mini-game platform is painful. Shipping the **same** codebase to **five** — Web, WeChat Mini-Game, Douyin Xiaozhan (抖音小站), Bilibili Toy, and TapTap Play — usually collapses into copy-pasted hacks, broken safe areas, leaked analytics tags, silent audio, and mystery review rejections.

**`playship`** turns that chaos into one crisp, deterministic, AI-agent-friendly toolkit:

- **One `GameHost` contract** (`packages/host-kit`) connecting Web, all 4 mini-game sandboxes, and automated critics.
- **One t=0ms Boot Curtain + Kinetic Intro Hero + AAA Settings Sheet** (`packages/shell-kit`) tuned for the first 5 seconds.
- **Four symmetric platform kits** (`platforms/{wechat,douyin,bilibili-toy,taptap}`) with `verify`, `sync`, `pack`, and dry-run-by-default publishing.
- **One Multimodal Cold-Start Critic** (`critic/`) that records real Web Audio BGM/SFX + screen frames into a synced H.264/AAC MP4 so a fresh reviewer judges your game like a skeptical first-time player.
- **One zero-dependency CLI** (`bin/playship.mjs`) + declarative Vite HTML transformer (`packages/cli/viteTargetPlugin.mjs`).

---

## Architecture

```mermaid
flowchart LR
    Game["Your Game\n(HTML5 / Three.js / Canvas 2D)"]
    Host["packages/host-kit\nUnified GameHost Contract"]
    Shell["packages/shell-kit\nBoot Curtain + Intro + Settings"]
    VP["packages/viewport-kit\nAdaptive Safe-Area Engine"]
    Gest["packages/gesture-kit\nFirst-Run Gesture Hints"]
    Share["packages/share-kit\nReceipt / GIF Share Engine"]
    CLI["bin/playship.mjs\n+ viteTargetPlugin.mjs"]

    Game --> Host
    Game --> Shell
    Game --> VP
    Game --> Gest
    Game --> Share
    Host --> CLI

    CLI --> Web["Web / Portal Hub"]
    CLI --> WX["platforms/wechat\nwx.mjs"]
    CLI --> DY["platforms/douyin\ndy.mjs"]
    CLI --> Toy["platforms/bilibili-toy\ntoy-kit.mjs"]
    CLI --> Tap["platforms/taptap\ntap.mjs"]
    CLI --> Critic["critic/\nCold-Start Critic MP4"]
```

---

## 60-Second Quick Start

```bash
# 1. Clone and run the entire test + hygiene suite (zero npm install required!)
git clone https://github.com/playship/playship.git
cd playship
npm test
npm run verify:hygiene

# 2. Scan any local workspace of games
node bin/playship.mjs status --dir ./my-games

# 3. Run target-specific mechanical gates (dry-run or live)
node bin/playship.mjs verify my-game --dir ./my-games --target douyin
node bin/playship.mjs pack   my-game --dir ./my-games --target toy --dry-run

# 4. Record a real audiovisual Cold-Start Critic playthrough
node critic/record-playthrough.mjs \
  --dist ./my-games/my-game/dist \
  --preset mobile \
  --out ./tmp/critic-mobile.mp4
```

### Drop `viteTargetPlugin` into your `vite.config.ts`

```ts
import { defineConfig } from 'vite';
import { viteTargetPlugin } from 'playship/vite';

export default defineConfig({
  plugins: [
    viteTargetPlugin({
      target: (process.env.PLAYSHIP_TARGET as any) || 'web',
    }),
  ],
});
```

One flag (`PLAYSHIP_TARGET=web|wechat|douyin|toy|taptap`) strips SEO/analytics/redirects, sets relative `base: './'`, injects the right SDK & feed anchors, sets `__DISABLE_EXTERNAL_SHARE__`, and cleans web-only junk files (`og.png`, `favicon.*`, `_headers`) on `closeBundle`.

---

## Unified `GameHost` Contract

Stop scattering platform checks across gameplay code. Bind once to `GameHost`:

```ts
import { bindRuntimeToHost, resolveGameHost } from 'playship/host-kit';

const host = resolveGameHost();
if (host.share.disableExternalShare) shareButton.style.display = 'none';
game.setStorage(host.storage);

bindRuntimeToHost(host, {
  lifecycle: {
    startDemo: () => game.startDemo(),
    startHuman: (cont) => game.startHuman(Boolean(cont)),
    setPaused: (paused) => game.setPaused(paused),
  },
  audio: {
    setMuted: (muted) => audio.setMuted(muted),
    unlockAudio: () => audio.unlock(),
  },
  critic: {
    getState: () => ({
      phase: game.phase,
      score: game.score,
      best: game.best,
      over: game.phase === 'gameover',
      inPlay: game.phase === 'playing',
      audioMuted: audio.muted,
    }),
  },
});
```

---

## Platform Matrix & Mechanical Gates

Every platform kit follows the exact same symmetric contract: **`verify` · `sync [--check]` · `pack` · dry-run-by-default `publish`/`upload`**.

| Target | CLI Entry | Package Limit | Hard Mechanical Gates | Publish Safety |
| --- | --- | --- | --- | --- |
| **WeChat Mini-Game** | `platforms/wechat/wx.mjs` | Subpackage-aware | `game.json` & runtime drift, storage/audio/safeArea/adGate primitives, secret redaction | Requires `--preview` or `--upload` (defaults `--dry-run`) |
| **Douyin Xiaozhan (抖音小站)** | `platforms/douyin/dy.mjs` | `<= 50 MiB` | `openplay.json`, mandatory `scenes/feed.js` + `detailEntry` split, landscape Feed forbids `customDetailEntryButton`/`setBtnVisibility`/`enterDetail`, blocks `event.canvasX/Y` & `<input>`/`<textarea>`, checks `deferFeedReady` | Requires `--confirm` (defaults `--dry-run`) |
| **Bilibili Toy** | `platforms/bilibili-toy/toy-kit.mjs` | `<= 50 MiB` (`index.html <= 1 MiB`) | Pinned `vendor/toy_doctor.py` (SHA-256 verified), forbids `<iframe>`/analytics/third-party logins, validates slug/category/poster/icon | Requires `--confirm-preview` after opening `preview_url` |
| **TapTap Play** | `platforms/taptap/tap.mjs` | `<= 32 MiB` (`<= 500` files, `<= 8 MiB`/file) | Pinned `vendor/taptap-play.mjs` (SHA-256 verified), requires `data-feed-anchor`, `zh-CN.json` + `en.json`, `devModel`, cover `<= 300 KiB`, zero ads/analytics | Requires `--confirm` (defaults `--dry-run`) |

---

## Cold-Start Multimodal Critic

Static builds, `0 console errors`, audio RMS checks, and desktop screenshots **miss** harsh BGM, janky card curves, confusing first-5-second UX, and AI-slop chrome.

`critic/record-playthrough.mjs` captures **real browser screencast frames + live Web Audio BGM/SFX** (tapped cleanly via `GainNode` → `MediaStreamAudioDestinationNode` → Opus WebM, zero `ScriptProcessorNode` crackle) and muxes them with `ffmpeg` into a synced H.264 + AAC MP4 (`+faststart`).

Hand the MP4 to a **fresh, zero-context multimodal reviewer** with zero author excuses. Grade on:

1. **Audio Pleasantness** — Would a stranger loop this BGM for 5 minutes?
2. **First-5-Second Comprehension** — Do they immediately know what to tap without reading paragraphs?
3. **Motion, Curves & Edge Cases** — Do arcs, particles, and layouts hold up under dynamic state changes?
4. **Zero Dev Jargon & Zero AI-Slop** — No leaked seeds, mystery buttons, or cluttered chrome.
5. **Mobile Ergonomics (390×844)** — Comfortable touch targets, crisp hierarchy, zero clipping.
6. **Settings & Basics** — Music + SFX + Lang + Speed/Quality + Restart + Title.

See [`critic/README.md`](critic/README.md) for the full rubric and auto-reject loop.

---

## Directory Map

```text
playship/
├── bin/playship.mjs            # Executable CLI shim
├── packages/
│   ├── cli/                    # Workspace scanner, status matrix, Vite target plugin & manifest schema
│   ├── host-kit/               # Unified GameHost contract & legacy hook adapter
│   ├── shell-kit/              # t=0ms boot curtain, kinetic Intro hero & minimalist settings sheet
│   ├── viewport-kit/           # Adaptive viewport & safe-area layout engine
│   ├── gesture-kit/            # Tactile first-run gesture hints + sync script
│   └── share-kit/              # Ring-buffer GIF & receipt-style share card engine
├── platforms/
│   ├── wechat/                 # WeChat Mini-Game kit (wx.mjs)
│   ├── douyin/                 # Douyin Xiaozhan kit (dy.mjs)
│   ├── bilibili-toy/           # Bilibili Toy kit (toy-kit.mjs + pinned toy_doctor.py)
│   └── taptap/                 # TapTap Play kit (tap.mjs + pinned taptap-play.mjs)
├── critic/                     # Audiovisual Cold-Start Critic recorder & rubric
├── standards/                  # Portable UX, Viewport, BGM Audio & KERNEL.md specs
├── scripts/verify-hygiene.mjs  # Zero-leak CI hygiene gate
├── AGENTS.md                   # 100X Agent-Native Operating Manual
└── CONTRIBUTING.md
```

---

## Agent-Native? Start with [`AGENTS.md`](AGENTS.md)

Using Claude Code, Gemini CLI, Antigravity, Codex, or Devin? Point your agent straight at [`AGENTS.md`](AGENTS.md) for exact commands, 1-shot porting playbooks across all 4 platforms, Intro quality bars, and strict publish safety boundaries.

## License

[MIT](LICENSE) © 2026 Liz
