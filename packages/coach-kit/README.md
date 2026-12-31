# Studio Coach Kit (`coach-kit`)

Shared, zero-dependency micro-coaching engine bridging `shell-kit` (entry screen) and `gesture-kit` (modality-adaptive gesture icon).

## Why it exists

Classic puzzle micro-coaching combines four verbs (`action`, `note`, `point`, `read`), an SVG `evenodd` cutout spotlight, conditional one-shot tips, and wrong-input nudge feedback. Most ad-hoc copies fail in production because they:

1. Hard-lock a single target even when another valid opening move exists (`lockMode: 'strict'` vs `'soft'`).
2. Swallow dismissible notes on stray mid-action taps (`minHoldMs` grace window fixes this).
3. Drop funnel telemetry silently (first-class `onEvent` emits `shown`, `step`, `done`, `dismiss`, `blocked_tap`, `rollback`, `tip`, `nudge`).
4. Forget to retry when board state drifts mid-coach (`revalidate() => 'rollback'` clears `seenKey` cleanly).
5. Force walls of localized text instead of wordless-first visual emphasis (`text` is optional).

## Files

- `coachKit.ts` — pure TS state machine, `SeenStore`, `ConditionalTipRegistry`, `NudgeTracker`, `buildCutoutPath`, wordless input-adaptive `mountDragCue` + `dragPreview` rehearsal curve, and optional DOM overlay adapter.
- `coach-kit.css` — overlay, cutout ring, hand bob, `--ck-tx`-clamped bubble, input-adaptive drag-cue choreography (approach, press, pull, release burst, silent reset), sticker/box nudge keyframes, and `prefers-reduced-motion` fallbacks.
- `coachKit.test.ts` — Node-runnable unit tests.
- `sync.mjs` — vendor into a game repo with SHA-256 drift checking.
- `index.ts` — package barrel export.

## Commands

```bash
node --experimental-strip-types --test packages/coach-kit/coachKit.test.ts

node packages/coach-kit/sync.mjs <game-dir>
node packages/coach-kit/sync.mjs <game-dir> --check
```

## Minimal integration

```ts
import '../vendor/coach-kit/coach-kit.css';
import { createCoachEngine, mountCoachOverlay } from '../vendor/coach-kit/coachKit';

const coach = createCoachEngine({
  onEvent: (ev) => telemetry.track(`coach_${ev.type}`, ev),
});
const overlay = mountCoachOverlay(document.body, coach);

coach.start({
  id: 'first-move',
  seenKey: 'intro:first-move',
  steps: [
    {
      id: 'pick-valid',
      verb: 'action',
      resolveTarget: () => targetRect(),
      acceptAction: (id) => isValidFirstMove(id),
    },
    {
      id: 'watch-slot',
      verb: 'note',
      delayMs: 500,
      minHoldMs: 400,
      maxHoldMs: 5000,
      resolveTarget: () => slotRect(),
    },
  ],
});

// Each animation frame:
overlay.render(coach.tick(dtMs));
```
