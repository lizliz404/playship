import test from 'node:test';
import assert from 'node:assert/strict';
import { loadRuntime } from './helpers/runtime-loader.mjs';
import { createMockWx, createRewardedAdHarness } from './helpers/mock-wx.mjs';

const runtime = await loadRuntime();
const {
  attachAudioLifecycle,
  capsuleAwareLeft,
  deterministicSample,
  fnv1a32,
  GameClubManager,
  isShareCardAspect,
  OpenDataBridge,
  parseLaunchOptions,
  readSafeArea,
  RewardedAdGate,
  RuntimeErrorReporter,
  sanitizeErrorText,
  ShareAndInvite,
  Telemetry,
  validateLaunchQuery,
  VersionedStorage,
  wxKeyValueStorage,
} = runtime;

test('safeArea uses modern wx APIs and capsule without legacy fallback', () => {
  const mock = createMockWx();
  let legacyCalls = 0;
  mock.api.getSystemInfoSync = () => { legacyCalls += 1; return { platform: 'android' }; };
  const snap = readSafeArea(mock.api);
  assert.equal(legacyCalls, 0);
  assert.equal(snap.width, 390);
  assert.equal(snap.height, 844);
  assert.equal(snap.dpr, 2);
  assert.equal(snap.safeTop, 44);
  assert.equal(snap.safeBottom, 34);
  assert.equal(snap.capsuleBottom, 80);
  assert.equal(snap.capsuleLeft, 293);
  assert.equal(snap.platform, 'ios');
  assert.equal(snap.sdkVersion, '3.7.0');
  assert.equal(snap.isDesktop, false);
  assert.equal(snap.hasNotch, true);
  assert.equal(capsuleAwareLeft(64, 10, 293, 10), 10);
});

test('safeArea centralizes a single legacy getSystemInfoSync fallback', () => {
  let legacyCalls = 0;
  const mock = createMockWx({
    getWindowInfo: undefined,
    getDeviceInfo: undefined,
    getAppBaseInfo: undefined,
    getMenuButtonBoundingClientRect: undefined,
    getSystemInfoSync: () => {
      legacyCalls += 1;
      return { windowWidth: 500, windowHeight: 900, pixelRatio: 1.5, statusBarHeight: 20, platform: 'windows', language: 'zh_CN', SDKVersion: '3.0.0' };
    },
  });
  const snap = readSafeArea(mock.api);
  assert.equal(legacyCalls, 1);
  assert.equal(snap.width, 500);
  assert.equal(snap.height, 900);
  assert.equal(snap.safeTop, 20);
  assert.equal(snap.platform, 'windows');
  assert.equal(snap.isDesktop, true);
  assert.equal(snap.capsule.width, 87);
});

test('audioLifecycle pauses on hide/interruption and unlocks/resumes on foreground recovery', () => {
  const mock = createMockWx();
  const calls = [];
  const handle = attachAudioLifecycle({
    unlock: () => calls.push('unlock'),
    pause: () => calls.push('pause'),
    resume: () => calls.push('resume'),
    shouldResume: () => true,
  }, mock.api);
  mock.fire('Hide');
  assert.equal(handle.hidden, true);
  assert.deepEqual(calls, ['pause']);
  mock.fire('AudioInterruptionEnd');
  assert.deepEqual(calls, ['pause']);
  mock.fire('Show');
  assert.deepEqual(calls, ['pause', 'unlock', 'resume']);
  mock.fire('AudioInterruptionBegin');
  assert.equal(handle.interrupted, true);
  mock.fire('AudioInterruptionEnd');
  assert.deepEqual(calls, ['pause', 'unlock', 'resume', 'pause', 'unlock', 'resume']);
  handle.destroy();
  mock.fire('Show');
  assert.deepEqual(calls, ['pause', 'unlock', 'resume', 'pause', 'unlock', 'resume']);
});

test('versionedStorage writes envelopes, migrates versions, recovers corrupt JSON, and reads legacy keys', () => {
  const mock = createMockWx();
  const adapter = wxKeyValueStorage(mock.api);
  const store = new VersionedStorage(adapter, 'save', { version: 2, defaultValue: { count: 0 }, now: () => 123 });
  store.write({ count: 2 });
  assert.deepEqual(JSON.parse(mock.storage.get('save')), { v: 2, updatedAt: 123, data: { count: 2 } });
  assert.deepEqual(store.read(), { count: 2 });

  mock.storage.set('migrate', JSON.stringify({ v: 1, updatedAt: 1, data: { score: 3 } }));
  const migrated = new VersionedStorage(adapter, 'migrate', {
    version: 3,
    defaultValue: {},
    migrations: { 1: (data) => ({ ...data, mid: true }), 2: (data) => ({ ...data, score: data.score * 2 }) },
    now: () => 456,
  });
  assert.deepEqual(migrated.read(), { score: 6, mid: true });
  assert.equal(JSON.parse(mock.storage.get('migrate')).v, 3);

  mock.storage.set('corrupt', '{not json');
  const corrupt = new VersionedStorage(adapter, 'corrupt', { version: 1, defaultValue: () => ({ ok: false }) });
  assert.deepEqual(corrupt.read(), { ok: false });

  mock.storage.set('legacyScore', JSON.stringify({ score: 9 }));
  const legacy = new VersionedStorage(adapter, 'newScore', { version: 1, defaultValue: { score: 0 }, legacyKeys: ['legacyScore'] });
  assert.deepEqual(legacy.read(), { score: 9 });
  assert.equal(JSON.parse(mock.storage.get('newScore')).v, 1);

  mock.storage.set('legacyRaw', 'raw-value');
  const rawLegacy = new VersionedStorage(adapter, 'rawNew', {
    version: 1,
    defaultValue: '',
    legacyKeys: ['legacyRaw'],
    legacyReader: (key, raw) => key === 'legacyRaw' ? raw.toUpperCase() : undefined,
  });
  assert.equal(rawLegacy.read(), 'RAW-VALUE');
});

test('shareAndInvite registers 5:4 share handlers, normalizes payloads, and strictly validates launch query', () => {
  let appMessageHandler;
  let timelineHandler;
  const mock = createMockWx({
    onShareAppMessage: (cb) => { appMessageHandler = cb; },
    onShareTimeline: (cb) => { timelineHandler = cb; },
  });
  const share = new ShareAndInvite(mock.api, { title: '头脑冲刺', imageUrl: 'assets/share-5x4.png', query: '' }, true);
  assert.equal(mock.shareMenus[0].withShareTicket, true);
  assert.deepEqual(mock.shareMenus[0].menus, ['shareAppMessage', 'shareTimeline']);
  share.update({ title: '  好友\n挑战  ', imageUrl: 'assets/share-5x4.png', query: 'ch=abc' });
  assert.deepEqual(appMessageHandler(), { title: '好友 挑战', imageUrl: 'assets/share-5x4.png', query: 'ch=abc' });
  assert.deepEqual(timelineHandler().query, 'ch=abc');
  assert.equal(share.share(), true);
  assert.equal(mock.sharedPayloads.length, 1);
  assert.equal(isShareCardAspect(500, 400), true);
  assert.equal(isShareCardAspect(400, 400), false);

  const rules = {
    ch: { required: true, maxLength: 12, pattern: /^[a-z0-9_-]+$/i },
    mode: { oneOf: ['add', 'mix'] },
  };
  const valid = validateLaunchQuery({ ch: 'abc-1', mode: 'add' }, rules);
  assert.equal(valid.ok, true);
  const invalid = validateLaunchQuery({ ch: 'bad!', mode: 'other', extra: 'x' }, rules);
  assert.equal(invalid.ok, false);
  assert.ok(invalid.errors.includes('pattern:ch'));
  assert.ok(invalid.errors.includes('enum:mode'));
  assert.ok(invalid.errors.includes('unknown:extra'));
  mock.api.getLaunchOptionsSync = () => ({ scene: 1007, query: { ch: 'abc' }, shareTicket: 'ticket' });
  const launch = parseLaunchOptions(mock.api, { ch: { required: true } });
  assert.equal(launch.ok, true);
  assert.equal(launch.scene, 1007);
  assert.equal(launch.query.ch, 'abc');
});

async function showAd(harness, options = {}) {
  const mock = createMockWx({ createRewardedVideoAd: () => harness.ad });
  let now = 1000;
  const gate = new RewardedAdGate(mock.api, { adUnitId: 'ad-1', cooldownMs: 1000, perRunCap: 1, now: () => now, ...options });
  const result = await gate.show();
  return { gate, result, advance: (ms) => { now += ms; }, mock };
}

test('adGate distinguishes completed reward, enforces cooldown and per-run cap', async () => {
  const harness = createRewardedAdHarness({ closeResult: { isEnded: true } });
  const { gate, result, advance } = await showAd(harness);
  assert.equal(result.outcome, 'completed');
  assert.equal(result.rewarded, true);
  assert.equal(gate.state, 'cooldown');
  assert.equal(gate.stats.completed, 1);
  const second = await gate.show();
  assert.equal(second.outcome, 'cooldown');
  advance(1001);
  assert.equal(gate.state, 'idle');
  const third = await gate.show();
  assert.equal(third.outcome, 'cap_reached');
});

test('adGate distinguishes closed_early and does not reward', async () => {
  const harness = createRewardedAdHarness({ closeResult: { isEnded: false } });
  const { result } = await showAd(harness);
  assert.equal(result.outcome, 'closed_early');
  assert.equal(result.rewarded, false);
});

test('adGate handles no-fill as graceful unavailable state', async () => {
  const harness = createRewardedAdHarness({ loadError: { errCode: 1004, errMsg: 'no fill' } });
  const { gate, result } = await showAd(harness);
  assert.equal(result.outcome, 'no_fill');
  assert.equal(result.rewarded, false);
  assert.equal(gate.state, 'unavailable');
  assert.equal(gate.canOffer(), false);
});

test('adGate reports unavailable when rewarded video cannot be created', async () => {
  const mock = createMockWx({ createRewardedVideoAd: undefined });
  const gate = new RewardedAdGate(mock.api, { adUnitId: 'missing' });
  assert.equal(gate.state, 'unavailable');
  const result = await gate.show();
  assert.equal(result.outcome, 'unavailable');
});

test('gameClub is menu-only, capsule-aware, and rebuilds on resize', () => {
  const buttons = [];
  const mock = createMockWx({
    createGameClubButton: (options) => {
      const button = { options, shown: false, destroyed: false, show() { this.shown = true; }, hide() { this.shown = false; }, destroy() { this.destroyed = true; } };
      buttons.push(button);
      return button;
    },
  });
  const manager = new GameClubManager(mock.api, { width: 400, margin: 10 });
  manager.showForMenu();
  assert.equal(buttons.length, 1);
  assert.equal(buttons[0].shown, true);
  assert.equal(buttons[0].options.style.left, 10);
  assert.equal(buttons[0].options.style.top, 90);
  manager.hideForGameplay();
  assert.equal(buttons[0].shown, false);
  mock.fire('WindowResize', { windowWidth: 390, windowHeight: 844 });
  assert.equal(buttons.length, 2);
  assert.equal(buttons[0].destroyed, true);
  manager.showForMenu();
  assert.equal(buttons[1].shown, true);
  manager.destroy();
  assert.equal(buttons[1].destroyed, true);
});

test('openDataBridge sanitizes typed messages, publishes wxgame scores, and no-ops offline', () => {
  const mock = createMockWx();
  const bridge = new OpenDataBridge(mock.api, { scoreKey: 'best_score', now: () => 2000 });
  assert.equal(bridge.post({ type: 'x', nested: { a: 1, drop: () => true }, missing: undefined }), true);
  assert.equal(mock.posted.length, 1);
  assert.equal(mock.posted[0].nested.a, 1);
  assert.equal('drop' in mock.posted[0].nested, false);
  assert.equal('missing' in mock.posted[0], false);

  assert.equal(bridge.publishScore(12.9, undefined, { streak: 4 }), true);
  const cloudValue = JSON.parse(mock.cloudWrites[0].KVDataList[0].value);
  assert.equal(cloudValue.wxgame.score, 12);
  assert.equal(cloudValue.wxgame.update_time, 2);
  assert.equal(cloudValue.streak, 4);
  assert.equal(mock.posted[1].type, 'scorePublished');
  assert.equal(bridge.showFriendRank(320, 240, 2), true);
  assert.equal(bridge.showGroupRank('', 320, 240, 2), false);

  const offline = createMockWx({ getOpenDataContext: undefined });
  const offlineBridge = new OpenDataBridge(offline.api);
  assert.equal(offlineBridge.post({ type: 'x' }), false);
});

test('telemetry uses deterministic FNV-1a sampling, funnel helper, sanitization, and reportAnalytics fail-safe', () => {
  assert.equal(fnv1a32('brainrush'), fnv1a32('brainrush'));
  assert.notEqual(fnv1a32('a'), fnv1a32('b'));
  assert.equal(deterministicSample('anything', 0), false);
  assert.equal(deterministicSample('anything', 1), true);

  const mock = createMockWx();
  const telemetry = new Telemetry(mock.api, { samplingKey: 'force', sampleRate: 1 });
  assert.equal(telemetry.sampleRate, 1);
  assert.equal(telemetry.funnel('run_start', { score: 1.23456, win: true, token: 'secret', note: 'ok' }), true);
  assert.equal(mock.reports.length, 1);
  assert.equal(mock.reports[0].eventId, 'run_start');
  assert.equal(mock.reports[0].data.score, 1.235);
  assert.equal(mock.reports[0].data.win, 1);
  assert.equal('token' in mock.reports[0].data, false);
  assert.equal(telemetry.funnel('not_a_stage'), false);

  let key = 'k';
  while (deterministicSample(key, 0.15)) key += 'x';
  const unsampled = new Telemetry(mock.api, { samplingKey: key, sampleRate: 0.15 });
  assert.equal(unsampled.sampledIn, false);
  assert.equal(unsampled.track('wx_open'), false);

  const fallback = createMockWx({
    reportAnalytics: () => { throw new Error('offline'); },
  });
  const fallbackTelemetry = new Telemetry(fallback.api, { samplingKey: 'force', sampleRate: 1 });
  assert.equal(fallbackTelemetry.track('wx_open', undefined, true), true);
  assert.equal(fallback.legacyReports.length, 1);
  assert.equal(new Telemetry(createMockWx().api).sampleRate, 0.15);
});

test('runtimeErrors captures wx errors in a ring buffer and sanitizes query tokens before reporting', () => {
  const mock = createMockWx();
  const reporter = new RuntimeErrorReporter(mock.api, { version: '1.0.1', ringSize: 2 });
  mock.fire('Error', 'boom?token=secret-token&ok=1');
  assert.equal(reporter.recent().length, 1);
  assert.equal(mock.reports[0].eventId, 'error_uncaught');
  assert.ok(!JSON.stringify(mock.reports[0]).includes('secret-token'));
  assert.ok(mock.reports[0].data.message.includes('[redacted]'));

  reporter.capture('manual', new Error('manual {"token":"abc"}'));
  reporter.capture('manual', 'third?access_token=xyz');
  assert.equal(reporter.recent().length, 2);
  const sanitized = sanitizeErrorText('x?token=abc&ok=1 {"session_key":"def"}');
  assert.ok(!sanitized.includes('abc'));
  assert.ok(!sanitized.includes('def'));
  assert.ok(sanitized.includes('[redacted]'));
  reporter.destroy();
  const before = reporter.recent().length;
  mock.fire('Error', 'after destroy');
  assert.equal(reporter.recent().length, before);
});
