/**
 * Perforated-paper tear geometry adapted from jal-co/boarding-pass (MIT).
 * Source: https://github.com/jal-co/boarding-pass/blob/main/src/boarding-pass/tear.ts
 * Copyright (c) 2026 Justin Levine. Full license text in THIRD-PARTY-LICENSES.txt.
 *
 * Rotated from the pass's vertical stub edge to a horizontal receipt top edge
 * and driven by the player's grip point, so the tear opens where the finger is.
 */

export const TEAR_PITCH = 12;
export const TEAR_CUT = 6;
export const TEAR_STEP = 4;
export const TEAR_SPAN = 1000;

export interface TearProfile {
  /** Seeded fibre wobble in [-1, 1] for each step across the paper width. */
  jitter: number[];
  step: number;
  span: number;
}

function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createTearProfile(
  seed = 7,
  span = TEAR_SPAN,
  step = TEAR_STEP
): TearProfile {
  const random = seededRandom(seed);
  const count = Math.ceil(span / step) + 1;
  const nibs = new Map<number, number>();
  const jitter = Array.from({ length: count }, (_, index) => {
    const x = index * step;
    const period = Math.floor(x / TEAR_PITCH);
    const within = x - period * TEAR_PITCH;
    // Every pitch starts with a clean cut notch; the rest of the tooth wobbles.
    if (within < TEAR_CUT) return 0;
    if (!nibs.has(period)) nibs.set(period, (random() - 0.5) * 2);
    return nibs.get(period) ?? 0;
  });
  return { jitter, step, span };
}

/**
 * Clip the receipt top edge where it has already torn.
 * Progress 0 returns a plain rectangle; progress 1 tears the full width.
 * `gripX` is the pointer position across the paper in 0..1.
 */
export function tornTopClip(
  profile: TearProfile,
  progress: number,
  gripX: number,
  amplitudePct = 2.2
): string {
  const p = Math.max(0, Math.min(1, progress));
  const grip = Math.max(0.04, Math.min(0.96, gripX));
  const reach = Math.max(grip, 1 - grip);
  const points: string[] = [];

  for (let i = 0; i < profile.jitter.length; i += 1) {
    const x = Math.min(1, (i * profile.step) / profile.span);
    const torn = p > 0 && (p >= 1 || Math.abs(x - grip) <= p * reach);
    const fibre = Math.max(0, profile.jitter[i] + 0.35);
    const y = torn ? fibre * amplitudePct * (0.55 + 0.45 * p) : 0;
    points.push(`${(x * 100).toFixed(2)}% ${y.toFixed(2)}%`);
  }

  return `polygon(0% 0%, ${points.join(', ')}, 100% 100%, 0% 100%)`;
}
