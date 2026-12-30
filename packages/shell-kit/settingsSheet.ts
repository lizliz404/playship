/**
 * Minimalist AAA Settings Drawer (Music/SFX, Lang, Speed/Quality, Restart, Return to Title).
 * Zero external dependencies, storage-backed, pure model testable in Node.
 */

export type ShellLang = 'zh-CN' | 'en';
export type ShellSpeed = 'normal' | 'fast';
export type ShellQuality = 'auto' | 'low';

export interface ShellSettingsState {
  musicEnabled: boolean;
  sfxEnabled: boolean;
  lang: ShellLang;
  speed: ShellSpeed;
  quality: ShellQuality;
}

export interface ShellSettingsStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const DEFAULT_SETTINGS_STATE: ShellSettingsState = {
  musicEnabled: true,
  sfxEnabled: true,
  lang: 'zh-CN',
  speed: 'normal',
  quality: 'auto',
};

export const SETTINGS_LABELS = {
  'zh-CN': {
    title: '设置',
    music: '音乐',
    sfx: '音效',
    lang: '语言',
    speed: '速度',
    quality: '画质',
    on: '开',
    off: '关',
    normal: '标准',
    fast: '加速',
    auto: '自动',
    low: '省电',
    restart: '重新开始',
    returnTitle: '返回标题',
    close: '关闭',
  },
  en: {
    title: 'Settings',
    music: 'Music',
    sfx: 'SFX',
    lang: 'Language',
    speed: 'Speed',
    quality: 'Quality',
    on: 'On',
    off: 'Off',
    normal: '1×',
    fast: '2×',
    auto: 'Auto',
    low: 'Lite',
    restart: 'Restart',
    returnTitle: 'Title',
    close: 'Close',
  },
} as const;

export interface CreateSettingsModelOptions {
  storage?: ShellSettingsStorage;
  storageKey?: string;
}

export interface SettingsModel {
  getState(): ShellSettingsState;
  update(patch: Partial<ShellSettingsState>): ShellSettingsState;
  toggleMusic(): ShellSettingsState;
  toggleSfx(): ShellSettingsState;
  setLang(lang: ShellLang): ShellSettingsState;
  setSpeed(speed: ShellSpeed): ShellSettingsState;
  setQuality(quality: ShellQuality): ShellSettingsState;
  subscribe(listener: (state: ShellSettingsState) => void): () => void;
}

function normalizeState(raw: Partial<ShellSettingsState> | null | undefined, fallback: ShellSettingsState): ShellSettingsState {
  return {
    musicEnabled: typeof raw?.musicEnabled === 'boolean' ? raw.musicEnabled : fallback.musicEnabled,
    sfxEnabled: typeof raw?.sfxEnabled === 'boolean' ? raw.sfxEnabled : fallback.sfxEnabled,
    lang: raw?.lang === 'en' || raw?.lang === 'zh-CN' ? raw.lang : fallback.lang,
    speed: raw?.speed === 'fast' || raw?.speed === 'normal' ? raw.speed : fallback.speed,
    quality: raw?.quality === 'low' || raw?.quality === 'auto' ? raw.quality : fallback.quality,
  };
}

/**
 * Pure reactive settings model with optional JSON persistence.
 */
export function createSettingsModel(
  initial: Partial<ShellSettingsState> = {},
  options: CreateSettingsModelOptions = {},
): SettingsModel {
  const storageKey = options.storageKey ?? 'studio_shell_settings_v1';
  const base = normalizeState(initial, DEFAULT_SETTINGS_STATE);
  let state: ShellSettingsState = base;

  if (options.storage) {
    try {
      const saved = options.storage.getItem(storageKey);
      if (saved) {
        state = normalizeState(JSON.parse(saved) as Partial<ShellSettingsState>, base);
      }
    } catch {
      state = base;
    }
  }

  const listeners = new Set<(s: ShellSettingsState) => void>();

  const persistAndNotify = () => {
    if (options.storage) {
      try {
        options.storage.setItem(storageKey, JSON.stringify(state));
      } catch {
        // Ignore storage errors inside restricted sandboxes.
      }
    }
    const snap = { ...state };
    for (const cb of listeners) cb(snap);
    return snap;
  };

  const update = (patch: Partial<ShellSettingsState>) => {
    state = normalizeState({ ...state, ...patch }, state);
    return persistAndNotify();
  };

  return {
    getState: () => ({ ...state }),
    update,
    toggleMusic: () => update({ musicEnabled: !state.musicEnabled }),
    toggleSfx: () => update({ sfxEnabled: !state.sfxEnabled }),
    setLang: (lang) => update({ lang }),
    setSpeed: (speed) => update({ speed }),
    setQuality: (quality) => update({ quality }),
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export interface MountSettingsSheetOptions {
  model: SettingsModel;
  container?: HTMLElement;
  showSpeed?: boolean;
  showQuality?: boolean;
  onRestart?: () => void;
  onReturnToTitle?: () => void;
  onClose?: () => void;
}

export interface SettingsSheetController {
  open(): void;
  close(): void;
  toggle(): void;
  isOpen(): boolean;
  destroy(): void;
}

function makeSegmented<T extends string>(
  options: Array<{ value: T; label: string }>,
  current: T,
  onPick: (value: T) => void,
): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'sk-seg';
  for (const opt of options) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = opt.label;
    btn.setAttribute('aria-pressed', String(opt.value === current));
    btn.addEventListener('click', () => onPick(opt.value));
    wrap.appendChild(btn);
  }
  return wrap;
}

/**
 * Mount an accessible minimalist AAA settings drawer bound to a SettingsModel.
 * Safe no-op in non-DOM environments.
 */
export function mountSettingsSheet(options: MountSettingsSheetOptions): SettingsSheetController {
  let openState = false;
  if (typeof document === 'undefined') {
    return {
      open: () => { openState = true; },
      close: () => { openState = false; },
      toggle: () => { openState = !openState; },
      isOpen: () => openState,
      destroy: () => { openState = false; },
    };
  }

  const backdrop = document.createElement('div');
  backdrop.className = 'sk-sheet-backdrop';
  backdrop.dataset.open = 'false';

  const sheet = document.createElement('div');
  sheet.className = 'sk-sheet';
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-modal', 'true');
  backdrop.appendChild(sheet);

  const render = (state: ShellSettingsState) => {
    const t = SETTINGS_LABELS[state.lang];
    sheet.setAttribute('aria-label', t.title);
    sheet.replaceChildren();

    const header = document.createElement('div');
    header.className = 'sk-sheet__header';
    const title = document.createElement('h2');
    title.className = 'sk-sheet__title';
    title.textContent = t.title;
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'sk-sheet__close';
    closeBtn.setAttribute('aria-label', t.close);
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', () => close());
    header.append(title, closeBtn);
    sheet.appendChild(header);

    const addRow = (labelText: string, control: HTMLElement) => {
      const row = document.createElement('div');
      row.className = 'sk-sheet__row';
      const label = document.createElement('span');
      label.className = 'sk-sheet__label';
      label.textContent = labelText;
      row.append(label, control);
      sheet.appendChild(row);
    };

    addRow(
      t.music,
      makeSegmented(
        [{ value: 'on', label: t.on }, { value: 'off', label: t.off }],
        state.musicEnabled ? 'on' : 'off',
        (v) => options.model.update({ musicEnabled: v === 'on' }),
      ),
    );
    addRow(
      t.sfx,
      makeSegmented(
        [{ value: 'on', label: t.on }, { value: 'off', label: t.off }],
        state.sfxEnabled ? 'on' : 'off',
        (v) => options.model.update({ sfxEnabled: v === 'on' }),
      ),
    );
    addRow(
      t.lang,
      makeSegmented<ShellLang>(
        [{ value: 'zh-CN', label: '中文' }, { value: 'en', label: 'EN' }],
        state.lang,
        (v) => options.model.setLang(v),
      ),
    );

    if (options.showSpeed !== false) {
      addRow(
        t.speed,
        makeSegmented<ShellSpeed>(
          [{ value: 'normal', label: t.normal }, { value: 'fast', label: t.fast }],
          state.speed,
          (v) => options.model.setSpeed(v),
        ),
      );
    }

    if (options.showQuality !== false) {
      addRow(
        t.quality,
        makeSegmented<ShellQuality>(
          [{ value: 'auto', label: t.auto }, { value: 'low', label: t.low }],
          state.quality,
          (v) => options.model.setQuality(v),
        ),
      );
    }

    if (options.onRestart || options.onReturnToTitle) {
      const divider = document.createElement('div');
      divider.className = 'sk-sheet__divider';
      sheet.appendChild(divider);

      const actions = document.createElement('div');
      actions.className = 'sk-sheet__actions';
      if (options.onRestart) {
        const restartBtn = document.createElement('button');
        restartBtn.type = 'button';
        restartBtn.className = 'sk-btn sk-btn--accent';
        restartBtn.textContent = t.restart;
        restartBtn.addEventListener('click', () => {
          close();
          options.onRestart?.();
        });
        actions.appendChild(restartBtn);
      }
      if (options.onReturnToTitle) {
        const titleBtn = document.createElement('button');
        titleBtn.type = 'button';
        titleBtn.className = 'sk-btn';
        titleBtn.textContent = t.returnTitle;
        titleBtn.addEventListener('click', () => {
          close();
          options.onReturnToTitle?.();
        });
        actions.appendChild(titleBtn);
      }
      sheet.appendChild(actions);
    }
  };

  const open = () => {
    openState = true;
    backdrop.dataset.open = 'true';
  };
  const close = () => {
    if (!openState) return;
    openState = false;
    backdrop.dataset.open = 'false';
    options.onClose?.();
  };

  const onBackdropClick = (e: MouseEvent) => {
    if (e.target === backdrop) close();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (openState && e.key === 'Escape') close();
  };

  backdrop.addEventListener('click', onBackdropClick);
  window.addEventListener('keydown', onKeyDown);
  const unsub = options.model.subscribe(render);

  render(options.model.getState());
  (options.container || document.body).appendChild(backdrop);

  return {
    open,
    close,
    toggle: () => (openState ? close() : open()),
    isOpen: () => openState,
    destroy() {
      unsub();
      backdrop.removeEventListener('click', onBackdropClick);
      window.removeEventListener('keydown', onKeyDown);
      backdrop.remove();
    },
  };
}
