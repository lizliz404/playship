import type { ShareMime, ShareOutcome, SharePayload } from './types';

/**
 * Zero-backend cross-platform share transport.
 *
 * Hard-won platform rules encoded here:
 *  - iOS/WebKit: pass ONLY `{ files: [file] }`. Any `text`/`url` alongside files
 *    makes WhatsApp iOS drop the image and some targets drop everything but URL.
 *  - Android: pass files + title + text + url, omitting empty fields.
 *  - Desktop PNG: ClipboardItem write, then <a download> fallback.
 *  - Desktop GIF: <a download> (browsers reject image/gif ClipboardItem).
 *  - WeChat H5: never blob:, never download — return a JPEG/GIF data URL for a
 *    bare <img> long-press preview.
 *  - WeChat MiniGame: wx.showShareImageMenu via Canvas.toTempFilePath.
 *  - AbortError from the native sheet is a silent cancellation, never an error.
 */

export interface ShareEnv {
  userAgent: string;
  maxTouchPoints: number;
  coarsePointer: boolean;
  isSecureContext: boolean;
  hasShare: boolean;
  hasCanShare: boolean;
  hasClipboardWrite: boolean;
  hasClipboardItem: boolean;
  hasWxRuntime: boolean;
  isMiniGameHost: boolean;
  isIOS: boolean;
  isAndroid: boolean;
  isMobile: boolean;
  isWeChatH5: boolean;
  isWeChatMiniGame: boolean;
}

export interface ShareNavigator {
  share?: (data: ShareData) => Promise<void>;
  canShare?: (data?: ShareData) => boolean;
  clipboard?: { write?: (items: unknown[]) => Promise<void> };
}

export interface WeChatMiniGameLike {
  showShareImageMenu?: (options: {
    path: string;
    success?: () => void;
    fail?: (error: unknown) => void;
    complete?: () => void;
  }) => void;
  shareAppMessage?: (options: {
    title: string;
    imageUrl: string;
    success?: () => void;
    fail?: (error: unknown) => void;
    complete?: () => void;
  }) => void;
}

export interface WeChatCanvasLike {
  toTempFilePath: (options: {
    fileType?: 'png' | 'jpg';
    success: (result: { tempFilePath: string }) => void;
    fail?: (error: unknown) => void;
  }) => void;
}

export interface ShareTransportDeps {
  env: ShareEnv;
  nav: ShareNavigator;
  ClipboardItemCtor?: new (items: Record<string, Blob | Promise<Blob>>) => unknown;
  triggerDownload?: (blob: Blob, filename: string) => void;
  wx?: WeChatMiniGameLike;
  wxCanvas?: WeChatCanvasLike;
  miniGameTitle?: string;
}

export function detectShareEnv(overrides: Partial<ShareEnv> = {}): ShareEnv {
  const nav = typeof navigator !== 'undefined' ? navigator : undefined;
  const ua = overrides.userAgent ?? nav?.userAgent ?? '';
  const isMiniGameHost =
    overrides.isMiniGameHost ?? (typeof document === 'undefined' && typeof navigator === 'undefined');
  const hasWxRuntime =
    overrides.hasWxRuntime ?? typeof (globalThis as { wx?: unknown }).wx !== 'undefined';
  const isWeChatMiniGame = overrides.isWeChatMiniGame ?? (hasWxRuntime && isMiniGameHost);
  const isIOS =
    overrides.isIOS ??
    (/iPad|iPhone|iPod/i.test(ua) ||
      (nav?.platform === 'MacIntel' && (nav?.maxTouchPoints ?? 0) > 1));
  const isAndroid = overrides.isAndroid ?? /Android/i.test(ua);
  const coarsePointer =
    overrides.coarsePointer ??
    (typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(pointer: coarse)').matches);
  const maxTouchPoints = overrides.maxTouchPoints ?? nav?.maxTouchPoints ?? 0;

  return {
    userAgent: ua,
    maxTouchPoints,
    coarsePointer,
    isSecureContext:
      overrides.isSecureContext ??
      (typeof window !== 'undefined' ? window.isSecureContext !== false : true),
    hasShare: overrides.hasShare ?? typeof nav?.share === 'function',
    hasCanShare: overrides.hasCanShare ?? typeof nav?.canShare === 'function',
    hasClipboardWrite:
      overrides.hasClipboardWrite ?? typeof nav?.clipboard?.write === 'function',
    hasClipboardItem:
      overrides.hasClipboardItem ?? typeof ClipboardItem !== 'undefined',
    hasWxRuntime,
    isMiniGameHost,
    isIOS,
    isAndroid,
    isMobile: overrides.isMobile ?? (isIOS || isAndroid || coarsePointer || maxTouchPoints > 0),
    isWeChatH5:
      overrides.isWeChatH5 ?? (/MicroMessenger/i.test(ua) && !isWeChatMiniGame),
    isWeChatMiniGame,
  };
}

export function isAbortError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const value = error as { name?: string; code?: number; message?: string };
  return (
    value.name === 'AbortError' ||
    value.code === 20 ||
    (typeof value.message === 'string' && /abort/i.test(value.message))
  );
}

function buildAndroidShareData(payload: SharePayload): ShareData {
  const data: ShareData = { files: [payload.file] };
  if (payload.title.trim()) data.title = payload.title;
  if (payload.text.trim()) data.text = payload.text;
  if (payload.url.trim()) data.url = payload.url;
  return data;
}

function previewOutcome(payload: SharePayload, reason: string): ShareOutcome {
  if (payload.dataUrl) {
    return { kind: 'preview-fallback', dataUrl: payload.dataUrl, mime: payload.mime, reason };
  }
  return { kind: 'preview-fallback', mime: payload.mime, reason };
}

function downloadPayload(payload: SharePayload, deps: ShareTransportDeps): ShareOutcome {
  if (!deps.triggerDownload) {
    return previewOutcome(payload, 'download-unavailable');
  }
  deps.triggerDownload(payload.blob, payload.filename);
  return { kind: 'downloaded', filename: payload.filename, mime: payload.mime };
}

async function shareViaWeChatMiniGame(
  payload: SharePayload,
  deps: ShareTransportDeps
): Promise<ShareOutcome> {
  const wx = deps.wx;
  const canvas = deps.wxCanvas;
  if (!wx || !canvas) return previewOutcome(payload, 'wx-unavailable');

  const tempPath = await new Promise<string | null>((resolve) => {
    canvas.toTempFilePath({
      fileType: payload.mime === 'image/gif' ? 'png' : 'png',
      success: (result) => resolve(result.tempFilePath),
      fail: () => resolve(null),
    });
  });
  if (!tempPath) return previewOutcome(payload, 'wx-temp-file-failed');

  return new Promise<ShareOutcome>((resolve) => {
    const fallbackToAppMessage = (): void => {
      if (!wx.shareAppMessage) {
        resolve(previewOutcome(payload, 'wx-menu-failed'));
        return;
      }
      wx.shareAppMessage({
        title: deps.miniGameTitle ?? payload.title,
        imageUrl: tempPath,
        success: () => resolve({ kind: 'mini-game-shared' }),
        fail: () => resolve(previewOutcome(payload, 'wx-app-message-failed')),
      });
    };

    if (!wx.showShareImageMenu) {
      fallbackToAppMessage();
      return;
    }
    wx.showShareImageMenu({
      path: tempPath,
      success: () => resolve({ kind: 'mini-game-shared' }),
      fail: () => fallbackToAppMessage(),
    });
  });
}

/**
 * Route one pre-baked payload. `navigator.share()` / `clipboard.write()` are
 * invoked before the first `await` inside the function body, preserving the
 * transient user activation Safari requires.
 */
export async function sharePayload(
  payload: SharePayload,
  deps: ShareTransportDeps
): Promise<ShareOutcome> {
  const { env, nav } = deps;

  if (env.isWeChatMiniGame && env.hasWxRuntime) {
    return shareViaWeChatMiniGame(payload, deps);
  }

  if (env.isWeChatH5) {
    if (!payload.dataUrl) return previewOutcome(payload, 'wechat-data-url-missing');
    return { kind: 'wechat-preview', dataUrl: payload.dataUrl, mime: payload.mime };
  }

  const canShareFiles =
    env.isMobile &&
    env.hasShare &&
    typeof nav.share === 'function' &&
    (!env.hasCanShare || (typeof nav.canShare === 'function' && nav.canShare({ files: [payload.file] })));

  if (canShareFiles) {
    try {
      // Synchronous native call — no awaits before this point.
      const sharePromise = env.isIOS
        ? nav.share!({ files: [payload.file] })
        : nav.share!(buildAndroidShareData(payload));
      await sharePromise;
      return { kind: 'shared' };
    } catch (error) {
      if (isAbortError(error)) return { kind: 'cancelled' };
      return previewOutcome(payload, 'native-share-failed');
    }
  }

  if (payload.mime === 'image/png' && env.hasClipboardWrite && env.hasClipboardItem) {
    if (deps.ClipboardItemCtor && nav.clipboard?.write) {
      try {
        const item = new deps.ClipboardItemCtor({ 'image/png': payload.blob });
        // Synchronous ClipboardItem construction + write call.
        const writePromise = nav.clipboard.write([item]);
        await writePromise;
        return { kind: 'copied-image' };
      } catch {
        // Permission denied / insecure context → silent download fallback.
      }
    }
  }

  return downloadPayload(payload, deps);
}

export function isShareMimeSupported(mime: ShareMime): boolean {
  return mime === 'image/png' || mime === 'image/gif';
}
