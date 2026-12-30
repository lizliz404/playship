/**
 * Zero-asset WebAudio foley for the share sheet: thermal printer stepper ticks,
 * serrated paper rip, rubber-stamp slam, and a polaroid shutter/eject whir.
 *
 * All sounds are synthesized from one tiny white-noise buffer + oscillators, so
 * there are no network requests and no audio assets to load. The AudioContext
 * is created lazily inside a user gesture and shared by every effect.
 */

export interface TactileSfxOptions {
  /** Optional pre-existing context (e.g. a game's shared AudioContext). */
  context?: AudioContext | null;
  /** Factory used when no context is injected; returns null when unavailable. */
  createContext?: () => AudioContext | null;
  /** When true, effects are silently skipped. */
  isMuted?: () => boolean;
}

const NOISE_BUFFER_SEC = 0.5;

function defaultCreateContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    return new Ctor();
  } catch {
    return null;
  }
}

export class TactileSfx {
  private ctx: AudioContext | null;
  private noiseBuffer: AudioBuffer | null = null;
  private readonly createContext: () => AudioContext | null;
  private readonly isMuted: () => boolean;
  private readonly injectedContext: boolean;

  constructor(options: TactileSfxOptions = {}) {
    this.ctx = options.context ?? null;
    this.injectedContext = Boolean(options.context);
    this.createContext = options.createContext ?? defaultCreateContext;
    this.isMuted = options.isMuted ?? (() => false);
  }

  /** Call from a user gesture to unlock audio before the first animated print. */
  public unlock(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume?.().catch(() => {});
    }
  }

  public dispose(): void {
    if (this.ctx && !this.injectedContext) {
      void this.ctx.close?.().catch(() => {});
    }
    this.ctx = null;
    this.noiseBuffer = null;
  }

  private ensureContext(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const created = this.createContext();
    if (!created) return null;
    this.ctx = created;
    return created;
  }

  private ready(): AudioContext | null {
    if (this.isMuted()) return null;
    const ctx = this.ensureContext();
    if (!ctx) return null;
    if (ctx.state === 'suspended') {
      void ctx.resume?.().catch(() => {});
    }
    return ctx;
  }

  private getNoise(ctx: AudioContext): AudioBuffer | null {
    if (this.noiseBuffer) return this.noiseBuffer;
    try {
      const length = Math.max(1, Math.floor(ctx.sampleRate * NOISE_BUFFER_SEC));
      const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i += 1) {
        data[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = buffer;
      return buffer;
    } catch {
      return null;
    }
  }

  /** Short toothed stepper tick as one receipt line prints (18–34 ms). */
  public playStepper(lineIndex = 0): void {
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;
    const jitter = ((lineIndex * 37) % 7) * 14;
    try {
      const osc = ctx.createOscillator();
      osc.type = 'square';
      osc.frequency.setValueAtTime(1850 + jitter, now);
      osc.frequency.exponentialRampToValueAtTime(930 + jitter, now + 0.022);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(0.035, now + 0.002);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.03);
      osc.connect(g).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.034);
    } catch {
      // Audio graph failures must never break the share UI.
    }

    const noise = this.getNoise(ctx);
    if (!noise) return;
    try {
      const src = ctx.createBufferSource();
      src.buffer = noise;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(2600 + jitter, now);
      filter.Q.setValueAtTime(3.8, now);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(0.05, now + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.026);
      src.connect(filter).connect(g).connect(ctx.destination);
      src.start(now, Math.random() * 0.4, 0.03);
    } catch {
      // Ignore.
    }
  }

  /** A single perforation tooth tearing apart; pitch follows step, gain follows speed. */
  public playTear(step = 0, speed = 0.5): void {
    const ctx = this.ready();
    if (!ctx) return;
    const noise = this.getNoise(ctx);
    if (!noise) return;
    const now = ctx.currentTime;
    const gain = 0.035 + Math.max(0, Math.min(1, speed)) * 0.075;
    const base = 1600 + ((step * 173) % 900);
    try {
      const src = ctx.createBufferSource();
      src.buffer = noise;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.setValueAtTime(1.8, now);
      bp.frequency.setValueAtTime(base, now);
      bp.frequency.exponentialRampToValueAtTime(base * 0.55, now + 0.045);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(gain, now + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);
      src.connect(bp).connect(g).connect(ctx.destination);
      src.start(now, Math.random() * 0.35, 0.06);
    } catch {
      // Ignore.
    }
  }

  /** Serrated paper rip: filtered noise sweep ending in one sharp snap. */
  public playPaperRip(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;
    const noise = this.getNoise(ctx);
    if (!noise) return;
    try {
      const src = ctx.createBufferSource();
      src.buffer = noise;
      src.loop = true;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(2200, now);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.setValueAtTime(2.4, now);
      bp.frequency.setValueAtTime(1150, now);
      bp.frequency.exponentialRampToValueAtTime(4900, now + 0.16);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(0.16, now + 0.012);
      g.gain.setValueAtTime(0.13, now + 0.12);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.19);
      src.connect(hp).connect(bp).connect(g).connect(ctx.destination);
      src.start(now);
      src.stop(now + 0.2);

      // Final tooth snap.
      const snap = ctx.createBufferSource();
      snap.buffer = noise;
      const snapHp = ctx.createBiquadFilter();
      snapHp.type = 'highpass';
      snapHp.frequency.setValueAtTime(3200, now + 0.165);
      const sg = ctx.createGain();
      sg.gain.setValueAtTime(0.0001, now);
      sg.gain.setValueAtTime(0.0001, now + 0.16);
      sg.gain.exponentialRampToValueAtTime(0.14, now + 0.166);
      sg.gain.exponentialRampToValueAtTime(0.0001, now + 0.185);
      snap.connect(snapHp).connect(sg).connect(ctx.destination);
      snap.start(now, 0.05, 0.2);
    } catch {
      // Ignore.
    }
  }

  /** Rubber stamp slam: 110→42 Hz thump + tiny low-passed slappy transient. */
  public playStamp(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;
    try {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(118, now);
      osc.frequency.exponentialRampToValueAtTime(42, now + 0.09);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(0.26, now + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);
      osc.connect(g).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.12);
    } catch {
      // Ignore.
    }

    const noise = this.getNoise(ctx);
    if (!noise) return;
    try {
      const src = ctx.createBufferSource();
      src.buffer = noise;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(900, now);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.12, now);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.03);
      src.connect(lp).connect(g).connect(ctx.destination);
      src.start(now, 0.12, 0.035);
    } catch {
      // Ignore.
    }
  }

  /** Polaroid shutter click + short eject motor whir. */
  public playShutter(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;
    const noise = this.getNoise(ctx);
    if (noise) {
      try {
        const click = ctx.createBufferSource();
        click.buffer = noise;
        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.setValueAtTime(1800, now);
        const cg = ctx.createGain();
        cg.gain.setValueAtTime(0.12, now);
        cg.gain.exponentialRampToValueAtTime(0.0001, now + 0.014);
        click.connect(hp).connect(cg).connect(ctx.destination);
        click.start(now, 0.2, 0.02);
      } catch {
        // Ignore.
      }
    }
    try {
      const motor = ctx.createOscillator();
      motor.type = 'sawtooth';
      motor.frequency.setValueAtTime(214, now + 0.02);
      motor.frequency.linearRampToValueAtTime(228, now + 0.12);
      motor.frequency.linearRampToValueAtTime(218, now + 0.38);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(1150, now);
      lp.Q.setValueAtTime(2, now);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.setValueAtTime(0.0001, now + 0.018);
      g.gain.exponentialRampToValueAtTime(0.045, now + 0.04);
      g.gain.setValueAtTime(0.038, now + 0.3);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.42);
      motor.connect(lp).connect(g).connect(ctx.destination);
      motor.start(now);
      motor.stop(now + 0.44);
    } catch {
      // Ignore.
    }
  }

  /** Soft UI tab tick. */
  public playTab(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;
    try {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(760, now);
      osc.frequency.exponentialRampToValueAtTime(520, now + 0.035);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(0.05, now + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);
      osc.connect(g).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.06);
    } catch {
      // Ignore.
    }
  }
}

