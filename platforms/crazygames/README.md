# CrazyGames Platform Kit (HTML5 SDK v3)

Integrates CrazyGames HTML5 SDK v3 (`https://sdk.crazygames.com/crazygames-sdk-v3.js`) into `playship` with zero runtime dependencies.

## Vendored Types

- `vendor/crazygames-sdk-v3.d.ts` — official TypeScript declarations downloaded from `https://sdk.crazygames.com/crazygames-sdk-v3.d.ts` (integrity pinned via `vendor/crazygames-sdk-v3.d.ts.sha256`).

## Runtime Adapter

```ts
import { createCrazyGamesBridge } from 'playship/platforms/crazygames';

const cg = createCrazyGamesBridge();
await cg.init(); // safe on non-CG domains: resolves with environment='disabled'

cg.loadingStart();
// ...load assets...
cg.loadingStop();
cg.gameplayStart();

const res = await cg.requestAd('rewarded', {
  onPause: (paused) => game.setPaused(paused),
  onMute: (muted) => audio.setMuted(muted),
});
if (res.rewarded) grantReward();
```

Key contract guarantees:
- Checks `sdk.environment` (`crazygames` | `local`) before accessing any module (`ad`, `game`, `data`), because the v3 SDK throws when modules are read under `disabled`.
- Falls back to `localStorage` / in-memory storage when `data` is disabled or unavailable.
- Always resumes and unmutes on both `adFinished` and `adError`.

## CLI

```bash
node platforms/crazygames/cg.mjs doctor
node platforms/crazygames/cg.mjs verify <game-dir|dist-dir> [--json]
node platforms/crazygames/cg.mjs pack <game-dir|dist-dir> --out-dir <dir> [--dry-run]
```

Hard gates enforced by `verify`:
- `index.html` loads `crazygames-sdk-v3.js`.
- Zero competing portal branding or SDK references (Poki, GamePix, GameDistribution, GameMonetize, Lagged, Bilibili Toy, Douyin Xiaozhan).
- Zero external ad networks (AdSense / DoubleClick).
- Total bundle `<= 250 MB` (warns above `20 MB`).

## Upload Flow

CrazyGames does not expose a CLI upload API. After `pack`, upload the build folder/ZIP on `developer.crazygames.com`. Local testing works on `localhost` / `127.0.0.1` or with `?useLocalSdk=true`.
