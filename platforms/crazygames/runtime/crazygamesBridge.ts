import type {
  CrazyGamesAdResult,
  CrazyGamesAdType,
  CrazyGamesBridge,
  CrazyGamesEnvironment,
  CrazyGamesSdkGlobal,
} from './types.ts';

function getSdkFromWindow(win?: unknown): CrazyGamesSdkGlobal | null {
  const g = (win ?? globalThis) as { CrazyGames?: { SDK?: CrazyGamesSdkGlobal } };
  const sdk = g?.CrazyGames?.SDK;
  return sdk && typeof sdk.init === 'function' ? sdk : null;
}

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string): string | null => (map.has(key) ? map.get(key)! : null),
    setItem: (key: string, value: string): void => {
      map.set(key, String(value));
    },
    removeItem: (key: string): void => {
      map.delete(key);
    },
  };
}

/**
 * Safe CrazyGames HTML5 SDK v3 adapter.
 *
 * Key invariant from sdk.crazygames.com/crazygames-sdk-v3.d.ts:
 * When `sdk.environment === 'disabled'` (any domain other than crazygames.com or localhost),
 * `init()` resolves, but reading ANY module (`ad`, `game`, `data`, `user`) throws.
 * This bridge checks `environment` before touching any module and falls back to safe storage/no-ops.
 */
export function createCrazyGamesBridge(options?: {
  globalObject?: unknown;
  onSettingsChange?: (settings: { disableChat?: boolean; muteAudio?: boolean }) => void;
}): CrazyGamesBridge {
  let environment: CrazyGamesEnvironment = 'uninitialized';
  let activeSdk: CrazyGamesSdkGlobal | null = null;
  let settingsListener: ((settings: { disableChat?: boolean; muteAudio?: boolean }) => void) | null = null;
  const fallback = createMemoryStorage();

  const readLocal = (key: string): string | null => {
    try {
      const ls = (globalThis as { localStorage?: Storage }).localStorage;
      if (ls) return ls.getItem(key);
    } catch {
      // Ignore sandboxed storage access errors.
    }
    return fallback.getItem(key);
  };

  const writeLocal = (key: string, value: string): void => {
    const str = String(value);
    fallback.setItem(key, str);
    try {
      const ls = (globalThis as { localStorage?: Storage }).localStorage;
      if (ls) ls.setItem(key, str);
    } catch {
      // Ignore quota / security errors.
    }
  };

  const removeLocal = (key: string): void => {
    fallback.removeItem(key);
    try {
      const ls = (globalThis as { localStorage?: Storage }).localStorage;
      if (ls) ls.removeItem(key);
    } catch {
      // Ignore errors.
    }
  };

  const canUseModules = (): boolean =>
    activeSdk !== null && (environment === 'crazygames' || environment === 'local');

  const storage = {
    getItem(key: string): string | null {
      if (canUseModules()) {
        try {
          if (activeSdk?.data) return activeSdk.data.getItem(key);
        } catch {
          // Fall back if data module is disabled for this game submission.
        }
      }
      return readLocal(key);
    },
    setItem(key: string, value: string): void {
      writeLocal(key, value);
      if (canUseModules()) {
        try {
          activeSdk?.data?.setItem(key, String(value));
        } catch {
          // Ignore dataLimitExcedeed or dataModuleDisabled.
        }
      }
    },
    removeItem(key: string): void {
      removeLocal(key);
      if (canUseModules()) {
        try {
          activeSdk?.data?.removeItem(key);
        } catch {
          // Ignore.
        }
      }
    },
  };

  const init = async (): Promise<CrazyGamesEnvironment> => {
    const sdk = getSdkFromWindow(options?.globalObject);
    if (!sdk) {
      environment = 'disabled';
      activeSdk = null;
      return environment;
    }
    try {
      await sdk.init();
      environment = sdk.environment || 'disabled';
      activeSdk = sdk;
      if (canUseModules() && options?.onSettingsChange && sdk.game?.addSettingsChangeListener) {
        settingsListener = options.onSettingsChange;
        try {
          sdk.game.addSettingsChangeListener(settingsListener);
          if (sdk.game.settings) settingsListener(sdk.game.settings);
        } catch {
          settingsListener = null;
        }
      }
    } catch {
      environment = 'disabled';
      activeSdk = null;
    }
    return environment;
  };

  const callGame = (method: 'loadingStart' | 'loadingStop' | 'gameplayStart' | 'gameplayStop' | 'happytime'): void => {
    if (!canUseModules()) return;
    try {
      activeSdk?.game?.[method]?.();
    } catch {
      // Never break gameplay on portal telemetry errors.
    }
  };

  const hasAdblock = async (): Promise<boolean> => {
    if (!canUseModules()) return false;
    try {
      return Boolean(await activeSdk?.ad?.hasAdblock?.());
    } catch {
      return false;
    }
  };

  const requestAd = async (
    adType: CrazyGamesAdType,
    hooks?: {
      onPause?: (paused: boolean) => void;
      onMute?: (muted: boolean) => void;
    },
  ): Promise<CrazyGamesAdResult> => {
    if (!activeSdk) {
      return { shown: false, rewarded: false, errorCode: 'sdkUnavailable', message: 'CrazyGames SDK not loaded' };
    }
    if (!canUseModules()) {
      return {
        shown: false,
        rewarded: false,
        errorCode: 'disabledEnvironment',
        message: `CrazyGames SDK disabled in environment "${environment}"`,
      };
    }

    let adModule: CrazyGamesSdkGlobal['ad'];
    try {
      adModule = activeSdk.ad;
    } catch {
      return { shown: false, rewarded: false, errorCode: 'sdkUnavailable', message: 'CrazyGames ad module unavailable' };
    }
    if (!adModule) {
      return { shown: false, rewarded: false, errorCode: 'sdkUnavailable', message: 'CrazyGames ad module missing' };
    }

    return new Promise<CrazyGamesAdResult>((resolve) => {
      let settled = false;
      const resume = () => {
        hooks?.onMute?.(false);
        hooks?.onPause?.(false);
      };
      try {
        adModule.requestAd(adType, {
          adStarted: () => {
            hooks?.onPause?.(true);
            hooks?.onMute?.(true);
          },
          adError: (error) => {
            if (settled) return;
            settled = true;
            resume();
            resolve({
              shown: false,
              rewarded: false,
              errorCode: error?.code || 'other',
              message: error?.message || 'Ad failed',
            });
          },
          adFinished: () => {
            if (settled) return;
            settled = true;
            resume();
            resolve({
              shown: true,
              rewarded: adType === 'rewarded',
            });
          },
        });
      } catch (err) {
        if (settled) return;
        settled = true;
        resume();
        resolve({
          shown: false,
          rewarded: false,
          errorCode: 'other',
          message: err instanceof Error ? err.message : 'Unexpected ad error',
        });
      }
    });
  };

  const dispose = (): void => {
    if (canUseModules() && settingsListener && activeSdk?.game?.removeSettingsChangeListener) {
      try {
        activeSdk.game.removeSettingsChangeListener(settingsListener);
      } catch {
        // Ignore.
      }
    }
    settingsListener = null;
  };

  return {
    get environment() {
      return environment;
    },
    get isActive() {
      return canUseModules();
    },
    storage,
    init,
    loadingStart: () => callGame('loadingStart'),
    loadingStop: () => callGame('loadingStop'),
    gameplayStart: () => callGame('gameplayStart'),
    gameplayStop: () => callGame('gameplayStop'),
    happytime: () => callGame('happytime'),
    hasAdblock,
    requestAd,
    dispose,
  };
}
