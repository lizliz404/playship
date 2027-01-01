/**
 * Minimal typed subset matching vendor/crazygames-sdk-v3.d.ts.
 * Kept runtime-safe and zero-dependency so games build even without global d.ts inclusion.
 */
export type CrazyGamesEnvironment = 'crazygames' | 'local' | 'disabled' | 'uninitialized';

export type CrazyGamesAdType = 'midgame' | 'rewarded';

export type CrazyGamesAdErrorCode =
  | 'adsDisabled'
  | 'unfilled'
  | 'adblock'
  | 'adCooldown'
  | 'other';

export interface CrazyGamesAdError {
  code: CrazyGamesAdErrorCode;
  message: string;
}

export interface CrazyGamesAdCallbacks {
  adStarted: () => void;
  adError: (error: CrazyGamesAdError) => void;
  adFinished: () => void;
}

export interface CrazyGamesSdkGlobal {
  init(): Promise<void>;
  readonly environment: CrazyGamesEnvironment;
  readonly ad?: {
    requestAd(adType: CrazyGamesAdType, callbacks: CrazyGamesAdCallbacks): void;
    hasAdblock(): Promise<boolean>;
  };
  readonly banner?: {
    requestBanner(opts: { id: string; width: number; height: number }): Promise<void>;
    requestResponsiveBanner(containerId: string): Promise<void>;
    clearBanner(containerId: string): void;
    clearAllBanners(): void;
  };
  readonly game?: {
    readonly settings?: { disableChat?: boolean; muteAudio?: boolean };
    loadingStart?(): void;
    loadingStop?(): void;
    gameplayStart?(): void;
    gameplayStop?(): void;
    happytime?(): void;
    addSettingsChangeListener?(cb: (settings: { disableChat?: boolean; muteAudio?: boolean }) => void): void;
    removeSettingsChangeListener?(cb: (settings: { disableChat?: boolean; muteAudio?: boolean }) => void): void;
  };
  readonly data?: {
    clear(): void;
    getItem(key: string): string | null;
    removeItem(key: string): void;
    setItem(key: string, value: string): void;
  };
}

export interface CrazyGamesAdResult {
  shown: boolean;
  rewarded: boolean;
  errorCode?: CrazyGamesAdErrorCode | 'sdkUnavailable' | 'disabledEnvironment';
  message?: string;
}

export interface CrazyGamesBridge {
  readonly environment: CrazyGamesEnvironment;
  readonly isActive: boolean;
  readonly storage: {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
    removeItem(key: string): void;
  };
  init(): Promise<CrazyGamesEnvironment>;
  loadingStart(): void;
  loadingStop(): void;
  gameplayStart(): void;
  gameplayStop(): void;
  happytime(): void;
  hasAdblock(): Promise<boolean>;
  requestAd(
    adType: CrazyGamesAdType,
    hooks?: {
      onPause?: (paused: boolean) => void;
      onMute?: (muted: boolean) => void;
    },
  ): Promise<CrazyGamesAdResult>;
  dispose(): void;
}
