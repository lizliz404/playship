<div align="center">

# `playship`

**One HTML5 game. Five targets. Zero runtime dependencies.**

*一次开发，五端发布。面向 HTML5 / Three.js / Canvas 游戏的零依赖多端工程套件与冷启动音画评审器。*

<p>
  <a href="#60-second-quickstart"><img src="https://img.shields.io/badge/node-%3E%3D22.6-2ea043?style=flat-square" alt="Node >= 22.6" /></a>
  <a href="#packages--platform-kits"><img src="https://img.shields.io/badge/runtime_deps-0-0969da?style=flat-square" alt="Zero Runtime Dependencies" /></a>
  <a href="#platform-matrix--mechanical-gates"><img src="https://img.shields.io/badge/targets-Web%20%C2%B7%20Toy%20%C2%B7%20TapTap%20%C2%B7%20Douyin%20%C2%B7%20WeChat-ff6b2b?style=flat-square" alt="5 Targets" /></a>
  <a href="#cold-start-multimodal-critic"><img src="https://img.shields.io/badge/QA-H.264%20%2B%20AAC%20Critic-8250df?style=flat-square" alt="Cold-Start Critic" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-1f2328?style=flat-square" alt="MIT License" /></a>
</p>

[Quickstart](#60-second-quickstart) · [Architecture](#architecture) · [Packages & Kits](#packages--platform-kits) · [Platform Gates](#platform-matrix--mechanical-gates) · [Cold-Start Critic](#cold-start-multimodal-critic) · [Agent Manual](AGENTS.md)

</div>

---

Shipping a web game to **one** mini-game sandbox means fighting safe-area capsules, broken pointer coordinates, leaked analytics scripts, silent iOS audio, and cryptic upload rejections. Shipping the **same** HTML5 / Three.js / Canvas codebase to **five** targets — **Web, Bilibili Toy, TapTap Play, Douyin Xiaozhan (抖音小站), and WeChat Mini-Game** — usually fractures into fragile per-platform forks.

**`playship`** keeps your game core pure and pushes every platform quirk to thin, tested boundaries:

- **6 Pure TypeScript Kits** (`host-kit`, `viewport-kit`, `shell-kit`, `gesture-kit`, `coach-kit`, `share-kit`) — zero runtime dependencies, directly runnable and unit-tested in Node `>= 22.6`.
- **4 Symmetric Platform Adapters** (`platforms/{bilibili-toy,taptap,douyin,wechat}`) — identical `verify · sync [--check] · pack · dry-run publish` workflow with SHA-256 vendor & drift verification.
- **1 Zero-Dependency CLI + Vite Target Plugin** (`bin/playship.mjs`, `packages/cli/viteTargetPlugin.mjs`) — declarative HTML/asset transforms per target and a workspace-wide status matrix.
- **1 Multimodal Cold-Start Critic** (`critic/record-playthrough.mjs`) — captures live browser frames + live Web Audio BGM/SFX into a wall-clock-synced H.264/AAC MP4 so a fresh reviewer judges the first 30 seconds like a skeptical player.

---

## Architecture

```mermaid
flowchart LR
    Core["Game Core<br/>(HTML5 / Three.js / Canvas 2D)"]

    subgraph Kits["Pure TypeScript Kits (packages/)"]
        Host["host-kit<br/>GameHost Contract"]
        VP["viewport-kit<br/>Adaptive Safe-Area Solver"]
        Shell["shell-kit<br/>Boot Curtain · Intro · Settings"]
        Gest["gesture-kit<br/>Wordless Diegetic Hints"]
        Coach["coach-kit<br/>Micro-Coaching & Drag Cue"]
        Share["share-kit<br/>Receipt · Dither · GIF Transport"]
    end

    CLI["playship CLI & Vite Plugin<br/>bin/playship.mjs · viteTargetPlugin.mjs"]

    subgraph Targets["Platform Adapters (platforms/)"]
        Web["Web / Portal Hub"]
        Toy["Bilibili Toy<br/>toy-kit.mjs"]
        Tap["TapTap Play<br/>tap.mjs"]
        DY["Douyin Xiaozhan<br/>dy.mjs"]
        WX["WeChat Mini-Game<br/>wx.mjs"]
    end

    Critic["Cold-Start Critic<br/>critic/record-playthrough.mjs<br/>(Synced H.264 + AAC MP4)"]

    Core --> Host & VP & Shell & Gest & Coach & Share
    Kits --> CLI
    CLI --> Web & Toy & Tap & DY & WX
    Targets --> Critic
```

---

## Packages & Platform Kits

Every core kit is pure TypeScript with **zero runtime dependencies** (only the opt-in `share-kit/gif` adapter uses MIT `gifenc`). Platform adapters rely strictly on Node.js built-ins plus pinned, SHA-256-verified official validators where required.

### Core Packages (`packages/`)

| Package | Path & Export | Runtime Deps | What Problem It Solves | Status |
| --- | --- | :---: | --- | :---: |
| **CLI & Vite Plugin** | [`packages/cli`](packages/cli/) (`playship/cli`, `playship/vite`) | `0` | Scans multi-game workspaces, enforces [`game.manifest.schema.json`](packages/cli/game.manifest.schema.json), transforms `index.html` per target, strips SEO/analytics/junk on sandbox builds. | Stable |
| **Host Kit** | [`packages/host-kit`](packages/host-kit/) (`playship/host-kit`) | `0` | Single `GameHost` contract for storage, lifecycle, audio unlock/mute, safe area, share flags, and critic snapshots across Web, all 4 sandboxes, and automated QA. | Stable |
| **Viewport Kit** | [`packages/viewport-kit`](packages/viewport-kit/) (`playship/viewport-kit`) | `0` | Pure, DOM-free adaptive layout solver: 7 canonical viewport classes, continuous margins, measured WeChat capsule clearance (`+8px`), zero clipping, `48px`/`36px` hit floors. | Stable |
| **Shell Kit** | [`packages/shell-kit`](packages/shell-kit/) (`playship/shell-kit`) | `0` | Flash-free `t=0ms` boot curtain, live-canvas-behind-glass kinetic intro hero with word-count guardrails, and minimalist glass settings sheet (`shell.css` included). | Stable |
| **Gesture Kit** | [`packages/gesture-kit`](packages/gesture-kit/) (`playship/gesture-kit`) | `0` | Wordless, hand-drawn SVG control hints that adapt live across gyro, touch, and desktop pointer without polling (`sync.mjs` vendors with SHA-256 drift checks). | Stable |
| **Coach Kit** | [`packages/coach-kit`](packages/coach-kit/) (`playship/coach-kit`) | `0` | Progressive micro-coaching state machine (`action`/`note`/`point`/`read`), SVG `evenodd` cutout spotlight, soft/strict locks, rollback on board drift, and input-adaptive drag cues. | Stable |
| **Share Kit** | [`packages/share-kit`](packages/share-kit/) (`playship/share-kit`) | `0` *(opt-in `gifenc` for GIF)* | Zero-backend share transport (iOS files-only, Android Web Share, WeChat H5 data-URL preview, Mini-Game `showShareImageMenu`), WebGL ring buffer, Code 128-B barcode, Atkinson 1-bit dithering, tactile WebAudio foley. | Stable |

### Platform Adapters (`platforms/`) & QA (`critic/`)

| Component | Path & CLI Entry | Runtime Deps | What Problem It Solves | Status |
| --- | --- | :---: | --- | :---: |
| **Bilibili Toy** | [`platforms/bilibili-toy`](platforms/bilibili-toy/) (`toy-kit.mjs`) | `0` *(pinned `toy_doctor.py`)* | Cloud storage batching + `307044` backoff, monotonic leaderboard bridge, `<= 50 MiB` / `index.html <= 1 MiB` gates, two-stage preview-fingerprint confirmation. | Stable |
| **TapTap Play** | [`platforms/taptap`](platforms/taptap/) (`tap.mjs`) | `0` *(pinned `taptap-play.mjs`)* | Feed bridge, `<= 32 MiB` / `<= 500` files gates, `data-feed-anchor` + bilingual locale + cover `<= 300 KiB` checks, ad-free enforcement, dry-run publish. | Stable |
| **Douyin Xiaozhan** | [`platforms/douyin`](platforms/douyin/) (`dy.mjs`) | `0` | Feed/Detail split gate, landscape Feed button guard, `pointerToCanvasUV()` (blocks `event.canvasX/Y`), symmetric safe-width math, cloud archive fallback, `<= 50 MiB` pack. | Stable |
| **WeChat Mini-Game** | [`platforms/wechat`](platforms/wechat/) (`wx.mjs`) | `0` *(wraps `miniprogram-ci`)* | Modern `wx` safeArea/capsule APIs, iOS audio recovery lifecycle, versioned storage, 5:4 share cards, adGate, 4 MiB main-package & CN-leak mechanical gates, redacted upload plan. | Stable |
| **Cold-Start Critic** | [`critic`](critic/) (`record-playthrough.mjs`) | Playwright + `ffmpeg` | Records real CDP screencast frames + live Web Audio tap (`GainNode` → Opus WebM → 48 kHz WAV) into a synced H.264/AAC MP4 with `ffprobe` & loudness check. | Stable |

---

## 60-Second Quickstart

### 1. Clone and verify everything in one command (no `npm install` needed)

```bash
git clone https://github.com/lizliz404/playship.git
cd playship
npm run verify
```

`npm run verify` runs the entire CLI, package, and 4-platform unit test suites (`89` tests) plus the zero-leak hygiene scanner (`scripts/verify-hygiene.mjs`).

### 2. Inspect, verify, and pack a game workspace

A workspace is any directory whose game repos are its immediate subdirectories, each with a `package.json` (and optionally a `game.manifest.json`). The `./my-games` path below is a placeholder for your own workspace.

```bash
# Scan your workspace (or omit --dir to scan the current directory)
node bin/playship.mjs status --dir ./my-games

# Run target-specific mechanical verification gates
node bin/playship.mjs verify my-game --dir ./my-games --target toy
node bin/playship.mjs verify my-game --dir ./my-games --target taptap
node bin/playship.mjs verify my-game --dir ./my-games --target douyin
node bin/playship.mjs verify my-game --dir ./my-games --target wechat

# Preview a submission pack without mutating or publishing anything
node bin/playship.mjs pack my-game --dir ./my-games --target douyin --dry-run

# Record a real mobile Cold-Start Critic audiovisual playthrough
# (requires Playwright and ffmpeg on PATH; see critic/README.md)
node critic/record-playthrough.mjs \
  --dist ./my-games/my-game/dist \
  --preset mobile \
  --out ./tmp/critic-mobile.mp4
```

### 3. Wire the pure TypeScript kits into your game

#### Vite target transform (`vite.config.ts`)

```ts
import { defineConfig } from 'vite';
import { viteTargetPlugin } from 'playship/vite';

export default defineConfig({
  plugins: [
    viteTargetPlugin({
      target: (process.env.PLAYSHIP_TARGET as 'web' | 'toy' | 'taptap' | 'douyin' | 'wechat') || 'web',
    }),
  ],
});
```

Setting `PLAYSHIP_TARGET=toy|taptap|douyin|wechat` switches to relative `base: './'`, strips SEO/analytics/inline redirects, injects the required SDK or TapTap `data-feed-anchor`, defines `__DISABLE_EXTERNAL_SHARE__`, and deletes web-only junk (`og.png`, `favicon.*`, `_headers`) on `closeBundle`.

#### Unified `GameHost` contract (`packages/host-kit`)

```ts
import { bindRuntimeToHost, resolveGameHost } from 'playship/host-kit';

const host = resolveGameHost();
if (host.share.disableExternalShare) shareButton.style.display = 'none';
game.setStorage(host.storage);

bindRuntimeToHost(host, {
  lifecycle: {
    startDemo: () => game.startDemo(),
    startHuman: (continueRun) => game.startHuman(Boolean(continueRun)),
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

#### Adaptive safe-area framing (`packages/viewport-kit`)

```ts
import { computeAdaptiveFrame, hitTargetFloorPx } from 'playship/viewport-kit';

const frame = computeAdaptiveFrame(
  {
    width: stageRect.width,
    height: stageRect.height,
    safeTop: 44,
    safeBottom: 34,
    capsuleBottom: wxCapsuleBottom, // omit on normal web
    pointer: isCoarse ? 'coarse' : 'fine',
  },
  { x: 0, y: 0, width: worldWidth, height: worldHeight },
  { paddingY: hudReservePx },
);

const minTouchPx = hitTargetFloorPx(isCoarse ? 'coarse' : 'fine'); // 48px coarse / 36px fine
const screenX = worldX * frame.scale + frame.offsetX;
const screenY = worldY * frame.scale + frame.offsetY;
```

#### Boot curtain, kinetic intro & settings (`packages/shell-kit`)

```ts
import 'playship/shell-kit/shell.css';
import {
  createSettingsModel,
  mountBootCurtain,
  mountIntroHero,
  mountSettingsSheet,
} from 'playship/shell-kit';

const curtain = mountBootCurtain({
  title: 'STAR DRIFT',
  tagline: 'ORBIT · DODGE · SURVIVE',
  theme: { bg: '#0b1018', accent: '#ff6b2b', accent2: '#ffd166' },
});
curtain.setProgress(0.8);
await curtain.reveal();

const hero = mountIntroHero({
  title: 'STAR DRIFT',
  eyebrow: 'ARCADE RUNNER',
  hook: 'Weave through solar debris. Beat your best run.',
  ctaLabel: 'PLAY',
  microHint: 'TAP OR SPACE',
  onStart: () => {
    hero.setVisible(false);
    game.startHuman(true);
  },
});

const settings = createSettingsModel({}, { storage: host.storage });
mountSettingsSheet({
  model: settings,
  onRestart: () => game.restart(),
  onReturnToTitle: () => game.returnToTitle(),
});
```

---

## Platform Matrix & Mechanical Gates

Every sandbox adapter shares the same symmetric CLI verbs: **`verify` · `sync [--check]` · `pack` · dry-run-by-default `publish`/`upload`**.

| Target | CLI Entry | Package Budget | Hard Mechanical Gates | Publish Safety Gate |
| --- | --- | --- | --- | --- |
| **Web / Portal Hub** | `bin/playship.mjs` | Game-defined | Preserves SEO/OG/canonical tags, runs game `verify:all`, optional `sync-hub` copy. | Standard static deploy |
| **Bilibili Toy** | `platforms/bilibili-toy/toy-kit.mjs` | `<= 50 MiB` (`index.html <= 1 MiB`) | SHA-256-verified `vendor/toy_doctor.py`, blocks `<iframe>`/analytics/third-party logins, enforces relative paths and distinct 4:3 `poster` + square `icon`. | Two-stage: `preview` writes SHA-256 fingerprint; `submit` requires `--confirm-preview` with matching tree hash |
| **TapTap Play** | `platforms/taptap/tap.mjs` | `<= 32 MiB` (`<= 500` files, `<= 8 MiB`/file) | SHA-256-verified `vendor/taptap-play.mjs check`, requires `data-feed-anchor`, `zh-CN.json` + `en.json`, `devModel`, cover `<= 300 KiB`, zero ads/analytics. | Defaults `--dry-run`; requires explicit `--confirm` |
| **Douyin Xiaozhan** | `platforms/douyin/dy.mjs` | `<= 50 MiB` | `openplay.json` + mandatory `scenes/feed.js` / `detailEntry` split, landscape Feed blocks `customDetailEntryButton`/`setBtnVisibility`/`enterDetail`, blocks `event.canvasX/Y` & `<input>`/`<textarea>`, checks `deferFeedReady`. | Defaults `--dry-run`; requires explicit `--confirm` |
| **WeChat Mini-Game** | `platforms/wechat/wx.mjs` | `<= 4 MiB` main package (subpackage-aware) | `game.json` & `project.config.json` schema, blocks `.webp` / `new Function` / scattered `wx.getSystemInfoSync`, 5:4 share card ratio, CN string-leak scan, runtime SHA-256 drift. | Defaults `--dry-run`; requires `--preview` or `--upload`; redacts secrets |

---

## Cold-Start Multimodal Critic

Passing typechecks, `0 console errors`, and desktop screenshots still lets piercing BGM, janky curves, cramped mobile layouts, and confusing first-5-second UX ship to players.

[`critic/record-playthrough.mjs`](critic/record-playthrough.mjs) injects a pre-load `AudioContext` destination tap (`GainNode` → `MediaStreamAudioDestinationNode` → Opus WebM, zero `ScriptProcessorNode` crackle) alongside CDP `Page.startScreencast`, mixes exact-length 48 kHz stereo PCM audio, and muxes a wall-clock-synced H.264 + AAC MP4 (`+faststart`) verified with `ffprobe` and `ffmpeg -af volumedetect`.

Hand the MP4 to a **fresh, zero-context reviewer** (human or multimodal model) and grade on six concrete criteria:

1. **Audio Pleasantness** — Would a stranger happily loop this BGM for 5 minutes?
2. **First-5-Second Comprehension** — Is the first action obvious with zero walls of text?
3. **Motion, Curves & Edge Cases** — Do arcs, particles, and layouts hold up under dynamic state changes?
4. **Zero Dev Jargon & Zero Clutter** — No leaked seeds, debug labels, or mystery chrome.
5. **Mobile Ergonomics (`390×844`)** — `>= 48px` touch targets, legible hierarchy, zero clipping or overlap.
6. **Settings & Basics** — Music + SFX + Language + Speed/Quality + Restart + Title.

See [`critic/README.md`](critic/README.md) and [`critic/scenarios/example-card-game.mjs`](critic/scenarios/example-card-game.mjs) for custom scenario authoring and the `PASS`/`REJECT` loop.

---

## Portable Engineering Standards

Reusable specifications live in [`standards/`](standards/):

- [`standards/ADAPTIVE-VIEWPORT-STANDARD.md`](standards/ADAPTIVE-VIEWPORT-STANDARD.md) — Continuous device sensing, 7 canonical viewport classes, WeChat capsule rules, and mandatory 4-viewport QA matrix.
- [`standards/INPUT-AND-UX-STANDARD.md`](standards/INPUT-AND-UX-STANDARD.md) — Dual keyboard families (WASD + Arrows), trackpad/hybrid handoff, touch stick curves, and mechanical CI ban list.
- [`standards/BGM-AUDIO-STANDARD.md`](standards/BGM-AUDIO-STANDARD.md) — Hybrid pre-rendered bed + sample-locked adaptive stems, `0` timer/oscillator BGM rule, `-18 LUFS` / `-14 LUFS` loudness targets, and WeChat iOS recovery.
- [`standards/KERNEL-MD-GUIDE.md`](standards/KERNEL-MD-GUIDE.md) — Short, sharp game-kernel design document guide (`KERNEL.md`).

---

## Repository Structure

```text
playship/
├── bin/playship.mjs            # Executable CLI shim
├── packages/
│   ├── cli/                    # Workspace scanner, status matrix, Vite target plugin & manifest schema
│   ├── host-kit/               # Unified GameHost contract & legacy feed-hook adapter
│   ├── viewport-kit/           # Pure adaptive viewport & safe-area layout solver
│   ├── shell-kit/              # Flash-free boot curtain, kinetic intro hero & settings sheet
│   ├── gesture-kit/            # Live device/modality-adaptive wordless gesture hints + sync.mjs
│   ├── coach-kit/              # Progressive micro-coaching engine, spotlight overlay & drag cues
│   └── share-kit/              # Cross-platform share transport, ring buffer, barcode, dither & GIF
├── platforms/
│   ├── bilibili-toy/           # Bilibili Toy adapter (toy-kit.mjs + pinned vendor/toy_doctor.py)
│   ├── taptap/                 # TapTap Play adapter (tap.mjs + pinned vendor/taptap-play.mjs)
│   ├── douyin/                 # Douyin Xiaozhan adapter (dy.mjs)
│   └── wechat/                 # WeChat Mini-Game adapter (wx.mjs)
├── critic/                     # Audiovisual Cold-Start Critic recorder, rubric & example scenario
├── standards/                  # Portable viewport, input/UX, BGM audio & KERNEL.md specs
├── scripts/verify-hygiene.mjs  # Zero-leak path/domain/secret hygiene gate
├── AGENTS.md                   # Agent-native operating manual (Claude Code, Gemini CLI, Codex, etc.)
├── CONTRIBUTING.md             # Contribution principles & PR checklist
└── LICENSE                     # MIT
```

---

## Agent-Native Workflow

Running with Claude Code, Gemini CLI, Antigravity, or Codex? Point your agent at [`AGENTS.md`](AGENTS.md) for the exact 1-shot porting playbooks across all 4 mini-game platforms, the 5-dimension Intro bar, and hard publish-safety boundaries.

## Contributing & License

Pull requests are welcome — see [`CONTRIBUTING.md`](CONTRIBUTING.md) and run `npm run verify` before opening a PR.

[MIT](LICENSE) © 2026 Liz
