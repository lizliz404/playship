import assert from 'node:assert/strict';
import test from 'node:test';
import {
  GLOBAL_CRITIC_HANDLE_KEY,
  GLOBAL_GAME_HOST_KEY,
  LEGACY_PIG_FEED_HOOK_KEY,
  adaptLegacyFeedHook,
  adaptLegacyRuntime,
  bindRuntimeToHost,
  createDefaultWebHost,
  createMemoryStorage,
  installGameHost,
  normalizeSnapshot,
  resolveGameHost,
  type CriticHostHandle,
  type GameRuntimeApi,
} from './index.ts';

function makeRuntime(stateOverride: Partial<{ phase: string; score: number; best: number; muted: boolean }> = {}) {
  const log: string[] = [];
  let phase = stateOverride.phase ?? 'title';
  let score = stateOverride.score ?? 0;
  let best = stateOverride.best ?? 42;
  let muted = stateOverride.muted ?? false;

  const runtime: GameRuntimeApi<{ lane: number }> = {
    lifecycle: {
      startDemo() {
        phase = 'playing';
        log.push('startDemo');
      },
      startHuman(continueRun) {
        phase = 'playing';
        log.push(`startHuman:${Boolean(continueRun)}`);
      },
      setPaused(paused) {
        phase = paused ? 'paused' : 'playing';
        log.push(`setPaused:${paused}`);
      },
    },
    audio: {
      setMuted(m) {
        muted = m;
        log.push(`setMuted:${m}`);
      },
      unlockAudio() {
        log.push('unlockAudio');
      },
    },
    critic: {
      getState() {
        return {
          phase,
          score,
          best,
          over: phase === 'gameover',
          inPlay: phase === 'playing',
          audioMuted: muted,
          assetsReady: true,
          meta: { lane: 2 },
        };
      },
    },
  };
  return { runtime, log, setScore: (n: number) => { score = n; best = Math.max(best, n); } };
}

test('createMemoryStorage handles get/set/remove cleanly', () => {
  const s = createMemoryStorage();
  assert.equal(s.getItem('k'), null);
  s.setItem('k', 'v');
  assert.equal(s.getItem('k'), 'v');
  s.removeItem?.('k');
  assert.equal(s.getItem('k'), null);
});

test('resolveGameHost defaults to web host with external share enabled', () => {
  const host = resolveGameHost({ globalObject: {} });
  assert.equal(host.target, 'web');
  assert.equal(host.share.disableExternalShare, false);
  assert.equal(host.isLegacy, false);
  host.storage.setItem('hi', '1');
  assert.equal(host.storage.getItem('hi'), '1');
});

test('installGameHost + bindRuntimeToHost wires lifecycle, audio, storage, score, share, and critic snapshot', () => {
  const g: Record<string, unknown> = {};
  const events: string[] = [];
  const mem = createMemoryStorage();
  let attached: GameRuntimeApi<{ lane: number }> | null = null;

  const disposeHost = installGameHost(
    {
      target: 'taptap',
      storage: mem,
      share: { disableExternalShare: true },
      onReady: () => events.push('ready'),
      onRunEnd: (score, result) => events.push(`end:${score}:${result ?? 'none'}`),
      onActed: (action) => events.push(`acted:${action}`),
      onStep: (dt) => events.push(`step:${dt}`),
      onAttach: (rt) => {
        attached = rt;
        events.push('attached');
      },
    },
    g,
  );

  assert.ok(g[GLOBAL_GAME_HOST_KEY]);
  const host = resolveGameHost<{ lane: number }>({ globalObject: g });
  assert.equal(host.target, 'taptap');
  assert.equal(host.share.disableExternalShare, true);
  assert.equal(host.storage, mem);

  const { runtime, log, setScore } = makeRuntime();
  const detach = bindRuntimeToHost(host, runtime);

  // Calling onReady again is idempotent
  host.lifecycle.onReady();
  assert.deepEqual(events, ['attached', 'ready']);
  assert.ok(attached);

  // Critic handle installed on global object
  const critic = g[GLOBAL_CRITIC_HANDLE_KEY] as CriticHostHandle<{ lane: number }>;
  assert.ok(critic);
  assert.equal(critic.target, 'critic');
  assert.equal(critic.getState().phase, 'title');

  // Lifecycle & audio through critic handle
  critic.lifecycle.startHuman(true);
  critic.audio.unlockAudio();
  critic.audio.setMuted(true);
  setScore(128);
  assert.equal(critic.getState().score, 128);
  assert.equal(critic.getState().best, 128);
  assert.equal(critic.getState().audioMuted, true);
  assert.equal(critic.getState().meta?.lane, 2);

  host.score.onActed('jump');
  host.score.onRunEnd(128, 'completed');
  host.lifecycle.onStep(0.016);
  assert.ok(events.includes('acted:jump'));
  assert.ok(events.includes('end:128:completed'));
  assert.ok(events.includes('step:0.016'));
  assert.deepEqual(log, ['startHuman:true', 'unlockAudio', 'setMuted:true']);

  // Clean detach & dispose
  detach();
  assert.equal(g[GLOBAL_CRITIC_HANDLE_KEY], undefined);
  disposeHost();
  assert.equal(g[GLOBAL_GAME_HOST_KEY], undefined);
});

test('adaptLegacyFeedHook seamlessly adapts __PIG_FEED_HOOK__ games', () => {
  const g: Record<string, unknown> = {};
  const calls: string[] = [];
  let legacyBest = 0;

  g[LEGACY_PIG_FEED_HOOK_KEY] = {
    disableExternalShare: true,
    storage: createMemoryStorage(),
    onReady: () => calls.push('legacyReady'),
    onCrash: (m: number) => calls.push(`legacyCrash:${m}`),
    onActed: (a: string) => calls.push(`legacyAct:${a}`),
    onAttach: (api: { startDemo: () => void; getState: () => { score?: number } }) => {
      api.startDemo();
      legacyBest = api.getState().score ?? 0;
    },
  };

  const host = resolveGameHost({ globalObject: g });
  assert.equal(host.isLegacy, true);
  assert.equal(host.share.disableExternalShare, true);

  const { runtime } = makeRuntime({ score: 77 });
  bindRuntimeToHost(host, runtime);
  host.score.onActed('move');
  host.score.onRunEnd(77);

  assert.equal(legacyBest, 77);
  assert.deepEqual(calls, ['legacyReady', 'legacyAct:move', 'legacyCrash:77']);
});

test('adaptLegacyRuntime and normalizeSnapshot convert flat meters/bestMeters state', () => {
  const legacyRuntime = adaptLegacyRuntime({
    startDemo() {},
    startHuman() {},
    setPaused() {},
    setMuted() {},
    unlockAudio() {},
    getState: () => ({ phase: 'gameover', meters: 320, bestMeters: 500, weightKg: 82 }),
  });

  const snap = legacyRuntime.critic.getState();
  assert.equal(snap.score, 320);
  assert.equal(snap.best, 500);
  assert.equal(snap.over, true);
  assert.equal(snap.inPlay, false);
  assert.equal(snap.meta?.weightKg, 82);

  const direct = normalizeSnapshot({ phase: 'playing', meters: 15 });
  assert.equal(direct.score, 15);
  assert.equal(direct.best, 15);
  assert.equal(direct.inPlay, true);

  const webHost = createDefaultWebHost('toy');
  assert.equal(webHost.share?.disableExternalShare, true);

  const adapted = adaptLegacyFeedHook({ disableExternalShare: true }, 'douyin');
  assert.equal(adapted.target, 'douyin');
  assert.equal(adapted.share?.disableExternalShare, true);
});
