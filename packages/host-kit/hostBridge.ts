import {
  GLOBAL_CRITIC_HANDLE_KEY,
  GLOBAL_GAME_HOST_KEY,
  LEGACY_PIG_FEED_HOOK_KEY,
  type CriticHostHandle,
  type GameHost,
  type GameHostSafeArea,
  type GameHostSnapshot,
  type GameHostStorage,
  type GameHostTarget,
  type GameRunResult,
  type GameRuntimeApi,
  type LegacyFeedHook,
  type LegacyGameRuntimeApi,
  type ResolvedGameHost,
} from './types.ts';

const ZERO_SAFE_AREA: GameHostSafeArea = { top: 0, right: 0, bottom: 0, left: 0 };

/**
 * In-memory sandbox-safe storage fallback when localStorage is unavailable or throws.
 */
export function createMemoryStorage(): GameHostStorage {
  const map = new Map<string, string>();
  return {
    getItem(key: string): string | null {
      return map.has(key) ? map.get(key)! : null;
    },
    setItem(key: string, value: string): void {
      map.set(key, String(value));
    },
    removeItem(key: string): void {
      map.delete(key);
    },
  };
}

/**
 * Safely resolves browser localStorage, falling back to in-memory storage inside
 * restricted sandboxes, iframes, or headless/Node environments.
 */
export function resolveSafeLocalStorage(): GameHostStorage {
  try {
    const ls = (globalThis as { localStorage?: Storage }).localStorage;
    if (!ls) return createMemoryStorage();
    const probe = '__game_host_probe__';
    ls.setItem(probe, '1');
    ls.removeItem(probe);
    return {
      getItem: (key) => {
        try {
          return ls.getItem(key);
        } catch {
          return null;
        }
      },
      setItem: (key, value) => {
        try {
          ls.setItem(key, value);
        } catch {
          // Ignore quota or security errors in sandboxed containers.
        }
      },
      removeItem: (key) => {
        try {
          ls.removeItem(key);
        } catch {
          // Ignore security errors in sandboxed containers.
        }
      },
    };
  } catch {
    return createMemoryStorage();
  }
}

/**
 * Normalize a legacy runtime's flat state object into a canonical GameHostSnapshot.
 */
export function normalizeSnapshot<TMeta = Record<string, unknown>>(
  raw: Record<string, unknown> & { phase?: string },
): GameHostSnapshot<TMeta> {
  const phase = typeof raw.phase === 'string' ? raw.phase : 'unknown';
  const score =
    typeof raw.score === 'number'
      ? raw.score
      : typeof raw.meters === 'number'
        ? raw.meters
        : 0;
  const best =
    typeof raw.best === 'number'
      ? raw.best
      : typeof raw.bestMeters === 'number'
        ? raw.bestMeters
        : score;
  const over = typeof raw.over === 'boolean' ? raw.over : phase === 'gameover';
  const inPlay = typeof raw.inPlay === 'boolean' ? raw.inPlay : phase === 'playing';

  return {
    phase,
    score,
    best,
    ...(typeof raw.round === 'number' ? { round: raw.round } : {}),
    ...(typeof raw.label === 'string' ? { label: raw.label } : {}),
    over,
    inPlay,
    ...(typeof raw.audioMuted === 'boolean' ? { audioMuted: raw.audioMuted } : {}),
    ...(typeof raw.assetsReady === 'boolean' ? { assetsReady: raw.assetsReady } : {}),
    meta: raw as unknown as TMeta,
  };
}

/**
 * Adapt a legacy flat runtime API into canonical GameRuntimeApi.
 */
export function adaptLegacyRuntime<TMeta = Record<string, unknown>>(
  legacy: LegacyGameRuntimeApi<TMeta>,
): GameRuntimeApi<TMeta> {
  return {
    lifecycle: {
      startDemo: () => legacy.startDemo(),
      startHuman: (continueRun) => legacy.startHuman(continueRun),
      setPaused: (paused) => legacy.setPaused(paused),
    },
    audio: {
      setMuted: (muted) => legacy.setMuted(muted),
      unlockAudio: () => legacy.unlockAudio(),
    },
    critic: {
      getState: () => normalizeSnapshot<TMeta>(legacy.getState()),
    },
  };
}

/**
 * Adapt a legacy window.__PIG_FEED_HOOK__ host object into a canonical GameHost.
 */
export function adaptLegacyFeedHook<TMeta = Record<string, unknown>>(
  legacy: LegacyFeedHook<TMeta>,
  target: GameHostTarget = 'taptap',
): GameHost<TMeta> {
  return {
    target,
    storage: legacy.storage,
    share: {
      disableExternalShare: Boolean(legacy.disableExternalShare),
    },
    onReady: legacy.onReady,
    onStep: legacy.onStep,
    onRunEnd: legacy.onCrash ? (score) => legacy.onCrash!(score) : undefined,
    onActed: legacy.onActed,
    onAttach: legacy.onAttach
      ? (runtime) => {
          legacy.onAttach!({
            startDemo: () => runtime.lifecycle.startDemo(),
            startHuman: (continueRun) => runtime.lifecycle.startHuman(continueRun),
            setPaused: (paused) => runtime.lifecycle.setPaused(paused),
            setMuted: (muted) => runtime.audio.setMuted(muted),
            unlockAudio: () => runtime.audio.unlockAudio(),
            getState: () => {
              const snap = runtime.critic.getState();
              const meta = (snap.meta && typeof snap.meta === 'object' ? snap.meta : {}) as TMeta;
              return {
                ...meta,
                phase: snap.phase,
                score: snap.score,
                best: snap.best,
                over: snap.over,
                inPlay: snap.inPlay,
                audioMuted: snap.audioMuted,
                assetsReady: snap.assetsReady,
              };
            },
          });
        }
      : undefined,
  };
}

function readBuildInjectedDefaults(): { target?: GameHostTarget; disableExternalShare?: boolean } {
  const rec = (globalThis as { __GAME_HOST_BUILD__?: { target?: GameHostTarget; disableExternalShare?: boolean } })
    .__GAME_HOST_BUILD__;
  return rec && typeof rec === 'object' ? rec : {};
}

export interface ResolveGameHostOptions {
  /** Override host lookup target object (defaults to globalThis). Useful for tests. */
  globalObject?: Record<string, unknown>;
  /** Optional legacy global property to fall back to (e.g. '__PIG_FEED_HOOK__'). */
  legacyKey?: string;
  /** Default target if no host is installed. */
  defaultTarget?: GameHostTarget;
}

/**
 * Create a lightweight default Web host (safe storage, external share allowed).
 */
export function createDefaultWebHost<TMeta = Record<string, unknown>>(
  target: GameHostTarget = 'web',
): GameHost<TMeta> {
  return {
    target,
    storage: resolveSafeLocalStorage(),
    share: { disableExternalShare: target !== 'web' && target !== 'critic' },
    safeArea: { ...ZERO_SAFE_AREA },
  };
}

/**
 * Create a read/control handle for Cold-Start Critic Playwright scenarios.
 */
export function createCriticHostHandle<TMeta = Record<string, unknown>>(
  runtime: GameRuntimeApi<TMeta>,
): CriticHostHandle<TMeta> {
  return {
    target: 'critic',
    lifecycle: {
      startDemo: () => runtime.lifecycle.startDemo(),
      startHuman: (continueRun) => runtime.lifecycle.startHuman(continueRun),
      setPaused: (paused) => runtime.lifecycle.setPaused(paused),
    },
    audio: {
      setMuted: (muted) => runtime.audio.setMuted(muted),
      unlockAudio: () => runtime.audio.unlockAudio(),
    },
    critic: {
      getState: () => runtime.critic.getState(),
    },
    getState: () => runtime.critic.getState(),
  };
}

/**
 * Resolve the active GameHost from globalThis.__GAME_HOST__ (with optional legacy
 * fallback such as __PIG_FEED_HOOK__) and return a normalized, null-safe wrapper.
 */
export function resolveGameHost<TMeta = Record<string, unknown>>(
  options: ResolveGameHostOptions = {},
): ResolvedGameHost<TMeta> {
  const g = (options.globalObject || (globalThis as unknown as Record<string, unknown>));
  const buildDefaults = readBuildInjectedDefaults();
  const rawHost = g[GLOBAL_GAME_HOST_KEY] as GameHost<TMeta> | undefined;

  let host: GameHost<TMeta> | null = null;
  let isLegacy = false;

  if (rawHost && typeof rawHost === 'object') {
    host = rawHost;
  } else if (options.legacyKey) {
    const legacyRaw = g[options.legacyKey] as LegacyFeedHook<TMeta> | undefined;
    if (legacyRaw && typeof legacyRaw === 'object') {
      host = adaptLegacyFeedHook<TMeta>(legacyRaw, buildDefaults.target || 'taptap');
      isLegacy = true;
    }
  } else if (g[LEGACY_PIG_FEED_HOOK_KEY] && typeof g[LEGACY_PIG_FEED_HOOK_KEY] === 'object') {
    host = adaptLegacyFeedHook<TMeta>(
      g[LEGACY_PIG_FEED_HOOK_KEY] as LegacyFeedHook<TMeta>,
      buildDefaults.target || 'taptap',
    );
    isLegacy = true;
  }

  const target: GameHostTarget =
    host?.target || buildDefaults.target || options.defaultTarget || 'web';
  const storage = host?.storage || resolveSafeLocalStorage();
  const disableExternalShare =
    host?.share?.disableExternalShare ??
    buildDefaults.disableExternalShare ??
    (target !== 'web' && target !== 'critic');
  const safeArea: GameHostSafeArea = host?.safeArea
    ? { ...host.safeArea }
    : { ...ZERO_SAFE_AREA };

  let readySent = false;

  return {
    target,
    storage,
    share: { disableExternalShare },
    safeArea,
    isLegacy,
    raw: host,
    lifecycle: {
      onReady() {
        if (readySent) return;
        readySent = true;
        host?.onReady?.();
      },
      onStep(dt: number) {
        host?.onStep?.(dt);
      },
    },
    score: {
      onRunEnd(score: number, result?: GameRunResult) {
        host?.onRunEnd?.(score, result);
      },
      onActed(action: string) {
        host?.onActed?.(action);
      },
    },
    attach(runtime: GameRuntimeApi<TMeta>): () => void {
      const criticHandle = createCriticHostHandle(runtime);
      const prevCritic = g[GLOBAL_CRITIC_HANDLE_KEY];
      g[GLOBAL_CRITIC_HANDLE_KEY] = criticHandle;
      host?.onAttach?.(runtime);
      return () => {
        if (g[GLOBAL_CRITIC_HANDLE_KEY] === criticHandle) {
          if (prevCritic === undefined) delete g[GLOBAL_CRITIC_HANDLE_KEY];
          else g[GLOBAL_CRITIC_HANDLE_KEY] = prevCritic;
        }
      };
    },
    onSafeAreaChange(cb: (safe: GameHostSafeArea) => void): () => void {
      if (host?.onSafeAreaChange) {
        return host.onSafeAreaChange(cb);
      }
      cb({ ...safeArea });
      return () => {};
    },
  };
}

/**
 * Install a canonical GameHost on globalThis.__GAME_HOST__ and return a disposer.
 */
export function installGameHost<TMeta = Record<string, unknown>>(
  host: GameHost<TMeta>,
  globalObject: Record<string, unknown> = globalThis as unknown as Record<string, unknown>,
): () => void {
  const prev = globalObject[GLOBAL_GAME_HOST_KEY];
  globalObject[GLOBAL_GAME_HOST_KEY] = host;
  return () => {
    if (globalObject[GLOBAL_GAME_HOST_KEY] === host) {
      if (prev === undefined) delete globalObject[GLOBAL_GAME_HOST_KEY];
      else globalObject[GLOBAL_GAME_HOST_KEY] = prev;
    }
  };
}

/**
 * Attach a game's runtime to the resolved host and emit onReady() once.
 */
export function bindRuntimeToHost<TMeta = Record<string, unknown>>(
  host: ResolvedGameHost<TMeta>,
  runtime: GameRuntimeApi<TMeta>,
): () => void {
  const detach = host.attach(runtime);
  host.lifecycle.onReady();
  return detach;
}
