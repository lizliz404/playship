export type ContainerScene = 'feed' | 'detail';

export type Orientation = 'portrait' | 'landscape';

export interface SafeAreaRect {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly width: number;
  readonly height: number;
}

export interface SafeAreaSnapshot {
  readonly safeArea: SafeAreaRect;
  readonly avoidAreas: readonly SafeAreaRect[];
  readonly hasAvoidAreas: boolean;
}

export interface LifecycleState {
  readonly type: 'init' | 'show' | 'hide' | 'scene';
  readonly visible: boolean;
  readonly scene: ContainerScene | null;
  readonly showOptions?: Record<string, unknown>;
}

export type ArchiveFailure = {
  ok: false;
  code: number;
  message: string;
  logid?: string;
};

export type LoadResult =
  | ArchiveFailure
  | {
      ok: true;
      code: 0;
      exist: boolean;
      archive: string | null;
      updateTime: number | null;
      logid?: string;
    };

export type SaveResult =
  | ArchiveFailure
  | {
      ok: true;
      code: 0;
      updateTime: number | null;
      logid?: string;
    };

export interface DyGlobal {
  getSafeArea?(): SafeAreaSnapshot | null;
  onSafeAreaChange?(cb: (snapshot: SafeAreaSnapshot) => void): void;
  offSafeAreaChange?(cb: (snapshot: SafeAreaSnapshot) => void): void;
  watchSafeArea?(cb: (snapshot: SafeAreaSnapshot | null) => void): {
    readonly supportsChanges: boolean;
    unsubscribe(): void;
  };
  refreshSafeArea?(): SafeAreaSnapshot | null;
  onLifecycleChange?(cb: (state: LifecycleState) => void): void;
  offLifecycleChange?(cb?: (state: LifecycleState) => void): void;
  deferFeedReady?(): () => void;
  enterDetail?(): Promise<void>;
  reportFirstSceneReady?(costTimeMs: number): Promise<void>;
  loadArchive?(): Promise<LoadResult>;
  saveArchive?(archive: string): Promise<SaveResult>;
  vibrateShort?(options?: { success?: () => void; fail?: () => void }): void;
  loadFont?(path: string): string | null;
}

export interface CanvasRectLike {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface PointerEventLike {
  clientX: number;
  clientY: number;
}

export interface DouyinBridge {
  readonly available: boolean;
  readonly scene: ContainerScene | null;
  readonly visible: boolean;
  getSafeArea(): SafeAreaSnapshot | null;
  onSafeAreaChange(cb: (snapshot: SafeAreaSnapshot | null) => void): () => void;
  onLifecycleChange(cb: (state: LifecycleState) => void): () => void;
  deferFeedReady(): () => void;
  enterDetail(): Promise<boolean>;
  loadArchive<T = unknown>(fallbackKey?: string): Promise<T | null>;
  saveArchive(data: unknown, fallbackKey?: string): Promise<boolean>;
  vibrateShort(): void;
  destroy(): void;
}
