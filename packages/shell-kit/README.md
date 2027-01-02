# Shell Kit (`packages/shell-kit`)

Reusable **Intro & Shell Kit** built around Playship's 5-Dimension Intro Bar:
**impressive, captivating, eye-catching, interesting, tempting**.

Zero dependencies. Pure CSS (`shell.css`) + pure TypeScript models and SSR-safe DOM controllers.

## Files

- `shell.css` — themed t=0ms boot curtain, live-canvas-behind-glass kinetic title/CTA framing, and minimalist AAA glass settings drawer (`prefers-reduced-motion` + safe-area inset aware).
- `bootCurtain.ts` — `createBootCurtainModel`, `mountBootCurtain`, `buildIntroHeroSpec`, `mountIntroHero`.
- `settingsSheet.ts` — `createSettingsModel`, `mountSettingsSheet`, `DEFAULT_SETTINGS_STATE`, `SETTINGS_LABELS`.
- `index.ts` — barrel exports.
- `shellKit.test.ts` — unit tests runnable via `node --test`.

## Usage

```ts
import 'playship/shell-kit/shell.css';
import {
  createSettingsModel,
  mountBootCurtain,
  mountIntroHero,
  mountSettingsSheet,
} from 'playship/shell-kit';

const curtain = mountBootCurtain({
  title: 'STAR DRIFT',
  tagline: 'ORBIT · DODGE · SURVIVE',
  theme: { bg: '#0b1018', accent: '#ff6b2b', accent2: '#ffd166' },
});
curtain.setProgress(0.65);
// once first canvas frame is ready:
await curtain.reveal();

const hero = mountIntroHero({
  title: 'STAR DRIFT',
  eyebrow: 'ARCADE RUNNER',
  hook: 'Weave through solar debris. Beat your best run.',
  ctaLabel: 'PLAY',
  microHint: 'TAP OR SPACE',
  onStart: () => {
    hero.setVisible(false);
    game.startHuman(true);
  },
});

const settings = createSettingsModel({}, { storage: host.storage });
const sheet = mountSettingsSheet({
  model: settings,
  onRestart: () => game.restart(),
  onReturnToTitle: () => game.returnToTitle(),
});
```

## Intro Bar Checklist

1. **Zero flash at t=0ms**: match `--sk-bg` to the game's first-frame sky/horizon color.
2. **Live canvas behind glass**: never cover the center viewport with a dim modal slab.
3. **Zero wall-of-text**: `buildIntroHeroSpec()` flags eyebrows > 4 words, hooks > 10 words, and CTAs > 4 words.
4. **Instant tactile temptation**: `>= 48px` hit target, spring hover/press, subtle shimmer sweep.
5. **Minimalist settings**: Music, SFX, Lang, Speed/Quality, Restart, Return to Title — zero fragmented sub-knobs.
