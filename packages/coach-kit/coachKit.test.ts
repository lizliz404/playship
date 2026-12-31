import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MemoryCoachStorage,
  buildCutoutPath,
  dragPreview,
  createCoachEngine,
  createConditionalTipRegistry,
  createNudgeTracker,
  type CoachEvent,
  type CoachRect,
} from './coachKit.ts';

const rect = (left = 10, top = 20, width = 80, height = 40): CoachRect => ({ left, top, width, height });

test('3-step action -> delayed note -> action sequence emits full funnel and persists seenKey', () => {
  const storage = new MemoryCoachStorage();
  const events: CoachEvent[] = [];
  let clock = 1000;
  let target = rect(10, 20, 60, 40);
  const coach = createCoachEngine({
    storage,
    now: () => clock,
    onEvent: (ev) => events.push(ev),
  });

  const started = coach.start({
    id: 'intro-l1',
    seenKey: 'l1_done',
    steps: [
      { id: 'tap-1', verb: 'action', resolveTarget: () => target, acceptAction: (id) => id === 'col-2' },
      { id: 'watch-slots', verb: 'note', delayMs: 500, minHoldMs: 400, maxHoldMs: 3000, resolveTarget: () => rect(0, 0, 200, 30) },
      { id: 'tap-2', verb: 'action', resolveTarget: () => target, acceptAction: (id) => id.startsWith('col-') },
    ],
  });
  assert.equal(started, true);
  assert.equal(coach.getSnapshot().visible, true);
  assert.equal(coach.getSnapshot().spotlight, true);
  assert.equal(coach.getSnapshot().lockMode, 'soft');

  // Soft lock lets player try another action without hard-blocking, logs soft-miss.
  assert.equal(coach.canPerformAction('col-0'), true);
  assert.equal(coach.notifyAction('col-0'), false);
  assert.equal(events.at(-1)?.type, 'blocked_tap');
  assert.equal(events.at(-1)?.reason, 'soft-miss');

  // Valid action advances to delayed note.
  clock += 200;
  assert.equal(coach.notifyAction('col-2'), true);
  let snap = coach.getSnapshot();
  assert.equal(snap.waiting, true);
  assert.equal(snap.visible, false);

  // Stray tap during delay cannot swallow the note.
  assert.equal(coach.dismiss('tap'), false);

  // Reveal note after delayMs.
  clock += 500;
  snap = coach.tick(500);
  assert.equal(snap.visible, true);
  assert.equal(snap.spotlight, false);

  // Stray tap inside minHoldMs (400ms) cannot swallow the note.
  coach.tick(200);
  assert.equal(coach.dismiss('tap'), false);

  // Tap after minHoldMs advances cleanly to step 3.
  coach.tick(250);
  assert.equal(coach.dismiss('tap'), true);
  target = rect(90, 20, 60, 40);
  snap = coach.tick(16);
  assert.equal(snap.step?.id, 'tap-2');
  assert.deepEqual(snap.targetRect, target);

  // Finishing marks seenKey so re-start is suppressed.
  assert.equal(coach.notifyAction('col-1'), true);
  assert.equal(coach.getSnapshot().active, false);
  assert.equal(coach.seen.has('l1_done'), true);
  assert.equal(coach.start({ id: 'intro-l1', seenKey: 'l1_done', steps: [{ id: 'x', verb: 'read' }] }), false);
  assert.deepEqual(
    events.map((e) => e.type),
    ['shown', 'step', 'blocked_tap', 'step', 'dismiss', 'step', 'done'],
  );
});

test('strict lock blocks invalid actions and reports strict-lock telemetry', () => {
  const events: CoachEvent[] = [];
  const coach = createCoachEngine({
    storage: new MemoryCoachStorage(),
    onEvent: (ev) => events.push(ev),
  });
  coach.start({
    id: 'strict-seq',
    steps: [{ id: 'must-tap', verb: 'action', lockMode: 'strict', acceptAction: (id) => id === 'ok' }],
  });
  assert.equal(coach.canPerformAction('bad'), false);
  assert.equal(coach.notifyAction('bad'), false);
  assert.equal(events.at(-1)?.reason, 'strict-lock');
  assert.equal(coach.canPerformAction('ok'), true);
  assert.equal(coach.notifyAction('ok'), true);
  assert.equal(coach.getSnapshot().active, false);
});

test('revalidate rollback clears seenKey so drifted lessons retry cleanly', () => {
  const storage = new MemoryCoachStorage();
  const events: CoachEvent[] = [];
  let drifted = false;
  const coach = createCoachEngine({
    storage,
    onEvent: (ev) => events.push(ev),
  });
  coach.seen.mark('slide-lesson');
  coach.start(
    {
      id: 'slide',
      seenKey: 'slide-lesson',
      steps: [{ id: 's1', verb: 'action', revalidate: () => (drifted ? 'rollback' : 'ok') }],
    },
    { force: true },
  );
  drifted = true;
  const snap = coach.tick(16);
  assert.equal(snap.active, false);
  assert.equal(coach.seen.has('slide-lesson'), false);
  assert.equal(events.at(-1)?.type, 'rollback');
});

test('note auto-advances on maxHoldMs timeout and skips remain idempotent', () => {
  const coach = createCoachEngine({ storage: new MemoryCoachStorage(), defaultMaxHoldMs: 1000 });
  coach.start({
    id: 'auto-note',
    steps: [{ id: 'n1', verb: 'note' }],
  });
  assert.equal(coach.tick(600).active, true);
  assert.equal(coach.tick(450).active, false);

  coach.start({
    id: 'skip-seq',
    seenKey: 'skipped',
    steps: [{ id: 'a1', verb: 'action' }],
  });
  assert.equal(coach.dismiss('skip'), true);
  assert.equal(coach.seen.has('skipped'), true);
  assert.equal(coach.dismiss('skip'), false);
});

test('ConditionalTipRegistry enforces per-run dedupe, cooldown and lifetime cap', () => {
  let clock = 0;
  const coach = createCoachEngine({ storage: new MemoryCoachStorage(), now: () => clock });
  const fired: string[] = [];
  const registry = createConditionalTipRegistry(coach.seen, {
    now: () => clock,
    onTip: (id, count) => fired.push(`${id}#${count}`),
  });

  registry.register({
    id: 'stuck',
    maxSeen: 2,
    oncePerRun: true,
    cooldownMs: 5000,
    when: () => true,
    buildSequence: () => ({ id: 'tip-stuck', steps: [{ id: 's', verb: 'note', maxHoldMs: 100 }] }),
  });

  // First run fires once.
  assert.equal(registry.evaluate(coach), 'stuck');
  assert.equal(registry.evaluate(coach), null); // active + oncePerRun
  coach.tick(150);
  assert.equal(registry.evaluate(coach), null); // still oncePerRun

  // New run inside cooldown does not fire.
  registry.resetRun();
  clock = 2000;
  assert.equal(registry.evaluate(coach), null);

  // New run past cooldown fires second (final) lifetime time.
  clock = 6000;
  assert.equal(registry.evaluate(coach), 'stuck');
  coach.tick(150);

  // Third attempt blocked by maxSeen = 2.
  registry.resetRun();
  clock = 20000;
  assert.equal(registry.evaluate(coach), null);
  assert.deepEqual(fired, ['stuck#1', 'stuck#2']);
});

test('drag preview has a stationary grip, a bounded pull and a silent return', () => {
  const samples = Array.from({ length: 101 }, (_, i) => dragPreview(i / 100));
  assert.ok(samples.every(x => x >= 0 && x <= 1));
  assert.ok(samples.slice(0, 23).every(x => x === 0));
  assert.ok(samples.slice(52, 64).every(x => x === 1));
  assert.ok(samples.slice(79).every(x => x === 0));
  assert.ok(samples.slice(1, 53).every((x, i) => x >= samples[i]!));
  assert.ok(samples.slice(64).every((x, i) => x <= samples[i + 63]!));
  assert.equal(dragPreview(Number.NaN), 0);
  assert.equal(dragPreview(-0.5), 0);
  assert.equal(dragPreview(1.5), 0);
});

test('NudgeTracker throttles rapid triggers and buildCutoutPath clamps radius', () => {
  let clock = 100;
  const tracker = createNudgeTracker(300, () => clock);
  assert.equal(tracker.shouldTrigger('col-1'), true);
  clock = 250;
  assert.equal(tracker.shouldTrigger('col-1'), false);
  assert.equal(tracker.shouldTrigger('col-2'), true);
  clock = 450;
  assert.equal(tracker.shouldTrigger('col-1'), true);

  const path = buildCutoutPath(390, 844, rect(20, 40, 10, 8), 4, 30);
  assert.match(path, /^M0 0H390V844H0Z /);
  // Clamped radius = min(30, (10+8)/2=9, (8+8)/2=8) = 8
  assert.match(path, /A8 8 0 0 1/);
});
