/**
 * Canonical cross-platform GameHost contract for playship.
 *
 * Unifies Web, TapTap Play, Bilibili Toy, Douyin Xiaozhan, WeChat Mini-Game,
 * and Cold-Start Critic behind one zero-dependency TypeScript interface.
 */

export type GameHostTarget =
  | 'web'
  | 'taptap'
  | 'toy'
  | 'douyin'
  | 'wechat'
  | 'critic';

export type GameRunResult = 'win' | 'loss' | 'draw' | 'completed';

export interface GameHostStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export interface GameHostSafeArea {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface GameHostSnapshot<TMeta = Record<string, unknown>> {
  phase: string;
  score: number;
  best: number;
  round?: number;
  label?: string;
  over: boolean;
  inPlay?: boolean;
  audioMuted?: boolean;
  assetsReady?: boolean;
  meta?: TMeta;
}

export interface GameHostLifecycle {
  startDemo(): void;
  startHuman(continueRun?: boolean): void;
  setPaused(paused: boolean): void;
}

export interface GameHostAudio {
  setMuted(muted: boolean): void;
  unlockAudio(): void;
}

export interface GameHostScore {
  onRunEnd?(score: number, result?: GameRunResult): void;
  onActed?(action: string): void;
}

export interface GameHostShare {
  disableExternalShare: boolean;
}

export interface GameHostCritic<TMeta = Record<string, unknown>> {
  getState(): GameHostSnapshot<TMeta>;
}

/**
 * Contract implemented by each game and handed to the active host adapter.
 */
export interface GameRuntimeApi<TMeta = Record<string, unknown>> {
  lifecycle: GameHostLifecycle;
  audio: GameHostAudio;
  critic: GameHostCritic<TMeta>;
}

/**
 * Flat runtime shape accepted by adaptLegacyRuntime() for gradual migration
 * away from ad-hoc hooks like __PIG_FEED_HOOK__.
 */
export interface LegacyGameRuntimeApi<TMeta = Record<string, unknown>> {
  startDemo(): void;
  startHuman(continueRun?: boolean): void;
  setPaused(paused: boolean): void;
  setMuted(muted: boolean): void;
  unlockAudio(): void;
  getState(): {
    phase: string;
    score?: number;
    meters?: number;
    best?: number;
    bestMeters?: number;
    round?: number;
    label?: string;
    over?: boolean;
    inPlay?: boolean;
    audioMuted?: boolean;
    assetsReady?: boolean;
  } & TMeta;
}

/**
 * Host contract injected by platform wrappers (TapTap, Toy, Douyin, WeChat, Critic).
 */
export interface GameHost<TMeta = Record<string, unknown>> {
  target?: GameHostTarget;
  storage?: GameHostStorage;
  share?: Partial<GameHostShare>;
  safeArea?: GameHostSafeArea;
  onReady?: () => void;
  onStep?: (dt: number) => void;
  onRunEnd?: (score: number, result?: GameRunResult) => void;
  onActed?: (action: string) => void;
  onAttach?: (runtime: GameRuntimeApi<TMeta>) => void;
  onSafeAreaChange?: (cb: (safe: GameHostSafeArea) => void) => () => void;
}

/**
 * Legacy feed-hook shape supported for gradual migration away from ad-hoc window globals.
 */
export interface LegacyFeedHook<TMeta = Record<string, unknown>> {
  storage?: GameHostStorage;
  disableExternalShare?: boolean;
  onReady?: () => void;
  onCrash?: (meters: number) => void;
  onActed?: (action: string) => void;
  onStep?: (dt: number) => void;
  onAttach?: (api: LegacyGameRuntimeApi<TMeta>) => void;
}

/**
 * Normalized, always-safe host object returned by resolveGameHost().
 */
export interface ResolvedGameHost<TMeta = Record<string, unknown>> {
  readonly target: GameHostTarget;
  readonly storage: GameHostStorage;
  readonly share: GameHostShare;
  readonly safeArea: GameHostSafeArea;
  readonly lifecycle: {
    onReady(): void;
    onStep(dt: number): void;
  };
  readonly score: {
    onRunEnd(score: number, result?: GameRunResult): void;
    onActed(action: string): void;
  };
  readonly isLegacy: boolean;
  readonly raw: GameHost<TMeta> | null;
  attach(runtime: GameRuntimeApi<TMeta>): () => void;
  onSafeAreaChange(cb: (safe: GameHostSafeArea) => void): () => void;
}

export interface CriticHostHandle<TMeta = Record<string, unknown>> {
  readonly target: 'critic';
  readonly lifecycle: GameHostLifecycle;
  readonly audio: GameHostAudio;
  readonly critic: GameHostCritic<TMeta>;
  getState(): GameHostSnapshot<TMeta>;
}

export const GLOBAL_GAME_HOST_KEY = '__GAME_HOST__';
export const GLOBAL_CRITIC_HANDLE_KEY = '__GAME_CRITIC__';
export const LEGACY_PIG_FEED_HOOK_KEY = '__PIG_FEED_HOOK__';
