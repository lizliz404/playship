/**
 * Studio Gesture Hint Kit
 *
 * Wordless, hand-drawn diegetic control hints modeled on Muddy Pig Wash
 * (bold `#2E231D` ink outline, crisp sticker halo, coral/gold accents, zero words).
 *
 * Unlike a static "one-size-fits-all" tutorial SVG, the scene is resolved live
 * from the actual device + input environment:
 *   - gyro enabled on a sensor-capable device -> phone rocking / wrist-flick scenes
 *   - touch device with gyro off               -> finger drag / upward flick scenes
 *   - desktop mouse/keyboard with gyro off     -> mouse drag / upward flick scenes
 *
 * Viewport size, device form factor, pointer coarseness, sensor support and
 * permission state are re-evaluated immediately on resize, orientation change,
 * pointer type change, permission change and gyro toggle.
 *
 * Zero dependencies. The module is safe to import in Node for pure functions
 * (tests import without touching DOM); browser APIs are only read inside the
 * controller / monitor methods guarded by `typeof window`.
 */

export type GestureHintStage = 'drag' | 'flip';
export type GestureModality = 'gyro' | 'touch' | 'pointer';
export type GestureInputMode = 'TOUCH' | 'GYRO' | 'touch' | 'gyro';
export type DeviceFormFactor = 'phone' | 'tablet' | 'desktop';
export type GyroPermission = 'granted' | 'prompt' | 'denied' | 'unsupported';
export type PointerKind = 'coarse' | 'fine';

export const GESTURE_HINT_COLORS = {
  ink: '#2E231D',
  fill: '#FFFDF8',
  coral: '#EF6B51',
  gold: '#F5C453',
} as const;

export interface DeviceSignals {
  width: number;
  height: number;
  pointer?: PointerKind;
  touchPoints?: number;
  /** UA / WeChat mobile hint; undefined when unknown. */
  mobileHint?: boolean;
}

export interface GestureEnvironmentSnapshot {
  width: number;
  height: number;
  pointer: PointerKind;
  touchPoints: number;
  formFactor: DeviceFormFactor;
  gyroSupported: boolean;
  gyroPermission: GyroPermission;
  gyroEnabled: boolean;
}

export interface GestureEnvironmentSignals {
  width?: number;
  height?: number;
  pointer?: PointerKind;
  touchPoints?: number;
  mobileHint?: boolean;
  gyroSupported?: boolean;
  gyroPermission?: GyroPermission;
  gyroEnabled?: boolean;
}

function positiveNumber(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback;
}

function nonNegativeInt(value: number | undefined, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : fallback;
}

/**
 * Classifies the physical device class from viewport dimensions + input hints.
 * Pointer affinity + mobile UA hint are authoritative; dimensions only decide
 * phone vs tablet among handheld devices (or act as fallback when hints absent).
 */
export function classifyDeviceFormFactor(signals: DeviceSignals): DeviceFormFactor {
  const width = positiveNumber(signals.width, 1);
  const height = positiveNumber(signals.height, 1);
  const minDim = Math.min(width, height);
  const maxDim = Math.max(width, height);
  const pointer = signals.pointer ?? 'fine';
  const touchPoints = nonNegativeInt(signals.touchPoints, 0);
  const mobileHint = signals.mobileHint;

  const tabletSized = minDim >= 600 && maxDim >= 900;

  if (mobileHint === true) {
    return tabletSized ? 'tablet' : 'phone';
  }

  if (pointer === 'coarse') {
    return tabletSized ? 'tablet' : 'phone';
  }

  // Fine pointer with touch hardware is a touch laptop/2-in-1: mouse hint by
  // default (pointerdown / touchstart refines this live when the user switches).
  if (touchPoints > 0 && mobileHint !== false) {
    return 'desktop';
  }

  return 'desktop';
}

export function deriveGestureEnvironment(
  signals: GestureEnvironmentSignals = {}
): GestureEnvironmentSnapshot {
  const width = positiveNumber(signals.width, 1);
  const height = positiveNumber(signals.height, 1);
  const pointer: PointerKind = signals.pointer ?? 'fine';
  const touchPoints = nonNegativeInt(signals.touchPoints, 0);
  const formFactor = classifyDeviceFormFactor({
    width,
    height,
    pointer,
    touchPoints,
    mobileHint: signals.mobileHint,
  });
  const gyroSupported = signals.gyroSupported === true;
  const gyroPermission: GyroPermission = gyroSupported
    ? (signals.gyroPermission ?? 'prompt')
    : 'unsupported';
  const gyroEnabled = signals.gyroEnabled === true && gyroSupported;

  return {
    width,
    height,
    pointer,
    touchPoints,
    formFactor,
    gyroSupported,
    gyroPermission,
    gyroEnabled,
  };
}

/**
 * Resolves which hint scene modality matches the live environment.
 * Gyro always wins while enabled; otherwise touch for handheld/touch-last-used
 * devices and pointer (mouse) for desktop fine-pointer environments.
 */
export function resolveGestureModality(env: GestureEnvironmentSnapshot): GestureModality {
  if (
    env.gyroEnabled &&
    env.gyroSupported &&
    env.gyroPermission !== 'denied' &&
    env.gyroPermission !== 'unsupported'
  ) {
    return 'gyro';
  }

  if (env.pointer === 'coarse') return 'touch';
  if (env.formFactor !== 'desktop') return 'touch';
  if (env.pointer === 'fine' && env.formFactor === 'desktop') return 'pointer';
  if (env.touchPoints > 0) return 'touch';
  return 'pointer';
}

export function resolveForcedHintFromUrl(search?: string): GestureHintStage | null {
  let raw = search;
  if (raw === undefined) {
    if (typeof window === 'undefined') return null;
    try {
      raw = window.location.search;
    } catch {
      return null;
    }
  }
  try {
    const value = new URLSearchParams(raw).get('hint')?.trim().toLowerCase();
    if (value === 'drag' || value === 'flip') return value;
  } catch {
    // Ignore restricted URL access.
  }
  return null;
}

export interface GestureHintScene {
  key: string;
  stage: GestureHintStage;
  modality: GestureModality;
  svg: string;
}

const INK = GESTURE_HINT_COLORS.ink;
const FILL = GESTURE_HINT_COLORS.fill;
const CORAL = GESTURE_HINT_COLORS.coral;
const GOLD = GESTURE_HINT_COLORS.gold;

function buildDragPointerSvg(): string {
  return `<svg class="gesture-svg gesture-drag-pointer" data-scene="drag-pointer" viewBox="0 0 220 120" fill="none" aria-hidden="true">
    <!-- Curved double-headed dashed track with crisp white sticker halo -->
    <g class="gesture-track">
      <path d="M 34 38 Q 110 80 186 38" stroke="${FILL}" stroke-width="12" stroke-linecap="round"/>
      <path d="M 48 24 L 31 37 L 45 53" stroke="${FILL}" stroke-width="11" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M 172 24 L 189 37 L 175 53" stroke="${FILL}" stroke-width="11" stroke-linecap="round" stroke-linejoin="round"/>

      <path d="M 38 40 Q 110 80 182 40" stroke="${INK}" stroke-width="3.6" stroke-linecap="round" stroke-dasharray="2 10.5"/>
      <path d="M 48 24 L 31 37 L 45 53" stroke="${INK}" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M 172 24 L 189 37 L 175 53" stroke="${INK}" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/>
    </g>

    <!-- Gliding hand-drawn mouse (left button tinted coral) -->
    <g class="gesture-actor-drag">
      <g transform="translate(88 22)">
        <rect x="0" y="0" width="44" height="64" rx="22" fill="${FILL}" stroke="${FILL}" stroke-width="7"/>
        <path d="M 22 1.5 C 10.5 1.5 1.5 10.5 1.5 22 L 1.5 27 L 22 27 Z" fill="${CORAL}"/>
        <path d="M 22 1.5 C 33.5 1.5 42.5 10.5 42.5 22 L 42.5 27 L 22 27 Z" fill="${FILL}"/>
        <rect x="1.5" y="1.5" width="41" height="61" rx="20.5" stroke="${INK}" stroke-width="3.4"/>
        <line x1="1.5" y1="27" x2="42.5" y2="27" stroke="${INK}" stroke-width="3.2" stroke-linecap="round"/>
        <line x1="22" y1="1.5" x2="22" y2="27" stroke="${INK}" stroke-width="3.2" stroke-linecap="round"/>
      </g>
    </g>
  </svg>`;
}

function buildDragTouchSvg(): string {
  return `<svg class="gesture-svg gesture-drag-touch" data-scene="drag-touch" viewBox="0 0 220 124" fill="none" aria-hidden="true">
    <g class="gesture-track">
      <path d="M 34 38 Q 110 80 186 38" stroke="${FILL}" stroke-width="12" stroke-linecap="round"/>
      <path d="M 48 24 L 31 37 L 45 53" stroke="${FILL}" stroke-width="11" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M 172 24 L 189 37 L 175 53" stroke="${FILL}" stroke-width="11" stroke-linecap="round" stroke-linejoin="round"/>

      <path d="M 38 40 Q 110 80 182 40" stroke="${INK}" stroke-width="3.6" stroke-linecap="round" stroke-dasharray="2 10.5"/>
      <path d="M 48 24 L 31 37 L 45 53" stroke="${INK}" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M 172 24 L 189 37 L 175 53" stroke="${INK}" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/>
    </g>

    <!-- Stylized pointing hand gliding left-right -->
    <g class="gesture-actor-drag">
      <g transform="translate(86 24)">
        <circle cx="19" cy="10" r="11" fill="${CORAL}" fill-opacity="0.32" class="gesture-touch-pulse"/>
        <path d="M 13.5 34 L 13.5 11.5 C 13.5 7.4 16.5 4.8 19.5 4.8 C 22.5 4.8 25.2 7.4 25.2 11.5 L 25.2 26.5 C 27.6 25.5 31.2 26.6 32.3 29.5 C 34.8 28.8 38.2 30.2 39 33.4 C 41.3 33.4 43.8 35.6 43.8 39.2 L 43.8 49.5 C 43.8 59.8 36.2 66.5 26 66.5 C 16.6 66.5 11 60.8 7.5 52.8 L 3.4 43.4 C 1.9 40 3.4 36.3 6.5 35.2 C 9.3 34.2 11.8 35.7 13.5 38.4 Z" fill="${FILL}" stroke="${FILL}" stroke-width="7" stroke-linejoin="round"/>
        <path d="M 13.5 34 L 13.5 11.5 C 13.5 7.4 16.5 4.8 19.5 4.8 C 22.5 4.8 25.2 7.4 25.2 11.5 L 25.2 26.5 C 27.6 25.5 31.2 26.6 32.3 29.5 C 34.8 28.8 38.2 30.2 39 33.4 C 41.3 33.4 43.8 35.6 43.8 39.2 L 43.8 49.5 C 43.8 59.8 36.2 66.5 26 66.5 C 16.6 66.5 11 60.8 7.5 52.8 L 3.4 43.4 C 1.9 40 3.4 36.3 6.5 35.2 C 9.3 34.2 11.8 35.7 13.5 38.4 Z" fill="${FILL}" stroke="${INK}" stroke-width="3.3" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M 16.2 12 C 16.2 9.4 17.6 7.8 19.4 7.8 C 21.2 7.8 22.5 9.4 22.5 12 L 22.5 15.6 L 16.2 15.6 Z" fill="${CORAL}"/>
        <line x1="25.2" y1="26.5" x2="25.2" y2="36.5" stroke="${INK}" stroke-width="2.6" stroke-linecap="round"/>
        <line x1="32.3" y1="29.5" x2="32.3" y2="38.5" stroke="${INK}" stroke-width="2.6" stroke-linecap="round"/>
        <line x1="39" y1="33.4" x2="39" y2="41.2" stroke="${INK}" stroke-width="2.6" stroke-linecap="round"/>
      </g>
    </g>
  </svg>`;
}

/**
 * Gyro drag scene: a hand-held phone rocking left/right between two curved
 * tilt arcs. Deliberately no sliding track or finger/mouse actor: the device
 * itself is the controller.
 */
function buildDragGyroSvg(): string {
  return `<svg class="gesture-svg gesture-drag-gyro" data-scene="drag-gyro" viewBox="0 0 220 132" fill="none" aria-hidden="true">
    <!-- Left rocking arc: white sticker halo + ink dashed arc + arrow caps -->
    <g class="gesture-gyro-arc gesture-gyro-arc-left">
      <path d="M 60 42 Q 34 66 60 90" stroke="${FILL}" stroke-width="11.5" stroke-linecap="round"/>
      <path d="M 52 50 L 61 40 L 70 50" stroke="${FILL}" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M 52 82 L 61 92 L 70 82" stroke="${FILL}" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M 58 44 Q 38 66 58 88" stroke="${INK}" stroke-width="3.3" stroke-linecap="round" stroke-dasharray="2 8.5"/>
      <path d="M 52 50 L 61 40 L 70 50" stroke="${INK}" stroke-width="3.3" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M 52 82 L 61 92 L 70 82" stroke="${INK}" stroke-width="3.3" stroke-linecap="round" stroke-linejoin="round"/>
    </g>

    <!-- Right rocking arc -->
    <g class="gesture-gyro-arc gesture-gyro-arc-right">
      <path d="M 160 42 Q 186 66 160 90" stroke="${FILL}" stroke-width="11.5" stroke-linecap="round"/>
      <path d="M 150 50 L 159 40 L 168 50" stroke="${FILL}" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M 150 82 L 159 92 L 168 82" stroke="${FILL}" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M 162 44 Q 182 66 162 88" stroke="${INK}" stroke-width="3.3" stroke-linecap="round" stroke-dasharray="2 8.5"/>
      <path d="M 150 50 L 159 40 L 168 50" stroke="${INK}" stroke-width="3.3" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M 150 82 L 159 92 L 168 82" stroke="${INK}" stroke-width="3.3" stroke-linecap="round" stroke-linejoin="round"/>
    </g>

    <!-- Coral/gold rocking energy ticks above & below the phone -->
    <g class="gesture-gyro-ticks">
      <path d="M 99 16 L 93 8" stroke="${FILL}" stroke-width="6.5" stroke-linecap="round"/>
      <path d="M 121 16 L 127 8" stroke="${FILL}" stroke-width="6.5" stroke-linecap="round"/>
      <path d="M 99 16 L 93 8" stroke="${CORAL}" stroke-width="3" stroke-linecap="round"/>
      <path d="M 121 16 L 127 8" stroke="${GOLD}" stroke-width="3" stroke-linecap="round"/>
    </g>

    <!-- Hand-held phone rocking around its lower pivot -->
    <g class="gesture-actor-rock">
      <g transform="translate(82 26)">
        <rect x="0" y="0" width="56" height="82" rx="13" fill="${FILL}" stroke="${FILL}" stroke-width="7"/>
        <rect x="1.5" y="1.5" width="53" height="79" rx="11.5" fill="${FILL}" stroke="${INK}" stroke-width="3.4"/>
        <rect x="7" y="11" width="42" height="55" rx="5.5" fill="${CORAL}" stroke="${INK}" stroke-width="2.6"/>
        <path d="M 13 25 L 25 15" stroke="${FILL}" stroke-width="2.8" stroke-linecap="round" opacity="0.9"/>
        <line x1="22" y1="74" x2="34" y2="74" stroke="${INK}" stroke-width="3.1" stroke-linecap="round"/>
      </g>
    </g>
  </svg>`;
}

function buildFlipPointerSvg(isTouch: boolean): string {
  const actor = isTouch
    ? `<g transform="translate(82 48)">
        <path d="M 13.5 34 L 13.5 11.5 C 13.5 7.4 16.5 4.8 19.5 4.8 C 22.5 4.8 25.2 7.4 25.2 11.5 L 25.2 26.5 C 27.6 25.5 31.2 26.6 32.3 29.5 C 34.8 28.8 38.2 30.2 39 33.4 C 41.3 33.4 43.8 35.6 43.8 39.2 L 43.8 49.5 C 43.8 59.8 36.2 66.5 26 66.5 C 16.6 66.5 11 60.8 7.5 52.8 L 3.4 43.4 C 1.9 40 3.4 36.3 6.5 35.2 C 9.3 34.2 11.8 35.7 13.5 38.4 Z" fill="${FILL}" stroke="${FILL}" stroke-width="7" stroke-linejoin="round"/>
        <path d="M 13.5 34 L 13.5 11.5 C 13.5 7.4 16.5 4.8 19.5 4.8 C 22.5 4.8 25.2 7.4 25.2 11.5 L 25.2 26.5 C 27.6 25.5 31.2 26.6 32.3 29.5 C 34.8 28.8 38.2 30.2 39 33.4 C 41.3 33.4 43.8 35.6 43.8 39.2 L 43.8 49.5 C 43.8 59.8 36.2 66.5 26 66.5 C 16.6 66.5 11 60.8 7.5 52.8 L 3.4 43.4 C 1.9 40 3.4 36.3 6.5 35.2 C 9.3 34.2 11.8 35.7 13.5 38.4 Z" fill="${FILL}" stroke="${INK}" stroke-width="3.3" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M 16.2 12 C 16.2 9.4 17.6 7.8 19.4 7.8 C 21.2 7.8 22.5 9.4 22.5 12 L 22.5 15.6 L 16.2 15.6 Z" fill="${CORAL}"/>
        <line x1="25.2" y1="26.5" x2="25.2" y2="36.5" stroke="${INK}" stroke-width="2.6" stroke-linecap="round"/>
        <line x1="32.3" y1="29.5" x2="32.3" y2="38.5" stroke="${INK}" stroke-width="2.6" stroke-linecap="round"/>
      </g>`
    : `<g transform="translate(86 52)">
        <rect x="0" y="0" width="42" height="60" rx="21" fill="${FILL}" stroke="${FILL}" stroke-width="7"/>
        <path d="M 21 1.5 C 10.2 1.5 1.5 10.2 1.5 21 L 1.5 25.5 L 21 25.5 Z" fill="${CORAL}"/>
        <path d="M 21 1.5 C 31.8 1.5 40.5 10.2 40.5 21 L 40.5 25.5 L 21 25.5 Z" fill="${FILL}"/>
        <rect x="1.5" y="1.5" width="39" height="57" rx="19.5" stroke="${INK}" stroke-width="3.4"/>
        <line x1="1.5" y1="25.5" x2="40.5" y2="25.5" stroke="${INK}" stroke-width="3.1" stroke-linecap="round"/>
        <line x1="21" y1="1.5" x2="21" y2="25.5" stroke="${INK}" stroke-width="3.1" stroke-linecap="round"/>
      </g>`;

  const sceneKey = isTouch ? 'flip-touch' : 'flip-pointer';
  return `<svg class="gesture-svg ${isTouch ? 'gesture-flip-touch' : 'gesture-flip-pointer'}" data-scene="${sceneKey}" viewBox="0 0 200 152" fill="none" aria-hidden="true">
    <!-- Upward curved dashed toss arrow with white sticker halo -->
    <g class="gesture-track">
      <path d="M 96 120 Q 74 74 106 28" stroke="${FILL}" stroke-width="12" stroke-linecap="round"/>
      <path d="M 88 35 L 107 24 L 116 44" stroke="${FILL}" stroke-width="11" stroke-linecap="round" stroke-linejoin="round"/>

      <path d="M 95 117 Q 74 74 105 30" stroke="${INK}" stroke-width="3.6" stroke-linecap="round" stroke-dasharray="2 10"/>
      <path d="M 88 35 L 107 24 L 116 44" stroke="${INK}" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/>
    </g>

    <!-- Playful coral & gold motion spark burst at the arrow tip -->
    <g class="gesture-spark">
      <path d="M 118 14 L 122 6" stroke="${FILL}" stroke-width="7" stroke-linecap="round"/>
      <path d="M 129 22 L 138 17" stroke="${FILL}" stroke-width="7" stroke-linecap="round"/>
      <path d="M 130 34 L 139 35" stroke="${FILL}" stroke-width="7" stroke-linecap="round"/>

      <path d="M 118 14 L 122 6" stroke="${CORAL}" stroke-width="3.4" stroke-linecap="round"/>
      <path d="M 129 22 L 138 17" stroke="${GOLD}" stroke-width="3.4" stroke-linecap="round"/>
      <path d="M 130 34 L 139 35" stroke="${CORAL}" stroke-width="3.4" stroke-linecap="round"/>
    </g>

    <!-- Upward flick actor -->
    <g class="gesture-actor-flick">
      ${actor}
    </g>
  </svg>`;
}

/**
 * Gyro flip scene: a hand-held phone given a quick upward wrist-flick, with
 * wobble/shake ticks around the device instead of a pointer sliding on a track.
 */
function buildFlipGyroSvg(): string {
  return `<svg class="gesture-svg gesture-flip-gyro" data-scene="flip-gyro" viewBox="0 0 220 156" fill="none" aria-hidden="true">
    <!-- Upward curved flick arc with sticker halo -->
    <g class="gesture-track">
      <path d="M 132 122 Q 148 76 122 30" stroke="${FILL}" stroke-width="12" stroke-linecap="round"/>
      <path d="M 106 46 L 119 26 L 138 37" stroke="${FILL}" stroke-width="11" stroke-linecap="round" stroke-linejoin="round"/>

      <path d="M 132 120 Q 148 76 123 32" stroke="${INK}" stroke-width="3.6" stroke-linecap="round" stroke-dasharray="2 10"/>
      <path d="M 106 46 L 119 26 L 138 37" stroke="${INK}" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/>
    </g>

    <!-- Wrist-flick energy bursts -->
    <g class="gesture-spark">
      <path d="M 98 18 L 91 9" stroke="${FILL}" stroke-width="7" stroke-linecap="round"/>
      <path d="M 86 28 L 75 22" stroke="${FILL}" stroke-width="7" stroke-linecap="round"/>
      <path d="M 98 18 L 91 9" stroke="${CORAL}" stroke-width="3.4" stroke-linecap="round"/>
      <path d="M 86 28 L 75 22" stroke="${GOLD}" stroke-width="3.4" stroke-linecap="round"/>
    </g>

    <!-- Shake/wobble ticks flanking the flicking phone -->
    <g class="gesture-gyro-shake">
      <path d="M 66 104 L 54 110" stroke="${FILL}" stroke-width="7" stroke-linecap="round"/>
      <path d="M 68 122 L 56 130" stroke="${FILL}" stroke-width="7" stroke-linecap="round"/>
      <path d="M 164 100 L 176 106" stroke="${FILL}" stroke-width="7" stroke-linecap="round"/>
      <path d="M 162 118 L 174 126" stroke="${FILL}" stroke-width="7" stroke-linecap="round"/>
      <path d="M 66 104 L 54 110" stroke="${INK}" stroke-width="3.2" stroke-linecap="round"/>
      <path d="M 68 122 L 56 130" stroke="${INK}" stroke-width="3.2" stroke-linecap="round"/>
      <path d="M 164 100 L 176 106" stroke="${INK}" stroke-width="3.2" stroke-linecap="round"/>
      <path d="M 162 118 L 174 126" stroke="${INK}" stroke-width="3.2" stroke-linecap="round"/>
    </g>

    <!-- Upward wrist-flick phone (portrait device, no hand/mouse track) -->
    <g class="gesture-actor-phone-flick">
      <g transform="translate(84 60)">
        <rect x="0" y="0" width="52" height="78" rx="12" fill="${FILL}" stroke="${FILL}" stroke-width="7"/>
        <rect x="1.5" y="1.5" width="49" height="75" rx="10.5" fill="${FILL}" stroke="${INK}" stroke-width="3.4"/>
        <rect x="6.5" y="10.5" width="39" height="52" rx="5" fill="${CORAL}" stroke="${INK}" stroke-width="2.5"/>
        <path d="M 12 24 L 23 14" stroke="${FILL}" stroke-width="2.7" stroke-linecap="round" opacity="0.9"/>
        <line x1="20" y1="70" x2="32" y2="70" stroke="${INK}" stroke-width="3.1" stroke-linecap="round"/>
      </g>
    </g>
  </svg>`;
}

export function getHintScene(stage: GestureHintStage, modality: GestureModality): GestureHintScene {
  let svg: string;
  if (stage === 'drag') {
    if (modality === 'gyro') svg = buildDragGyroSvg();
    else if (modality === 'touch') svg = buildDragTouchSvg();
    else svg = buildDragPointerSvg();
  } else if (modality === 'gyro') {
    svg = buildFlipGyroSvg();
  } else {
    svg = buildFlipPointerSvg(modality === 'touch');
  }
  return { key: `${stage}:${modality}`, stage, modality, svg };
}

function detectPointerCoarse(win: Window): boolean {
  try {
    if (win.matchMedia?.('(pointer: coarse)').matches) return true;
    if ('ontouchstart' in win && navigator.maxTouchPoints > 0) return true;
  } catch {
    // Ignore restricted environment.
  }
  return false;
}

function detectMobileHint(): boolean {
  try {
    const uaData = (navigator as unknown as { userAgentData?: { mobile?: boolean } }).userAgentData;
    if (uaData && typeof uaData.mobile === 'boolean') return uaData.mobile;
    const ua = navigator.userAgent || '';
    return /Mobi|Android|iPhone|iPad|iPod|HarmonyOS|MicroMessenger/i.test(ua);
  } catch {
    return false;
  }
}

function hasWeChatAccelerometer(win: Window): boolean {
  try {
    const wx = (win as unknown as { wx?: { startAccelerometer?: unknown; onAccelerometerChange?: unknown } }).wx;
    return !!wx && typeof wx.startAccelerometer === 'function' && typeof wx.onAccelerometerChange === 'function';
  } catch {
    return false;
  }
}

function needsExplicitSensorPermission(win: Window): boolean {
  try {
    const orient = (win as unknown as { DeviceOrientationEvent?: { requestPermission?: unknown } })
      .DeviceOrientationEvent;
    const motion = (win as unknown as { DeviceMotionEvent?: { requestPermission?: unknown } })
      .DeviceMotionEvent;
    return (
      typeof orient?.requestPermission === 'function' || typeof motion?.requestPermission === 'function'
    );
  } catch {
    return false;
  }
}

function snapshotKey(env: GestureEnvironmentSnapshot): string {
  return `${env.width}x${env.height}|${env.pointer}|${env.touchPoints}|${env.formFactor}|${env.gyroSupported}|${env.gyroPermission}|${env.gyroEnabled}`;
}

/**
 * Live device/input environment monitor. Reads DOM/BOM APIs only when available
 * and notifies immediately on every relevant change (no polling, no timers).
 */
export class GestureEnvironmentMonitor {
  private snapshot: GestureEnvironmentSnapshot;
  private listeners = new Set<(env: GestureEnvironmentSnapshot) => void>();
  private cleanups: Array<() => void> = [];
  private pointerOverride: PointerKind | null = null;
  private gyroEnabled = false;
  private gyroSupportedOverride: boolean | null = null;
  private gyroPermissionOverride: GyroPermission | null = null;
  private permissionProbe: GyroPermission | null = null;
  private permissionStatuses: PermissionStatus[] = [];
  private disposed = false;

  constructor() {
    this.snapshot = this.read();
    this.bind();
    void this.probePermissions();
  }

  public getSnapshot(): GestureEnvironmentSnapshot {
    return this.snapshot;
  }

  public subscribe(listener: (env: GestureEnvironmentSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  public setGyroEnabled(enabled: boolean): void {
    if (enabled) {
      // The host only reports GYRO after a successful enable, so it is
      // authoritative even when browser sensor sniffing is inconclusive.
      this.gyroEnabled = true;
      this.gyroSupportedOverride = true;
      this.gyroPermissionOverride = 'granted';
    } else {
      this.gyroEnabled = false;
    }
    this.refresh();
  }

  public setGyroPermission(permission: GyroPermission): void {
    if (this.gyroPermissionOverride === permission && this.permissionProbe === null) return;
    this.gyroPermissionOverride = permission;
    this.refresh();
  }

  public refresh(): void {
    if (this.disposed) return;
    const next = this.read();
    if (snapshotKey(next) === snapshotKey(this.snapshot)) return;
    this.snapshot = next;
    for (const listener of this.listeners) listener(next);
  }

  public dispose(): void {
    this.disposed = true;
    for (const cleanup of this.cleanups) cleanup();
    this.cleanups.length = 0;
    for (const status of this.permissionStatuses) {
      try {
        status.onchange = null;
      } catch {
        // Ignore non-writable status handlers.
      }
    }
    this.permissionStatuses = [];
    this.listeners.clear();
  }

  private read(): GestureEnvironmentSnapshot {
    if (typeof window === 'undefined') {
      return deriveGestureEnvironment({
        width: 1,
        height: 1,
        pointer: 'fine',
        gyroSupported: false,
        gyroEnabled: false,
      });
    }

    const win = window;
    let width = 1;
    let height = 1;
    try {
      const vv = win.visualViewport;
      width = Math.round(vv?.width || win.innerWidth || 1);
      height = Math.round(vv?.height || win.innerHeight || 1);
    } catch {
      // Ignore restricted environment.
    }

    const initialCoarse = detectPointerCoarse(win);
    const pointer: PointerKind = this.pointerOverride ?? (initialCoarse ? 'coarse' : 'fine');
    let touchPoints = 0;
    try {
      touchPoints = navigator.maxTouchPoints || 0;
    } catch {
      touchPoints = 0;
    }
    const mobileHint = detectMobileHint();

    const hasWebSensor =
      (() => {
        try {
          return 'DeviceOrientationEvent' in win || 'DeviceMotionEvent' in win;
        } catch {
          return false;
        }
      })();
    const hasWxSensor = hasWeChatAccelerometer(win);
    const mightHaveHardware =
      mobileHint || pointer === 'coarse' || touchPoints > 0 || hasWxSensor;
    const detectedGyroSupported = (hasWebSensor && mightHaveHardware) || hasWxSensor;
    const gyroSupported = this.gyroSupportedOverride ?? detectedGyroSupported;
    const explicitPermission = needsExplicitSensorPermission(win);
    const fallbackPermission: GyroPermission = !gyroSupported
      ? 'unsupported'
      : explicitPermission
        ? 'prompt'
        : 'granted';
    const gyroPermission: GyroPermission = !gyroSupported
      ? 'unsupported'
      : (this.gyroPermissionOverride ?? this.permissionProbe ?? fallbackPermission);

    return deriveGestureEnvironment({
      width,
      height,
      pointer,
      touchPoints,
      mobileHint,
      gyroSupported,
      gyroPermission,
      gyroEnabled: this.gyroEnabled && gyroSupported,
    });
  }

  private bind(): void {
    if (typeof window === 'undefined') return;
    const win = window;

    const onResize = () => this.refresh();
    win.addEventListener('resize', onResize, { passive: true });
    this.cleanups.push(() => win.removeEventListener('resize', onResize));
    try {
      win.visualViewport?.addEventListener('resize', onResize, { passive: true });
      const vv = win.visualViewport;
      this.cleanups.push(() => vv?.removeEventListener('resize', onResize));
    } catch {
      // Ignore missing visualViewport.
    }
    win.addEventListener('orientationchange', onResize, { passive: true });
    this.cleanups.push(() => win.removeEventListener('orientationchange', onResize));
    try {
      const orientation = win.screen?.orientation;
      if (orientation?.addEventListener) {
        orientation.addEventListener('change', onResize);
        this.cleanups.push(() => orientation.removeEventListener('change', onResize));
      }
    } catch {
      // Ignore missing screen.orientation.
    }

    const onPointerDown = (e: PointerEvent) => {
      const kind: PointerKind = e.pointerType === 'mouse' ? 'fine' : 'coarse';
      if (this.pointerOverride === kind) return;
      this.pointerOverride = kind;
      this.refresh();
    };
    win.addEventListener('pointerdown', onPointerDown, { capture: true, passive: true });
    this.cleanups.push(() => win.removeEventListener('pointerdown', onPointerDown, { capture: true }));

    const onTouchStart = () => {
      if (this.pointerOverride === 'coarse') return;
      this.pointerOverride = 'coarse';
      this.refresh();
    };
    win.addEventListener('touchstart', onTouchStart, { capture: true, passive: true });
    this.cleanups.push(() => win.removeEventListener('touchstart', onTouchStart, { capture: true }));

    try {
      const mq = win.matchMedia?.('(pointer: coarse)');
      if (mq?.addEventListener) {
        const onMq = () => {
          this.pointerOverride = null;
          this.refresh();
        };
        mq.addEventListener('change', onMq);
        this.cleanups.push(() => mq.removeEventListener('change', onMq));
      }
    } catch {
      // Ignore matchMedia restrictions.
    }
  }

  private async probePermissions(): Promise<void> {
    if (typeof navigator === 'undefined' || !navigator.permissions?.query) return;
    const states: PermissionState[] = [];
    for (const name of ['accelerometer', 'gyroscope'] as const) {
      try {
        const status = await navigator.permissions.query({
          name: name as PermissionName,
        });
        if (this.disposed) return;
        states.push(status.state);
        this.permissionStatuses.push(status);
        try {
          status.addEventListener('change', this.onPermissionStatusChange);
        } catch {
          status.onchange = this.onPermissionStatusChange;
        }
      } catch {
        // Browser does not know this permission name; ignore.
      }
    }
    if (this.disposed || states.length === 0) return;
    if (states.includes('denied')) this.permissionProbe = 'denied';
    else if (states.every((state) => state === 'granted')) this.permissionProbe = 'granted';
    else this.permissionProbe = 'prompt';
    this.refresh();
  }

  private readonly onPermissionStatusChange = (): void => {
    if (this.disposed || this.permissionStatuses.length === 0) return;
    const states = this.permissionStatuses.map((status) => status.state);
    if (states.includes('denied')) this.permissionProbe = 'denied';
    else if (states.every((state) => state === 'granted')) this.permissionProbe = 'granted';
    else this.permissionProbe = 'prompt';
    this.refresh();
  };
}

export interface GestureHintControllerOptions {
  forcedStage?: GestureHintStage | null;
  /** Default true: `?hint=drag|flip` forces a stage for QA/preview. */
  respectUrlHint?: boolean;
  bootDelayMs?: number;
  flipFollowupDelayMs?: number;
  idleThresholdMs?: number;
  idleNudgeIntervalMs?: number;
  loopShowDurationMs?: number;
}

const DEFAULT_BOOT_DELAY_MS = 1400;
const DEFAULT_FLIP_FOLLOWUP_DELAY_MS = 4500;
const DEFAULT_IDLE_THRESHOLD_MS = 12000;
const DEFAULT_IDLE_NUDGE_INTERVAL_MS = 24000;
const DEFAULT_LOOP_SHOW_DURATION_MS = 5600;

export class GestureHintController {
  private readonly el: HTMLElement;
  private readonly monitor: GestureEnvironmentMonitor;
  private readonly unsubscribe: () => void;
  private readonly options: Required<Omit<GestureHintControllerOptions, 'forcedStage'>>;

  private suppressed = false;
  private visible = false;
  private currentStage: GestureHintStage | null = null;
  private renderedKey = '';

  private hasTilted = false;
  private hasFlipped = false;
  private lastActivityMs = 0;
  private lastShownMs = 0;

  private bootTimer: number | null = null;
  private flipFollowupTimer: number | null = null;
  private hideTimer: number | null = null;
  private idleInterval: number | null = null;
  private readonly forcedStage: GestureHintStage | null;

  constructor(mountEl: HTMLElement, options: GestureHintControllerOptions = {}) {
    this.options = {
      respectUrlHint: options.respectUrlHint ?? true,
      bootDelayMs: options.bootDelayMs ?? DEFAULT_BOOT_DELAY_MS,
      flipFollowupDelayMs: options.flipFollowupDelayMs ?? DEFAULT_FLIP_FOLLOWUP_DELAY_MS,
      idleThresholdMs: options.idleThresholdMs ?? DEFAULT_IDLE_THRESHOLD_MS,
      idleNudgeIntervalMs: options.idleNudgeIntervalMs ?? DEFAULT_IDLE_NUDGE_INTERVAL_MS,
      loopShowDurationMs: options.loopShowDurationMs ?? DEFAULT_LOOP_SHOW_DURATION_MS,
    };
    this.forcedStage =
      options.forcedStage !== undefined
        ? options.forcedStage
        : this.options.respectUrlHint
          ? resolveForcedHintFromUrl()
          : null;

    this.el = document.createElement('div');
    this.el.className = 'gesture-hint';
    this.el.setAttribute('aria-hidden', 'true');
    mountEl.appendChild(this.el);

    this.monitor = new GestureEnvironmentMonitor();
    this.unsubscribe = this.monitor.subscribe((env) => this.handleEnvironmentChange(env));
    this.syncEnvironmentAttributes(this.monitor.getSnapshot());

    this.lastActivityMs = performance.now();
    this.lastShownMs = 0;

    if (this.forcedStage) {
      this.show(this.forcedStage, false);
      return;
    }

    // Stage 1: Appear gently ~1.4s after boot if player hasn't tilted/dragged yet.
    this.bootTimer = window.setTimeout(() => {
      this.bootTimer = null;
      if (!this.hasTilted && !this.suppressed) {
        this.show('drag', false);
      }
    }, this.options.bootDelayMs);

    // Periodic gentle idle nudge if user has been idle >12s.
    this.idleInterval = window.setInterval(() => {
      if (this.suppressed || this.visible) return;
      const now = performance.now();
      const idleMs = now - this.lastActivityMs;
      const sinceShownMs = now - this.lastShownMs;
      if (idleMs >= this.options.idleThresholdMs && sinceShownMs >= this.options.idleNudgeIntervalMs) {
        const nextStage: GestureHintStage = this.hasTilted ? 'flip' : 'drag';
        this.show(nextStage, true);
      }
    }, 2000);
  }

  public getEnvironment(): GestureEnvironmentSnapshot {
    return this.monitor.getSnapshot();
  }

  public getModality(): GestureModality {
    return resolveGestureModality(this.monitor.getSnapshot());
  }

  /** Accepts either `InputMode` (`TOUCH`/`GYRO`) or lowercase forms. */
  public setInputMode(mode: GestureInputMode): void {
    const enabled = mode === 'GYRO' || mode === 'gyro';
    this.monitor.setGyroEnabled(enabled);
    if (this.visible && this.currentStage) this.renderSvg(this.currentStage);
  }

  public setGyroEnabled(enabled: boolean): void {
    this.monitor.setGyroEnabled(enabled);
    if (this.visible && this.currentStage) this.renderSvg(this.currentStage);
  }

  public setGyroPermission(permission: GyroPermission): void {
    this.monitor.setGyroPermission(permission);
    if (this.visible && this.currentStage) this.renderSvg(this.currentStage);
  }

  public setSuppressed(suppressed: boolean): void {
    this.suppressed = suppressed;
    if (suppressed) {
      this.hide();
    } else {
      this.lastActivityMs = performance.now();
    }
  }

  /** Called when the player drags/tilts the pan or presses a movement key. */
  public notifyTiltOrDrag(): void {
    if (this.forcedStage) return;
    this.lastActivityMs = performance.now();
    if (this.visible) {
      this.hide();
    }
    if (!this.hasTilted) {
      this.hasTilted = true;
      this.clearBootTimer();
      // Schedule Stage 2 flip hint after a few seconds of cooking if they haven't flipped yet.
      if (!this.hasFlipped && this.flipFollowupTimer === null) {
        this.flipFollowupTimer = window.setTimeout(() => {
          this.flipFollowupTimer = null;
          if (!this.hasFlipped && !this.suppressed) {
            this.show('flip', true);
          }
        }, this.options.flipFollowupDelayMs);
      }
    }
  }

  /** Called when the player flips / tosses the pan. */
  public notifyFlip(): void {
    if (this.forcedStage) return;
    this.lastActivityMs = performance.now();
    this.hasTilted = true;
    this.hasFlipped = true;
    this.clearBootTimer();
    this.clearFlipFollowupTimer();
    if (this.visible) {
      this.hide();
    }
  }

  /** Called on any non-pan interaction (flame tap, preset swap, key press, etc.). */
  public notifyInteraction(): void {
    if (this.forcedStage) return;
    this.lastActivityMs = performance.now();
    if (this.visible) {
      this.hide();
    }
  }

  /** Deterministically display a specific stage (useful for preview/testing). */
  public show(stage: GestureHintStage, autoFade = true): void {
    if (this.suppressed && !this.forcedStage) return;
    this.currentStage = stage;
    this.renderSvg(stage);
    this.visible = true;
    this.lastShownMs = performance.now();
    this.el.dataset.stage = stage;
    this.el.classList.add('is-visible');

    this.clearHideTimer();
    if (autoFade) {
      this.hideTimer = window.setTimeout(() => {
        this.hideTimer = null;
        this.hide();
      }, this.options.loopShowDurationMs);
    }
  }

  public hide(): void {
    this.clearHideTimer();
    this.visible = false;
    this.el.classList.remove('is-visible');
  }

  public dispose(): void {
    this.unsubscribe();
    this.monitor.dispose();
    this.clearBootTimer();
    this.clearFlipFollowupTimer();
    this.clearHideTimer();
    if (this.idleInterval !== null) {
      window.clearInterval(this.idleInterval);
      this.idleInterval = null;
    }
    this.el.remove();
  }

  private handleEnvironmentChange(env: GestureEnvironmentSnapshot): void {
    this.syncEnvironmentAttributes(env);
    if (this.visible && this.currentStage) {
      this.renderSvg(this.currentStage);
    }
  }

  private syncEnvironmentAttributes(env: GestureEnvironmentSnapshot): void {
    this.el.dataset.device = env.formFactor;
    this.el.dataset.pointer = env.pointer;
    this.el.dataset.gyroSupported = env.gyroSupported ? '1' : '0';
    this.el.dataset.gyroPermission = env.gyroPermission;
    this.el.dataset.gyroEnabled = env.gyroEnabled ? '1' : '0';
    this.el.dataset.modality = resolveGestureModality(env);
  }

  private renderSvg(stage: GestureHintStage): void {
    const env = this.monitor.getSnapshot();
    const modality = resolveGestureModality(env);
    const scene = getHintScene(stage, modality);
    const key = `${scene.key}:${env.formFactor}`;
    if (this.renderedKey === key) return;
    this.renderedKey = key;
    this.el.dataset.modality = modality;
    this.el.dataset.scene = scene.key;
    this.el.innerHTML = scene.svg;
  }

  private clearBootTimer(): void {
    if (this.bootTimer !== null) {
      window.clearTimeout(this.bootTimer);
      this.bootTimer = null;
    }
  }

  private clearFlipFollowupTimer(): void {
    if (this.flipFollowupTimer !== null) {
      window.clearTimeout(this.flipFollowupTimer);
      this.flipFollowupTimer = null;
    }
  }

  private clearHideTimer(): void {
    if (this.hideTimer !== null) {
      window.clearTimeout(this.hideTimer);
      this.hideTimer = null;
    }
  }
}
