/**
 * coach-kit — Lightweight, wordless-first, telemetry-native micro-coaching engine.
 *
 * Pure TypeScript core (zero DOM, zero dependencies) plus an optional DOM overlay
 * adapter. Designed to bridge `shell-kit` (opening screen) and `gesture-kit`
 * (modality-adaptive gesture icon) with:
 *   1. Four minimal verbs: `action` | `note` | `point` | `read`
 *   2. Default soft-locking (`acceptAction`) instead of rigid single-cell lockouts
 *   3. Generalized state-drift rollback (`revalidate() => 'ok' | 'advance' | 'rollback'`)
 *   4. Accidental-tap grace window (`minHoldMs`) on dismissible notes/pointers
 *   5. Built-in per-step funnel telemetry (never silently drops events)
 *   6. Conditional one-shot micro-tips with per-run dedupe, cooldown & lifetime cap
 *   7. Wrong-input diegetic redirect (`createNudgeTracker`) with zero required text
 */

export type CoachVerb = 'action' | 'note' | 'point' | 'read';

export type CoachLockMode = 'none' | 'soft' | 'strict';

export type CoachModality = 'touch' | 'pointer' | 'keyboard' | 'gyro';

export interface CoachRect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface CoachStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export type CoachRevalidateResult = 'ok' | 'advance' | 'rollback';

export interface CoachStep {
  readonly id: string;
  readonly verb: CoachVerb;
  /** Optional short label. Omit for wordless/icon-only coaching. */
  readonly text?: string;
  /** Optional hint to orient pointer/hand relative to target rect. */
  readonly handPosition?: 'below' | 'above';
  /** Show dimmed cutout backdrop around target. Defaults to true for `action`, false otherwise. */
  readonly spotlight?: boolean;
  /** Delay before revealing this step after the previous step finishes (ms). */
  readonly delayMs?: number;
  /** Grace window before a stray tap can dismiss `note` / `point` / `read` (ms). */
  readonly minHoldMs?: number;
  /** Auto-advance timeout for `note` / `point` (ms). 0 or undefined disables auto-advance. */
  readonly maxHoldMs?: number;
  /** Control blocking mode for `action` steps. Defaults to `'soft'`. */
  readonly lockMode?: CoachLockMode;
  /** Resolves the live target rect (DOM element or Canvas/3D projected box). */
  readonly resolveTarget?: () => CoachRect | null;
  /** Returns whether a player action ID satisfies this `action` step. */
  readonly acceptAction?: (actionId: string) => boolean;
  /**
   * Optional state check run during `tick()`.
   * - `'ok'`: stay on step
   * - `'advance'`: move to next step immediately
   * - `'rollback'`: cancel sequence and clear `seenKey` so the lesson can retry later
   */
  readonly revalidate?: () => CoachRevalidateResult;
}

export interface CoachSequence {
  readonly id: string;
  /** Optional persistence key marking this sequence complete once all steps finish. */
  readonly seenKey?: string;
  /** Optional per-step or sequence lock mode fallback (defaults to `'soft'`). */
  readonly defaultLockMode?: CoachLockMode;
  readonly steps: readonly CoachStep[];
}

export type CoachEventType =
  | 'shown'
  | 'step'
  | 'done'
  | 'dismiss'
  | 'blocked_tap'
  | 'rollback'
  | 'tip'
  | 'nudge';

export interface CoachEvent {
  readonly type: CoachEventType;
  readonly sequenceId: string;
  readonly stepId?: string;
  readonly stepIndex?: number;
  readonly actionId?: string;
  readonly reason?: string;
  readonly elapsedMs: number;
  readonly count?: number;
}

export interface CoachEngineOptions {
  readonly storage?: CoachStorage;
  readonly storagePrefix?: string;
  readonly now?: () => number;
  readonly onEvent?: (event: CoachEvent) => void;
  readonly defaultMinHoldMs?: number;
  readonly defaultMaxHoldMs?: number;
  readonly modality?: CoachModality;
}

export interface CoachSnapshot {
  readonly active: boolean;
  readonly visible: boolean;
  readonly waiting: boolean;
  readonly sequenceId: string | null;
  readonly stepIndex: number;
  readonly step: CoachStep | null;
  readonly targetRect: CoachRect | null;
  readonly spotlight: boolean;
  readonly lockMode: CoachLockMode;
  readonly modality: CoachModality;
  readonly elapsedMs: number;
}

export class MemoryCoachStorage implements CoachStorage {
  private readonly map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.has(key) ? (this.map.get(key) ?? null) : null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
}

export function createBrowserCoachStorage(): CoachStorage {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
      const ls = globalThis.localStorage;
      const probe = '__coach_kit_probe__';
      ls.setItem(probe, '1');
      if (ls.getItem(probe) === '1') {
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
              // Ignore quota or privacy errors.
            }
          },
        };
      }
    }
  } catch {
    // Fallback below.
  }
  return new MemoryCoachStorage();
}

export interface SeenStore {
  getCount(key: string): number;
  has(key: string): boolean;
  mark(key: string): number;
  clear(key: string): void;
  snapshot(): Record<string, number>;
}

export function createSeenStore(storage: CoachStorage, storageKey = 'coach-kit:seen'): SeenStore {
  const read = (): Record<string, number> => {
    try {
      const raw = storage.getItem(storageKey);
      if (!raw) return {};
      const parsed: unknown = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
      const clean: Record<string, number> = {};
      for (const [k, v] of Object.entries(parsed)) {
        if (typeof v === 'number' && Number.isFinite(v) && v > 0) clean[k] = Math.floor(v);
        else if (v === true) clean[k] = 1;
      }
      return clean;
    } catch {
      return {};
    }
  };
  const write = (map: Record<string, number>): void => {
    try {
      storage.setItem(storageKey, JSON.stringify(map));
    } catch {
      // Ignore write failures.
    }
  };

  return {
    getCount(key) {
      return read()[key] ?? 0;
    },
    has(key) {
      return (read()[key] ?? 0) > 0;
    },
    mark(key) {
      const map = read();
      const next = (map[key] ?? 0) + 1;
      map[key] = next;
      write(map);
      return next;
    },
    clear(key) {
      const map = read();
      if (key in map) {
        delete map[key];
        write(map);
      }
    },
    snapshot() {
      return read();
    },
  };
}

export interface CoachEngine {
  readonly seen: SeenStore;
  start(sequence: CoachSequence, opts?: { readonly force?: boolean }): boolean;
  tick(dtMs: number): CoachSnapshot;
  notifyAction(actionId: string): boolean;
  canPerformAction(actionId: string): boolean;
  dismiss(reason?: 'tap' | 'key' | 'skip'): boolean;
  cancel(reason?: 'cancel' | 'rollback'): void;
  setModality(modality: CoachModality): void;
  getSnapshot(): CoachSnapshot;
}

export function createCoachEngine(options: CoachEngineOptions = {}): CoachEngine {
  const storage = options.storage ?? createBrowserCoachStorage();
  const seen = createSeenStore(storage, options.storagePrefix ?? 'coach-kit:seen');
  const now = options.now ?? (() => Date.now());
  const defaultMinHoldMs = options.defaultMinHoldMs ?? 400;
  const defaultMaxHoldMs = options.defaultMaxHoldMs ?? 5000;
  let modality: CoachModality = options.modality ?? 'touch';

  let activeSeq: CoachSequence | null = null;
  let stepIndex = -1;
  let waitMs = 0;
  let stepElapsedMs = 0;
  let seqStartedAt = 0;
  let currentRect: CoachRect | null = null;

  const emit = (
    type: CoachEventType,
    extra: Partial<Pick<CoachEvent, 'stepId' | 'stepIndex' | 'actionId' | 'reason' | 'count'>> = {},
  ): void => {
    if (!options.onEvent || !activeSeq) return;
    options.onEvent({
      type,
      sequenceId: activeSeq.id,
      elapsedMs: Math.max(0, Math.round(now() - seqStartedAt)),
      ...extra,
    });
  };

  const currentStep = (): CoachStep | null =>
    activeSeq && stepIndex >= 0 && stepIndex < activeSeq.steps.length ? activeSeq.steps[stepIndex]! : null;

  const effectiveLockMode = (step: CoachStep | null): CoachLockMode => {
    if (!step || step.verb !== 'action') return 'none';
    return step.lockMode ?? activeSeq?.defaultLockMode ?? 'soft';
  };

  const resolveStepTarget = (step: CoachStep | null): CoachRect | null => {
    if (!step?.resolveTarget) return null;
    try {
      const r = step.resolveTarget();
      if (!r || r.width <= 0 || r.height <= 0) return null;
      return r;
    } catch {
      return null;
    }
  };

  const finishSequence = (): void => {
    const seq = activeSeq;
    if (!seq) return;
    if (seq.seenKey) seen.mark(seq.seenKey);
    emit('done', { stepIndex });
    activeSeq = null;
    stepIndex = -1;
    waitMs = 0;
    stepElapsedMs = 0;
    currentRect = null;
  };

  const rollbackSequence = (reason: string): void => {
    const seq = activeSeq;
    if (!seq) return;
    const step = currentStep();
    if (seq.seenKey) seen.clear(seq.seenKey);
    emit('rollback', { stepId: step?.id, stepIndex, reason });
    activeSeq = null;
    stepIndex = -1;
    waitMs = 0;
    stepElapsedMs = 0;
    currentRect = null;
  };

  const advance = (): void => {
    if (!activeSeq) return;
    stepIndex += 1;
    if (stepIndex >= activeSeq.steps.length) {
      finishSequence();
      return;
    }
    const step = activeSeq.steps[stepIndex]!;
    waitMs = Math.max(0, step.delayMs ?? 0);
    stepElapsedMs = 0;
    currentRect = waitMs === 0 ? resolveStepTarget(step) : null;
    if (waitMs === 0) {
      emit('step', { stepId: step.id, stepIndex });
    }
  };

  const getSnapshot = (): CoachSnapshot => {
    const step = currentStep();
    const active = activeSeq !== null && step !== null;
    const waiting = active && waitMs > 0;
    const visible = active && !waiting;
    return {
      active,
      visible,
      waiting,
      sequenceId: activeSeq?.id ?? null,
      stepIndex: active ? stepIndex : -1,
      step: active ? step : null,
      targetRect: visible ? currentRect : null,
      spotlight: visible && Boolean(step.spotlight ?? step.verb === 'action'),
      lockMode: visible ? effectiveLockMode(step) : 'none',
      modality,
      elapsedMs: active ? Math.max(0, Math.round(now() - seqStartedAt)) : 0,
    };
  };

  return {
    seen,

    start(sequence, opts) {
      if (!sequence.steps.length) return false;
      if (!opts?.force && sequence.seenKey && seen.has(sequence.seenKey)) return false;
      activeSeq = sequence;
      stepIndex = -1;
      waitMs = 0;
      stepElapsedMs = 0;
      seqStartedAt = now();
      currentRect = null;
      emit('shown');
      advance();
      return true;
    },

    tick(dtMs) {
      const step = currentStep();
      if (!activeSeq || !step) return getSnapshot();
      const dt = Math.max(0, Number.isFinite(dtMs) ? dtMs : 0);

      if (step.revalidate) {
        const verdict = step.revalidate();
        if (verdict === 'rollback') {
          rollbackSequence('state-drift');
          return getSnapshot();
        }
        if (verdict === 'advance') {
          advance();
          return getSnapshot();
        }
      }

      if (waitMs > 0) {
        waitMs -= dt;
        if (waitMs <= 0) {
          waitMs = 0;
          stepElapsedMs = 0;
          currentRect = resolveStepTarget(step);
          emit('step', { stepId: step.id, stepIndex });
        }
        return getSnapshot();
      }

      stepElapsedMs += dt;
      currentRect = resolveStepTarget(step);

      if (step.verb === 'note' || step.verb === 'point') {
        const maxHold = step.maxHoldMs === undefined ? defaultMaxHoldMs : step.maxHoldMs;
        if (maxHold > 0 && stepElapsedMs >= maxHold) {
          emit('dismiss', { stepId: step.id, stepIndex, reason: 'timeout' });
          advance();
        }
      }

      return getSnapshot();
    },

    canPerformAction(actionId) {
      const step = currentStep();
      if (!activeSeq || !step || waitMs > 0 || step.verb !== 'action') return true;
      const lock = effectiveLockMode(step);
      if (lock !== 'strict') return true;
      if (!step.acceptAction) return true;
      return step.acceptAction(actionId);
    },

    notifyAction(actionId) {
      const step = currentStep();
      if (!activeSeq || !step || waitMs > 0) return false;
      if (step.verb !== 'action') return false;
      const accepted = step.acceptAction ? step.acceptAction(actionId) : true;
      if (accepted) {
        advance();
        return true;
      }
      const lock = effectiveLockMode(step);
      if (lock === 'strict') {
        emit('blocked_tap', { stepId: step.id, stepIndex, actionId, reason: 'strict-lock' });
      } else if (lock === 'soft') {
        emit('blocked_tap', { stepId: step.id, stepIndex, actionId, reason: 'soft-miss' });
      }
      return false;
    },

    dismiss(reason = 'tap') {
      const step = currentStep();
      if (!activeSeq || !step) return false;
      if (reason === 'skip') {
        emit('dismiss', { stepId: step.id, stepIndex, reason: 'skip' });
        finishSequence();
        return true;
      }
      if (waitMs > 0) return false;
      if (step.verb === 'action') return false;
      const minHold = step.minHoldMs === undefined ? defaultMinHoldMs : step.minHoldMs;
      if (stepElapsedMs < minHold) return false;
      emit('dismiss', { stepId: step.id, stepIndex, reason });
      advance();
      return true;
    },

    cancel(reason = 'cancel') {
      if (!activeSeq) return;
      if (reason === 'rollback') {
        rollbackSequence('caller-rollback');
        return;
      }
      const step = currentStep();
      emit('dismiss', { stepId: step?.id, stepIndex, reason: 'cancel' });
      activeSeq = null;
      stepIndex = -1;
      waitMs = 0;
      stepElapsedMs = 0;
      currentRect = null;
    },

    setModality(next) {
      modality = next;
    },

    getSnapshot,
  };
}

/* ---------------- Conditional one-shot micro-tips ---------------- */

export interface ConditionalTipDef {
  readonly id: string;
  /** Lifetime cap across sessions (persisted in SeenStore). Default: 1. */
  readonly maxSeen?: number;
  /** Show at most once per run (`resetRun()` clears per-run flags). Default: true. */
  readonly oncePerRun?: boolean;
  /** Minimum cooldown between any two firings of this tip (ms). Default: 0. */
  readonly cooldownMs?: number;
  /** Predicate checked when evaluating triggers. */
  readonly when: () => boolean;
  /** Sequence to launch if the tip fires. */
  readonly buildSequence: () => CoachSequence;
}

export interface ConditionalTipRegistry {
  register(tip: ConditionalTipDef): void;
  evaluate(engine: CoachEngine): string | null;
  resetRun(): void;
}

export function createConditionalTipRegistry(
  seen: SeenStore,
  options: { readonly now?: () => number; readonly onTip?: (id: string, count: number) => void } = {},
): ConditionalTipRegistry {
  const now = options.now ?? (() => Date.now());
  const tips: ConditionalTipDef[] = [];
  const firedThisRun = new Set<string>();
  const lastFiredAt = new Map<string, number>();

  return {
    register(tip) {
      tips.push(tip);
    },

    evaluate(engine) {
      if (engine.getSnapshot().active) return null;
      const t = now();
      for (const tip of tips) {
        const maxSeen = tip.maxSeen ?? 1;
        const oncePerRun = tip.oncePerRun ?? true;
        const cooldownMs = tip.cooldownMs ?? 0;
        if (oncePerRun && firedThisRun.has(tip.id)) continue;
        const key = `tip:${tip.id}`;
        if (seen.getCount(key) >= maxSeen) continue;
        const prev = lastFiredAt.get(tip.id);
        if (prev !== undefined && t - prev < cooldownMs) continue;
        if (!tip.when()) continue;

        const seq = tip.buildSequence();
        const started = engine.start(seq, { force: true });
        if (!started) continue;
        firedThisRun.add(tip.id);
        lastFiredAt.set(tip.id, t);
        const count = seen.mark(key);
        options.onTip?.(tip.id, count);
        return tip.id;
      }
      return null;
    },

    resetRun() {
      firedThisRun.clear();
    },
  };
}

/* ---------------- Wrong-input diegetic redirect (`nudgePair`) ---------------- */

export interface NudgeTracker {
  shouldTrigger(key: string): boolean;
  reset(): void;
}

export function createNudgeTracker(cooldownMs = 320, now: () => number = () => Date.now()): NudgeTracker {
  const last = new Map<string, number>();
  return {
    shouldTrigger(key) {
      const t = now();
      const prev = last.get(key);
      if (prev !== undefined && t - prev < cooldownMs) return false;
      last.set(key, t);
      return true;
    },
    reset() {
      last.clear();
    },
  };
}

/**
 * Triggers a zero-text redirect animation on a blocked element and its valid
 * counterpart (e.g., shaking a back-row item and pulsing the front-row item).
 * Respects `prefers-reduced-motion` via CSS classes in `coach-kit.css`.
 */
export function triggerNudgePair(
  wrongEl: Element | null,
  rightEl: Element | null,
  tracker?: NudgeTracker,
  key = 'default',
  onNudge?: () => void,
): boolean {
  if (tracker && !tracker.shouldTrigger(key)) return false;
  const restart = (el: Element | null, cls: string): void => {
    if (!el) return;
    el.classList.remove(cls);
    // Force reflow so rapid consecutive taps re-trigger CSS keyframes.
    if (el instanceof HTMLElement) void el.offsetWidth;
    el.classList.add(cls);
  };
  restart(wrongEl, 'ck-nudge-wrong');
  restart(rightEl, 'ck-nudge-right');
  onNudge?.();
  return true;
}

/** Five-beat one-way drag rehearsal (approach, grip, pull, release, silent reset). */
export function dragPreview(progress: number): number {
  if (!Number.isFinite(progress) || progress <= 0.22 || progress >= 0.79) return 0;
  const smooth = (x: number) => x * x * (3 - 2 * x);
  if (progress < 0.52) return smooth((progress - 0.22) / 0.30);
  if (progress < 0.63) return 1;
  return 1 - smooth((progress - 0.63) / 0.16);
}

export type DragCueDirection = 'left' | 'right' | 'up' | 'down';

export interface DragCueOptions {
  readonly dir?: DragCueDirection;
  readonly input?: 'auto' | 'touch' | 'mouse';
}

export interface DragCueHandle {
  input(kind: string): void;
  setDirection(dir: DragCueDirection): void;
  /** Returns normalized 0..1 pull progress synced to the live CSS animation. */
  preview(): number;
  destroy(): void;
}

const DRAG_CUE_SVG =
  '<svg class="ck-drag" viewBox="0 0 184 96" aria-hidden="true" fill="none" stroke-linecap="round" stroke-linejoin="round">' +
  // Bold sticker track: ink shadow pass -> vibrant gold core -> marching cream flow dashes
  '<path d="M132 36H20m18-16L20 36l18 16" stroke="#14171a" stroke-width="14"/>' +
  '<path d="M132 36H20m18-16L20 36l18 16" stroke="#ffd136" stroke-width="6.5"/>' +
  '<path class="ck-flow" d="M126 36H28" stroke="#fff9eb" stroke-width="2.6" stroke-dasharray="6 14" opacity=".68"/>' +
  '<path class="ck-streak" d="M128 36H34" stroke="#fff9eb" stroke-width="4" stroke-dasharray="22 108"/>' +
  // Press-down contact ring at grip point & arrival halo at arrowhead
  '<circle class="ck-contact" cx="132" cy="36" r="19" stroke="#fff9eb" stroke-width="4.5"/>' +
  '<circle class="ck-release" cx="20" cy="36" r="14" stroke="#ffd136" stroke-width="3.5"/>' +
  // Comic spark burst at arrival tip (Sizzle/gesture-kit vocabulary)
  '<g class="ck-flick">' +
  '<path d="M14 17 7 8m20 2 1-9M9 28l-8-1" stroke="#14171a" stroke-width="8"/>' +
  '<path d="M14 17 7 8" stroke="#ff6650" stroke-width="3.8"/>' +
  '<path d="M27 10l1-9" stroke="#ffd136" stroke-width="3.8"/>' +
  '<path d="M9 28l-8-1" stroke="#fff9eb" stroke-width="3.8"/>' +
  '</g>' +
  // Input-adaptive actor anchored at fingertip/button pivot (132, 36)
  '<g class="ck-pull"><g class="ck-wrist">' +
  '<g class="ck-touch" stroke-linejoin="round" stroke-linecap="round">' +
  '<path d="M126 57V36a6 6 0 0 1 12 0v11q6-4 11 2 6-2 10 4 8-1 8 6v7q0 10-9 18h-26l-19-23q-4-8 4-10 4-1 9 6Z" fill="#fff9eb" stroke="#fff9eb" stroke-width="8"/>' +
  '<path d="M126 57V36a6 6 0 0 1 12 0v11q6-4 11 2 6-2 10 4 8-1 8 6v7q0 10-9 18h-26l-19-23q-4-8 4-10 4-1 9 6Z" fill="#fff9eb" stroke="#14171a" stroke-width="3.4"/>' +
  '<path d="M138 47v8m11-6v8m10-4v7" stroke="#14171a" stroke-width="2.8"/>' +
  '<rect class="ck-nail" x="129" y="32.5" width="6" height="8" rx="3" fill="#ff6650"/>' +
  '</g>' +
  '<g class="ck-mouse" stroke-linejoin="round" stroke-linecap="round">' +
  '<rect x="118" y="20" width="40" height="58" rx="20" fill="#fff9eb" stroke="#fff9eb" stroke-width="8"/>' +
  '<rect x="118" y="20" width="40" height="58" rx="20" fill="#fff9eb" stroke="#14171a" stroke-width="3.4"/>' +
  '<path class="ck-click" d="M138 20a20 20 0 0 0-20 20v6h20Z" fill="#ff6650" stroke="#14171a" stroke-width="3"/>' +
  '<path d="M138 20v26m-20 0h40" stroke="#14171a" stroke-width="3"/>' +
  '<rect x="135" y="30" width="6" height="11" rx="3" fill="#fff9eb" stroke="#14171a" stroke-width="2.6"/>' +
  '</g>' +
  '</g></g></svg>';

/**
 * Wordless, input-adaptive drag cue sticker. Switches live between touch hand
 * and desktop mouse on pointerdown, and exposes `preview()` so worlds can move
 * the real target object in lockstep during rehearsal without scoring.
 */
export function mountDragCue(host: HTMLElement, options: DragCueOptions = {}): DragCueHandle {
  const initialMode = options.input && options.input !== 'auto'
    ? options.input
    : (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches ? 'touch' : 'mouse');
  host.classList.add('ck-drag-host');
  host.dataset.ckDir = options.dir ?? 'left';
  host.dataset.ckInput = initialMode;
  host.innerHTML = DRAG_CUE_SVG;

  const actor = host.querySelector('.ck-pull');
  const listeners = new AbortController();

  const setInput = (kind: string): void => {
    host.dataset.ckInput = kind === 'touch' || kind === 'pen' ? 'touch' : 'mouse';
  };

  if (typeof window !== 'undefined' && (!options.input || options.input === 'auto')) {
    window.addEventListener(
      'pointerdown',
      (ev) => setInput(ev.pointerType),
      { capture: true, passive: true, signal: listeners.signal },
    );
  }

  return {
    input: setInput,
    setDirection(dir) {
      host.dataset.ckDir = dir;
    },
    preview() {
      const anim = actor?.getAnimations?.()[0];
      const progress = anim?.effect?.getComputedTiming?.().progress;
      return typeof progress === 'number' && Number.isFinite(progress) ? dragPreview(progress) : 0;
    },
    destroy() {
      listeners.abort();
      host.innerHTML = '';
      host.classList.remove('ck-drag-host', 'ck-nudge-right', 'ck-nudge-wrong');
      delete host.dataset.ckInput;
      delete host.dataset.ckDir;
    },
  };
}

/* ---------------- SVG cutout helper (zero seams) ---------------- */

export function buildCutoutPath(
  viewportW: number,
  viewportH: number,
  rect: CoachRect,
  pad = 4,
  radius = 10,
): string {
  const x = rect.left - pad;
  const y = rect.top - pad;
  const w = Math.max(0, rect.width + pad * 2);
  const h = Math.max(0, rect.height + pad * 2);
  const r = Math.min(radius, w / 2, h / 2);
  return (
    `M0 0H${viewportW}V${viewportH}H0Z ` +
    `M${x + r} ${y}H${x + w - r}` +
    `A${r} ${r} 0 0 1 ${x + w} ${y + r}` +
    `V${y + h - r}` +
    `A${r} ${r} 0 0 1 ${x + w - r} ${y + h}` +
    `H${x + r}` +
    `A${r} ${r} 0 0 1 ${x} ${y + h - r}` +
    `V${y + r}` +
    `A${r} ${r} 0 0 1 ${x + r} ${y}Z`
  );
}

/* ---------------- Optional lightweight DOM overlay adapter ---------------- */

const HAND_SVG =
  '<svg viewBox="0 0 24 24" aria-hidden="true">' +
  '<path d="M9 11V4.5a1.5 1.5 0 0 1 3 0V10h1a1.5 1.5 0 0 1 1.5 1.5V12h1a1.5 1.5 0 0 1 1.5 1.5V14h.5a1.5 1.5 0 0 1 1.5 1.5v2.2A4.3 4.3 0 0 1 14.7 22h-3.1a4.2 4.2 0 0 1-3.3-1.6L4.6 15.6a1.4 1.4 0 0 1 2.1-1.9L9 16V11Z" ' +
  'fill="#fffaf0" stroke="#18120e" stroke-width="2" stroke-linejoin="round"/></svg>';

export interface CoachOverlayController {
  render(snapshot: CoachSnapshot): void;
  destroy(): void;
}

export function mountCoachOverlay(
  container: HTMLElement,
  engine: CoachEngine,
): CoachOverlayController {
  const root = document.createElement('div');
  root.className = 'ck-overlay';
  root.hidden = true;
  root.innerHTML =
    '<svg class="ck-dim" aria-hidden="true"><path fill-rule="evenodd"/></svg>' +
    '<div class="ck-ring" aria-hidden="true"></div>' +
    `<div class="ck-hand" aria-hidden="true">${HAND_SVG}</div>` +
    '<div class="ck-bubble" role="status" aria-live="polite" hidden><span class="ck-text"></span></div>';

  const dimSvg = root.querySelector<SVGSVGElement>('.ck-dim')!;
  const dimPath = dimSvg.querySelector<SVGPathElement>('path')!;
  const ring = root.querySelector<HTMLElement>('.ck-ring')!;
  const hand = root.querySelector<HTMLElement>('.ck-hand')!;
  const bubble = root.querySelector<HTMLElement>('.ck-bubble')!;
  const textEl = root.querySelector<HTMLElement>('.ck-text')!;

  const onPointerDown = (): void => {
    const snap = engine.getSnapshot();
    if (!snap.visible || !snap.step) return;
    if (snap.step.verb === 'note' || snap.step.verb === 'point' || snap.step.verb === 'read') {
      engine.dismiss('tap');
    }
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    const snap = engine.getSnapshot();
    if (!snap.visible || !snap.step) return;
    if (event.key === 'Escape' && snap.step.verb !== 'action') {
      engine.dismiss('key');
    } else if ((event.key === 'Enter' || event.key === ' ') && snap.step.verb === 'read') {
      event.preventDefault();
      engine.dismiss('key');
    }
  };
  const onAnimEnd = (event: AnimationEvent): void => {
    if (event.animationName === 'ckNudgeWrong') (event.target as Element)?.classList.remove('ck-nudge-wrong');
    if (event.animationName === 'ckNudgeRight' || event.animationName === 'ckNudgeSticker') {
      (event.target as Element)?.classList.remove('ck-nudge-right');
    }
  };

  window.addEventListener('pointerdown', onPointerDown, true);
  window.addEventListener('keydown', onKeyDown);
  document.addEventListener('animationend', onAnimEnd);
  container.appendChild(root);

  let lastText = '';

  return {
    render(snap) {
      if (!snap.visible || !snap.step || !snap.targetRect) {
        root.hidden = true;
        return;
      }
      const r = snap.targetRect;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      root.hidden = false;
      root.classList.toggle('ck-catch', snap.step.verb === 'read');

      dimSvg.style.display = snap.spotlight ? 'block' : 'none';
      if (snap.spotlight) {
        dimPath.setAttribute('d', buildCutoutPath(vw, vh, r, 4, 10));
      }

      const pad = snap.spotlight ? 4 : 6;
      ring.style.left = `${Math.round(r.left - pad)}px`;
      ring.style.top = `${Math.round(r.top - pad)}px`;
      ring.style.width = `${Math.round(r.width + pad * 2)}px`;
      ring.style.height = `${Math.round(r.height + pad * 2)}px`;
      ring.classList.toggle('ck-ring-pulse', !snap.spotlight);

      const showHand = snap.step.verb === 'action' || snap.step.verb === 'point';
      hand.style.display = showHand ? 'block' : 'none';
      if (showHand) {
        const cx = r.left + r.width / 2;
        const above = (snap.step.handPosition ?? (snap.step.verb === 'point' ? 'above' : 'below')) === 'above';
        hand.classList.toggle('ck-hand-above', above);
        hand.style.left = `${Math.round(cx - 22)}px`;
        hand.style.top = `${Math.round(above ? r.top - 48 : r.top + r.height * 0.52)}px`;
      }

      const label = snap.step.text?.trim() ?? '';
      bubble.hidden = label.length === 0;
      if (label.length > 0) {
        if (lastText !== label) {
          lastText = label;
          textEl.textContent = label;
        }
        const bw = bubble.offsetWidth || 180;
        const bh = bubble.offsetHeight || 40;
        const cx = r.left + r.width / 2;
        const bx = Math.max(12, Math.min(vw - bw - 12, cx - bw / 2));
        const placeBelow = r.top - bh - 18 < 12;
        const by = placeBelow ? Math.min(vh - bh - 12, r.top + r.height + 16) : r.top - bh - 16;
        bubble.classList.toggle('ck-bubble-up', placeBelow);
        bubble.classList.toggle('ck-bubble-dn', !placeBelow);
        bubble.style.left = `${Math.round(bx)}px`;
        bubble.style.top = `${Math.round(by)}px`;
        bubble.style.setProperty('--ck-tx', `${Math.round(Math.max(18, Math.min(bw - 18, cx - bx)))}px`);
      }
    },

    destroy() {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('animationend', onAnimEnd);
      root.remove();
    },
  };
}
