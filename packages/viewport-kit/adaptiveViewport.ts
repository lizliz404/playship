export type ViewportClass =
  | 'phone-compact'
  | 'phone-tall'
  | 'tablet-portrait'
  | 'small-window'
  | 'laptop'
  | 'desktop-wide'
  | 'mobile-landscape';

export type PointerKind = 'coarse' | 'fine' | 'unknown';

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CapsuleRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width?: number;
  height?: number;
}

export interface ViewportMetrics {
  width: number;
  height: number;
  dpr?: number;
  safeTop?: number;
  safeRight?: number;
  safeBottom?: number;
  safeLeft?: number;
  capsule?: CapsuleRect;
  capsuleBottom?: number;
  capsuleLeft?: number;
  pointer?: PointerKind;
  platform?: string;
}

export interface SubjectBounds {
  x?: number;
  y?: number;
  width: number;
  height: number;
}

export interface AdaptiveFrameOptions {
  paddingX?: number;
  paddingY?: number;
  alignX?: 'start' | 'center' | 'end';
  alignY?: 'start' | 'center' | 'end';
  targetOccupancyW?: number;
  targetOccupancyH?: number;
  maxScale?: number;
  capsuleClearance?: number;
}

export interface AdaptiveFrame {
  deviceClass: ViewportClass;
  scale: number;
  offsetX: number;
  offsetY: number;
  safeRect: Rect;
  occupancyW: number;
  occupancyH: number;
  clipped: boolean;
}

interface ClassProfile {
  name: ViewportClass;
  minW: number;
  maxW: number;
  minH: number;
  maxH: number;
  orientation: 'portrait' | 'landscape' | 'any';
  pointerAffinity: 'coarse' | 'fine' | 'neutral';
}

export const MIN_COARSE_HIT_TARGET_PX = 48;
export const MIN_FINE_HIT_TARGET_PX = 36;

const CLASS_PROFILES: ClassProfile[] = [
  { name: 'phone-compact', minW: 360, maxW: 390, minH: 640, maxH: 700, orientation: 'portrait', pointerAffinity: 'coarse' },
  { name: 'phone-tall', minW: 375, maxW: 430, minH: 780, maxH: 932, orientation: 'portrait', pointerAffinity: 'coarse' },
  { name: 'tablet-portrait', minW: 744, maxW: 834, minH: 1024, maxH: 1194, orientation: 'portrait', pointerAffinity: 'coarse' },
  { name: 'small-window', minW: 480, maxW: 820, minH: 450, maxH: 680, orientation: 'any', pointerAffinity: 'neutral' },
  { name: 'laptop', minW: 1280, maxW: 1440, minH: 700, maxH: 900, orientation: 'landscape', pointerAffinity: 'fine' },
  { name: 'desktop-wide', minW: 1600, maxW: 2560, minH: 900, maxH: 1440, orientation: 'landscape', pointerAffinity: 'fine' },
  { name: 'mobile-landscape', minW: 667, maxW: 932, minH: 360, maxH: 430, orientation: 'landscape', pointerAffinity: 'coarse' },
];

function finiteNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && isFinite(value) ? value : fallback;
}

function positiveNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && isFinite(value) && value > 0 ? value : fallback;
}

function positiveScale(value: unknown, fallback: number): number {
  return typeof value === 'number' && value > 0 ? value : fallback;
}

function nonNegative(value: unknown): number {
  return typeof value === 'number' && isFinite(value) && value > 0 ? value : 0;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = clamp((value - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function rangeScore(value: number, min: number, max: number, normalizer: number): number {
  if (value < min) return (min - value) / normalizer;
  if (value > max) return (value - max) / normalizer;
  return 0;
}

function pointerPenalty(profile: ClassProfile, pointer: PointerKind): number {
  if (pointer === 'unknown' || profile.pointerAffinity === 'neutral') return 0;
  if (pointer === profile.pointerAffinity) return -0.08;
  return 0.18;
}

export function classifyViewport(metrics: ViewportMetrics): ViewportClass {
  const width = positiveNumber(metrics.width, 1);
  const height = positiveNumber(metrics.height, 1);
  const portrait = height >= width;
  const pointer = metrics.pointer || 'unknown';
  let best = CLASS_PROFILES[0];
  let bestScore = Infinity;

  for (let i = 0; i < CLASS_PROFILES.length; i += 1) {
    const profile = CLASS_PROFILES[i];
    let score =
      rangeScore(width, profile.minW, profile.maxW, 120) +
      rangeScore(height, profile.minH, profile.maxH, 160);
    if (profile.orientation === 'portrait' && !portrait) score += 1.2;
    if (profile.orientation === 'landscape' && portrait) score += 1.2;
    if (profile.name === 'small-window' && portrait) score += 0.15;
    score += pointerPenalty(profile, pointer);
    if (score < bestScore) {
      bestScore = score;
      best = profile;
    }
  }
  return best.name;
}

function targetWidthOccupancy(width: number): number {
  const mature = smoothstep(430, 1600, width);
  const ultra = smoothstep(1800, 2800, width);
  const small = 1 - smoothstep(620, 860, width);
  const target = 0.91 - 0.12 * mature - 0.08 * ultra + 0.035 * small;
  return clamp(target, 0.58, 0.94);
}

function targetHeightOccupancy(width: number, height: number): number {
  const aspect = width / Math.max(1, height);
  const tall = smoothstep(720, 1000, height);
  const short = 1 - smoothstep(560, 720, height);
  const portrait = 1 - smoothstep(0.78, 1.05, aspect);
  const ultra = smoothstep(1800, 2800, width);
  const target = 0.74 + 0.06 * tall + 0.16 * short - 0.035 * portrait + 0.02 * ultra;
  return clamp(target, 0.68, 0.94);
}

function capsuleBottom(metrics: ViewportMetrics): number {
  const direct = nonNegative(metrics.capsuleBottom);
  if (direct > 0) return direct;
  if (metrics.capsule) return nonNegative(metrics.capsule.bottom);
  return 0;
}

function computeSafeRect(metrics: ViewportMetrics, capsuleClearance: number): Rect {
  const width = positiveNumber(metrics.width, 1);
  const height = positiveNumber(metrics.height, 1);
  const left = nonNegative(metrics.safeLeft);
  const right = nonNegative(metrics.safeRight);
  const bottom = nonNegative(metrics.safeBottom);
  let top = nonNegative(metrics.safeTop);
  const capsule = capsuleBottom(metrics);
  if (capsule > 0) top = Math.max(top, capsule + capsuleClearance);
  return {
    x: left,
    y: top,
    width: Math.max(0, width - left - right),
    height: Math.max(0, height - top - bottom),
  };
}

function alignFactor(value: 'start' | 'center' | 'end' | undefined): number {
  if (value === 'start') return 0;
  if (value === 'end') return 1;
  return 0.5;
}

function normalizedOccupancy(value: unknown, fallback: number): number {
  return clamp(finiteNumber(value, fallback), 0.2, 1);
}

/**
 * Computes a uniform CSS-pixel-per-subject-unit scale and a translation where:
 * screenX = subjectX * scale + offsetX; screenY = subjectY * scale + offsetY.
 * The same scale can feed orthographic/perspective camera fitting in 3D shells.
 */
export function computeAdaptiveFrame(
  viewport: ViewportMetrics,
  subjectBounds: SubjectBounds,
  options?: AdaptiveFrameOptions,
): AdaptiveFrame {
  const opts = options || {};
  const width = positiveNumber(viewport.width, 1);
  const height = positiveNumber(viewport.height, 1);
  const clearance = clamp(finiteNumber(opts.capsuleClearance, 8), 0, 32);
  const safeRect = computeSafeRect(viewport, clearance);
  const padX = clamp(nonNegative(opts.paddingX), 0, safeRect.width / 2);
  const padY = clamp(nonNegative(opts.paddingY), 0, safeRect.height / 2);
  const innerX = safeRect.x + padX;
  const innerY = safeRect.y + padY;
  const innerW = Math.max(0, safeRect.width - padX * 2);
  const innerH = Math.max(0, safeRect.height - padY * 2);
  const subjectX = finiteNumber(subjectBounds.x, 0);
  const subjectY = finiteNumber(subjectBounds.y, 0);
  const subjectW = positiveNumber(subjectBounds.width, 0);
  const subjectH = positiveNumber(subjectBounds.height, 0);
  const validSubject = subjectW > 0 && subjectH > 0;
  const fitW = validSubject && innerW > 0 ? innerW / subjectW : 0;
  const fitH = validSubject && innerH > 0 ? innerH / subjectH : 0;
  const fitScale = Math.min(fitW, fitH);
  const autoW = targetWidthOccupancy(width);
  const autoH = targetHeightOccupancy(width, height);
  const targetW = normalizedOccupancy(opts.targetOccupancyW, autoW);
  const targetH = normalizedOccupancy(opts.targetOccupancyH, autoH);
  const capScale = validSubject
    ? Math.min((innerW * targetW) / subjectW, (innerH * targetH) / subjectH)
    : 0;
  const maxScale = positiveScale(opts.maxScale, Infinity);
  let scale = Math.min(fitScale, capScale, maxScale);
  if (!validSubject || innerW <= 0 || innerH <= 0 || !isFinite(scale) || scale <= 0) scale = 0;

  const drawnW = subjectW * scale;
  const drawnH = subjectH * scale;
  const epsilon = 0.01;
  const clipped =
    !validSubject ||
    scale <= 0 ||
    drawnW > innerW + epsilon ||
    drawnH > innerH + epsilon;
  const startX = innerX + (innerW - drawnW) * alignFactor(opts.alignX);
  const startY = innerY + (innerH - drawnH) * alignFactor(opts.alignY);

  return {
    deviceClass: classifyViewport(viewport),
    scale,
    offsetX: startX - subjectX * scale,
    offsetY: startY - subjectY * scale,
    safeRect,
    occupancyW: innerW > 0 ? drawnW / innerW : 0,
    occupancyH: innerH > 0 ? drawnH / innerH : 0,
    clipped,
  };
}

export function hitTargetFloorPx(pointer: PointerKind): number {
  return pointer === 'fine' ? MIN_FINE_HIT_TARGET_PX : MIN_COARSE_HIT_TARGET_PX;
}
