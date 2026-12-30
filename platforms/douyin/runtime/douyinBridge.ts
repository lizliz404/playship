import type {
  CanvasRectLike,
  ContainerScene,
  DouyinBridge,
  DyGlobal,
  LifecycleState,
  PointerEventLike,
  SafeAreaRect,
  SafeAreaSnapshot,
} from './types.ts';

const DEFAULT_ARCHIVE_KEY = 'playship:dy:archive';
const MAX_ARCHIVE_BYTES = 500 * 1024;

function getDyGlobal(): DyGlobal | null {
  if (typeof globalThis === 'undefined') return null;
  const g = globalThis as unknown as { dy?: DyGlobal; window?: { dy?: DyGlobal } };
  if (g.dy && typeof g.dy === 'object') return g.dy;
  if (g.window?.dy && typeof g.window.dy === 'object') return g.window.dy;
  return null;
}

/**
 * Convert standard PointerEvent clientX/Y into normalized [0..1] canvas coordinates.
 * Never reads non-standard `event.canvasX/Y` (blocked by Douyin `api.runtime-filtered` rule).
 */
export function pointerToCanvasUV(
  event: PointerEventLike,
  canvas: { getBoundingClientRect(): CanvasRectLike },
): { x: number; y: number } | null {
  const rect = canvas.getBoundingClientRect();
  if (
    rect.width > 0 &&
    rect.height > 0 &&
    Number.isFinite(event.clientX) &&
    Number.isFinite(event.clientY)
  ) {
    return {
      x: (event.clientX - rect.left) / rect.width,
      y: (event.clientY - rect.top) / rect.height,
    };
  }
  return null;
}

/**
 * Compute centered symmetric safe width at a given vertical band [yTop, yBottom].
 * Formula: 2 * min(cx - effectiveLeft, effectiveRight - cx)
 */
export function computeSymmetricSafeWidth(
  snapshot: SafeAreaSnapshot,
  yTop: number,
  yBottom: number,
  gap = 8,
): number {
  const { safeArea, avoidAreas } = snapshot;
  const cx = (safeArea.left + safeArea.right) / 2;
  let sL = safeArea.left;
  let sR = safeArea.right;

  for (const area of avoidAreas) {
    const overlapsY = area.bottom > yTop && area.top < yBottom;
    if (!overlapsY) continue;
    if (area.left <= cx && area.right >= cx) return 0;
    if (area.right <= cx) sL = Math.max(sL, area.right + gap);
    else if (area.left >= cx) sR = Math.min(sR, area.left - gap);
  }

  return Math.max(0, 2 * Math.min(cx - sL, sR - cx));
}

/**
 * Full-screen gameplay tap/drag hit-test against raw safeArea excluding avoidAreas.
 * Preserves the full unobstructed canvas without symmetric cropping.
 */
export function isPointInteractive(
  x: number,
  y: number,
  snapshot: SafeAreaSnapshot | null,
): boolean {
  if (!snapshot) return true;
  const s: SafeAreaRect = snapshot.safeArea;
  if (x < s.left || x > s.right || y < s.top || y > s.bottom) return false;
  for (const area of snapshot.avoidAreas) {
    if (x >= area.left && x <= area.right && y >= area.top && y <= area.bottom) {
      return false;
    }
  }
  return true;
}

function readLocal(memory: Map<string, string>, key: string): string | null {
  try {
    if (typeof localStorage !== 'undefined') return localStorage.getItem(key);
  } catch {
    // ignore storage errors in restricted webviews
  }
  return memory.get(key) ?? null;
}

function writeLocal(memory: Map<string, string>, key: string, value: string): void {
  memory.set(key, value);
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(key, value);
  } catch {
    // ignore storage errors in restricted webviews
  }
}

export function createDouyinBridge(options?: { dy?: DyGlobal | null; archiveKey?: string }): DouyinBridge {
  const injectedDy = options?.dy;
  const getSdk = (): DyGlobal | null => (injectedDy !== undefined ? injectedDy : getDyGlobal());
  const defaultKey = options?.archiveKey ?? DEFAULT_ARCHIVE_KEY;
  const memory = new Map<string, string>();

  let currentScene: ContainerScene | null = null;
  let currentVisible = true;
  let feedReadyDispatched = false;
  const safeListeners = new Set<(snapshot: SafeAreaSnapshot | null) => void>();
  const lifecycleListeners = new Set<(state: LifecycleState) => void>();

  const handleSafeChange = (snap: SafeAreaSnapshot | null) => {
    for (const cb of safeListeners) cb(snap);
  };

  const handleLifecycle = (state: LifecycleState) => {
    currentScene = state.scene;
    currentVisible = state.visible;
    for (const cb of lifecycleListeners) cb(state);
  };

  const sdk = getSdk();
  let safeUnsub: (() => void) | null = null;
  if (sdk?.watchSafeArea) {
    const sub = sdk.watchSafeArea(handleSafeChange);
    safeUnsub = () => sub.unsubscribe();
  } else if (sdk?.onSafeAreaChange) {
    sdk.onSafeAreaChange(handleSafeChange);
    safeUnsub = () => sdk.offSafeAreaChange?.(handleSafeChange);
  }

  if (sdk?.onLifecycleChange) {
    sdk.onLifecycleChange(handleLifecycle);
  }

  return {
    get available() {
      return getSdk() !== null;
    },
    get scene() {
      return currentScene;
    },
    get visible() {
      return currentVisible;
    },
    getSafeArea() {
      const active = getSdk();
      if (active?.getSafeArea) return active.getSafeArea();
      return null;
    },
    onSafeAreaChange(cb) {
      safeListeners.add(cb);
      cb(this.getSafeArea());
      return () => {
        safeListeners.delete(cb);
      };
    },
    onLifecycleChange(cb) {
      lifecycleListeners.add(cb);
      cb({ type: 'init', visible: currentVisible, scene: currentScene });
      return () => {
        lifecycleListeners.delete(cb);
      };
    },
    deferFeedReady() {
      const active = getSdk();
      const sdkDone = active?.deferFeedReady ? active.deferFeedReady() : null;
      return () => {
        if (feedReadyDispatched) return;
        feedReadyDispatched = true;
        sdkDone?.();
      };
    },
    async enterDetail() {
      const active = getSdk();
      if (!active?.enterDetail) return false;
      try {
        await active.enterDetail();
        return true;
      } catch {
        return false;
      }
    },
    async loadArchive<T = unknown>(fallbackKey = defaultKey): Promise<T | null> {
      const active = getSdk();
      if (active?.loadArchive) {
        try {
          const res = await active.loadArchive();
          if (res.ok && res.exist && res.archive) {
            writeLocal(memory, fallbackKey, res.archive);
            return JSON.parse(res.archive) as T;
          }
        } catch {
          // fall through to local cache
        }
      }
      const raw = readLocal(memory, fallbackKey);
      if (!raw) return null;
      try {
        return JSON.parse(raw) as T;
      } catch {
        return null;
      }
    },
    async saveArchive(data: unknown, fallbackKey = defaultKey): Promise<boolean> {
      const serialized = JSON.stringify(data);
      if (new TextEncoder().encode(serialized).byteLength > MAX_ARCHIVE_BYTES) {
        return false;
      }
      writeLocal(memory, fallbackKey, serialized);
      const active = getSdk();
      if (!active?.saveArchive) return true;
      try {
        const res = await active.saveArchive(serialized);
        return Boolean(res.ok);
      } catch {
        return false;
      }
    },
    vibrateShort() {
      const active = getSdk();
      try {
        active?.vibrateShort?.();
      } catch {
        // unsupported on desktop simulators
      }
    },
    destroy() {
      safeUnsub?.();
      const active = getSdk();
      active?.offLifecycleChange?.(handleLifecycle);
      safeListeners.clear();
      lifecycleListeners.clear();
    },
  };
}
