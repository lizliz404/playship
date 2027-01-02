/**
 * t=0ms Themed Boot Curtain & Kinetic Intro Hero framing primitives.
 *
 * Pure state/spec builders work cleanly in Node tests (zero DOM dependency).
 * DOM controllers safely bind to browser `document` when mounted.
 */

export type BootCurtainPhase = 'loading' | 'revealing' | 'dismissed';

export interface ShellTheme {
  bg: string;
  accent: string;
  accent2?: string;
  text?: string;
  accentInk?: string;
}

export interface BootCurtainOptions {
  title: string;
  tagline?: string;
  theme?: ShellTheme;
  /** Minimum visible ms to avoid sub-frame flash (default: 180ms). */
  minDisplayMs?: number;
  /** CSS reveal fade/zoom duration (default: 420ms). */
  revealDurationMs?: number;
  now?: () => number;
}

export interface BootCurtainSnapshot {
  phase: BootCurtainPhase;
  progress: number;
  elapsedMs: number;
  readyRequested: boolean;
}

export interface BootCurtainModel {
  setProgress(value: number): BootCurtainSnapshot;
  requestReveal(): { waitMs: number; snapshot: BootCurtainSnapshot };
  markRevealing(): BootCurtainSnapshot;
  markDismissed(): BootCurtainSnapshot;
  getState(): BootCurtainSnapshot;
}

export interface BootCurtainController {
  setProgress(value: number): void;
  reveal(): Promise<void>;
  getState(): BootCurtainSnapshot;
  destroy(): void;
}

function clamp01(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(1, n));
}

/**
 * Pure monotonic boot curtain state machine.
 */
export function createBootCurtainModel(options: BootCurtainOptions): BootCurtainModel {
  const minDisplayMs = Math.max(0, options.minDisplayMs ?? 180);
  const now = options.now ?? (() => Date.now());
  const startAt = now();

  let phase: BootCurtainPhase = 'loading';
  let progress = 0.08;
  let readyRequested = false;

  const snap = (): BootCurtainSnapshot => ({
    phase,
    progress,
    elapsedMs: Math.max(0, now() - startAt),
    readyRequested,
  });

  return {
    setProgress(value: number) {
      // Monotonic while loading so the bar never jumps backward.
      const clamped = clamp01(value);
      if (phase === 'loading' && clamped > progress) {
        progress = clamped;
      }
      return snap();
    },
    requestReveal() {
      readyRequested = true;
      progress = 1;
      const elapsed = Math.max(0, now() - startAt);
      const waitMs = phase === 'loading' ? Math.max(0, minDisplayMs - elapsed) : 0;
      return { waitMs, snapshot: snap() };
    },
    markRevealing() {
      if (phase === 'loading') {
        progress = 1;
        phase = 'revealing';
      }
      return snap();
    },
    markDismissed() {
      progress = 1;
      phase = 'dismissed';
      return snap();
    },
    getState: snap,
  };
}

/**
 * Mount a t=0ms themed boot curtain to `document.body` (or custom container).
 * Safe no-op in non-DOM environments.
 */
export function mountBootCurtain(
  options: BootCurtainOptions & { container?: HTMLElement },
): BootCurtainController {
  const model = createBootCurtainModel(options);
  const revealDurationMs = Math.max(0, options.revealDurationMs ?? 420);

  if (typeof document === 'undefined') {
    return {
      setProgress: (v) => { model.setProgress(v); },
      reveal: async () => { model.markDismissed(); },
      getState: () => model.getState(),
      destroy: () => { model.markDismissed(); },
    };
  }

  const root = document.createElement('div');
  root.className = 'sk-curtain';
  root.setAttribute('role', 'status');
  root.setAttribute('aria-live', 'polite');
  root.dataset.phase = 'loading';

  if (options.theme) {
    root.style.setProperty('--sk-bg', options.theme.bg);
    root.style.setProperty('--sk-accent', options.theme.accent);
    if (options.theme.accent2) root.style.setProperty('--sk-accent-2', options.theme.accent2);
    if (options.theme.text) root.style.setProperty('--sk-text', options.theme.text);
    if (options.theme.accentInk) root.style.setProperty('--sk-accent-ink', options.theme.accentInk);
  }

  const inner = document.createElement('div');
  inner.className = 'sk-curtain__inner';

  const mark = document.createElement('div');
  mark.className = 'sk-curtain__mark';
  mark.textContent = options.title;
  inner.appendChild(mark);

  if (options.tagline) {
    const tag = document.createElement('p');
    tag.className = 'sk-curtain__tagline';
    tag.textContent = options.tagline;
    inner.appendChild(tag);
  }

  const rail = document.createElement('div');
  rail.className = 'sk-curtain__rail';
  const fill = document.createElement('div');
  fill.className = 'sk-curtain__fill';
  fill.style.setProperty('--sk-progress', String(model.getState().progress));
  rail.appendChild(fill);
  inner.appendChild(rail);

  root.appendChild(inner);
  (options.container || document.body).appendChild(root);

  let waitTimer: ReturnType<typeof setTimeout> | null = null;
  let removeTimer: ReturnType<typeof setTimeout> | null = null;
  let revealPromise: Promise<void> | null = null;

  const clearTimers = () => {
    if (waitTimer !== null) {
      clearTimeout(waitTimer);
      waitTimer = null;
    }
    if (removeTimer !== null) {
      clearTimeout(removeTimer);
      removeTimer = null;
    }
  };

  return {
    setProgress(value: number) {
      const s = model.setProgress(value);
      fill.style.setProperty('--sk-progress', String(s.progress));
    },
    reveal(): Promise<void> {
      if (revealPromise) return revealPromise;
      const { waitMs } = model.requestReveal();
      fill.style.setProperty('--sk-progress', '1');
      revealPromise = new Promise<void>((resolve) => {
        const startFade = () => {
          model.markRevealing();
          root.dataset.phase = 'revealing';
          removeTimer = setTimeout(() => {
            model.markDismissed();
            root.dataset.phase = 'dismissed';
            root.remove();
            resolve();
          }, revealDurationMs);
        };
        if (waitMs > 0) waitTimer = setTimeout(startFade, waitMs);
        else startFade();
      });
      return revealPromise;
    },
    getState: () => model.getState(),
    destroy() {
      clearTimers();
      model.markDismissed();
      root.remove();
    },
  };
}

/* -------------------------------------------------------------------------- */
/* Kinetic Title / CTA Hero Primitives (Zero Wall-of-Text Guardrail)          */
/* -------------------------------------------------------------------------- */

export interface IntroHeroOptions {
  title: string;
  ctaLabel: string;
  eyebrow?: string;
  hook?: string;
  microHint?: string;
  minCtaHeightPx?: number;
  onStart?: () => void;
}

export interface IntroHeroSpec {
  title: string;
  ctaLabel: string;
  eyebrow?: string;
  hook?: string;
  microHint?: string;
  minCtaHeightPx: number;
  warnings: string[];
}

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  // Ignore standalone punctuation/arrows like "->" or "·"; count real words + CJK density.
  const latinWords = (trimmed.match(/[a-zA-Z0-9]+(?:['-][a-zA-Z0-9]+)*/g) || []).length;
  const cjkChars = (trimmed.match(/[\u4e00-\u9fff]/g) || []).length;
  return Math.max(latinWords, Math.ceil(cjkChars / 2));
}

/**
 * Validates and builds a kinetic intro hero spec aligned with Playship's Intro bar:
 * eye-catching focal hierarchy, live-canvas-behind-glass, zero wall-of-text.
 */
export function buildIntroHeroSpec(options: IntroHeroOptions): IntroHeroSpec {
  const warnings: string[] = [];
  const title = options.title.trim();
  const ctaLabel = options.ctaLabel.trim();
  const eyebrow = options.eyebrow?.trim() || undefined;
  const hook = options.hook?.trim() || undefined;
  const microHint = options.microHint?.trim() || undefined;
  const minCtaHeightPx = Math.max(48, options.minCtaHeightPx ?? 54);

  if (!title) warnings.push('title is empty');
  if (!ctaLabel) warnings.push('ctaLabel is empty');
  if (eyebrow && countWords(eyebrow) > 4) {
    warnings.push('eyebrow exceeds 4 words — keep it punchy');
  }
  if (hook && countWords(hook) > 10) {
    warnings.push('hook exceeds 10 words — avoid wall-of-text on intro');
  }
  if (ctaLabel && countWords(ctaLabel) > 4) {
    warnings.push('ctaLabel exceeds 4 words — use a crisp verb CTA');
  }

  return { title, ctaLabel, eyebrow, hook, microHint, minCtaHeightPx, warnings };
}

export interface IntroHeroController {
  readonly spec: IntroHeroSpec;
  setVisible(visible: boolean): void;
  destroy(): void;
}

/**
 * Mount a live-canvas-behind-glass kinetic title/CTA hero overlay.
 */
export function mountIntroHero(
  options: IntroHeroOptions & { container?: HTMLElement },
): IntroHeroController {
  const spec = buildIntroHeroSpec(options);
  if (typeof document === 'undefined') {
    return {
      spec,
      setVisible: () => {},
      destroy: () => {},
    };
  }

  const root = document.createElement('section');
  root.className = 'sk-hero';
  root.setAttribute('aria-label', spec.title);

  const top = document.createElement('div');
  top.className = 'sk-hero__top';
  if (spec.eyebrow) {
    const eyebrow = document.createElement('span');
    eyebrow.className = 'sk-hero__eyebrow';
    eyebrow.textContent = spec.eyebrow;
    top.appendChild(eyebrow);
  }
  const titleEl = document.createElement('h1');
  titleEl.className = 'sk-hero__title';
  titleEl.textContent = spec.title;
  top.appendChild(titleEl);
  if (spec.hook) {
    const hook = document.createElement('p');
    hook.className = 'sk-hero__hook';
    hook.textContent = spec.hook;
    top.appendChild(hook);
  }

  const bottom = document.createElement('div');
  bottom.className = 'sk-hero__bottom';
  const cta = document.createElement('button');
  cta.type = 'button';
  cta.className = 'sk-cta';
  cta.style.minHeight = `${spec.minCtaHeightPx}px`;
  cta.textContent = spec.ctaLabel;
  const onClick = () => options.onStart?.();
  cta.addEventListener('click', onClick);
  bottom.appendChild(cta);

  if (spec.microHint) {
    const micro = document.createElement('span');
    micro.className = 'sk-hero__micro';
    micro.textContent = spec.microHint;
    bottom.appendChild(micro);
  }

  root.appendChild(top);
  root.appendChild(bottom);
  (options.container || document.body).appendChild(root);

  return {
    spec,
    setVisible(visible: boolean) {
      root.style.display = visible ? '' : 'none';
    },
    destroy() {
      cta.removeEventListener('click', onClick);
      root.remove();
    },
  };
}
