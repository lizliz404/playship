# Host Kit (`_system/host-kit`)

Zero-dependency pure-TypeScript `GameHost` contract uniting Web, TapTap Play, Bilibili Toy, Douyin Xiaozhan, WeChat Mini-Game, and Cold-Start Critic.

Replaces ad-hoc per-game globals such as `window.__PIG_FEED_HOOK__`.

## Files

- `types.ts` — canonical interfaces (`GameHost`, `GameRuntimeApi`, `GameHostSnapshot`, `CriticHostHandle`, `LegacyFeedHook`).
- `hostBridge.ts` — `resolveGameHost`, `installGameHost`, `bindRuntimeToHost`, `createCriticHostHandle`, `createMemoryStorage`, `adaptLegacyFeedHook`, `adaptLegacyRuntime`.
- `index.ts` — barrel exports.
- `hostBridge.test.ts` — unit tests runnable via `node --test`.

## Usage in a Game

```ts
import { bindRuntimeToHost, resolveGameHost } from '../../_system/host-kit/index.ts';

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

## Migration from `__PIG_FEED_HOOK__`

`resolveGameHost()` automatically checks `globalThis.__GAME_HOST__` first and falls back to `globalThis.__PIG_FEED_HOOK__` via `adaptLegacyFeedHook()`, so games can migrate one platform wrapper at a time with zero downtime.
