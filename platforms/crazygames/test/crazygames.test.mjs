import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCrazyGamesBridge } from '../runtime/index.ts';
import { CRAZYGAMES_SDK_URL, verifyCrazyGamesDist, verifyVendorIntegrity } from '../cg.mjs';

test('vendored crazygames-sdk-v3.d.ts matches recorded SHA-256', () => {
  const res = verifyVendorIntegrity();
  assert.equal(res.ok, true, `SHA mismatch: ${JSON.stringify(res)}`);
});

test('bridge stays safe when SDK environment is disabled and does not touch throwing modules', async () => {
  const sdk = {
    environment: 'disabled',
    async init() {},
    get ad() {
      throw new Error('ad module must not be read in disabled env');
    },
    get game() {
      throw new Error('game module must not be read in disabled env');
    },
    get data() {
      throw new Error('data module must not be read in disabled env');
    },
  };
  const bridge = createCrazyGamesBridge({ globalObject: { CrazyGames: { SDK: sdk } } });
  const env = await bridge.init();
  assert.equal(env, 'disabled');
  assert.equal(bridge.isActive, false);
  bridge.gameplayStart();
  bridge.storage.setItem('best', '42');
  assert.equal(bridge.storage.getItem('best'), '42');
  const ad = await bridge.requestAd('rewarded');
  assert.equal(ad.shown, false);
  assert.equal(ad.rewarded, false);
  assert.equal(ad.errorCode, 'disabledEnvironment');
});

test('bridge pauses/mutes on adStarted, resumes/unmutes on adFinished and grants reward', async () => {
  const events = [];
  const sdk = {
    environment: 'local',
    async init() {},
    game: {
      gameplayStart: () => events.push('gameplayStart'),
      gameplayStop: () => events.push('gameplayStop'),
    },
    ad: {
      async hasAdblock() {
        return false;
      },
      requestAd(_type, cb) {
        cb.adStarted();
        cb.adFinished();
      },
    },
  };
  const bridge = createCrazyGamesBridge({ globalObject: { CrazyGames: { SDK: sdk } } });
  assert.equal(await bridge.init(), 'local');
  assert.equal(bridge.isActive, true);
  assert.equal(await bridge.hasAdblock(), false);
  const res = await bridge.requestAd('rewarded', {
    onPause: (p) => events.push(`pause:${p}`),
    onMute: (m) => events.push(`mute:${m}`),
  });
  assert.equal(res.shown, true);
  assert.equal(res.rewarded, true);
  assert.deepEqual(events, ['pause:true', 'mute:true', 'mute:false', 'pause:false']);
});

test('bridge resumes and unmutes on adError without granting reward', async () => {
  const events = [];
  const sdk = {
    environment: 'crazygames',
    async init() {},
    ad: {
      async hasAdblock() {
        return true;
      },
      requestAd(_type, cb) {
        cb.adStarted();
        cb.adError({ code: 'adblock', message: 'blocked' });
      },
    },
  };
  const bridge = createCrazyGamesBridge({ globalObject: { CrazyGames: { SDK: sdk } } });
  await bridge.init();
  const res = await bridge.requestAd('rewarded', {
    onPause: (p) => events.push(`pause:${p}`),
    onMute: (m) => events.push(`mute:${m}`),
  });
  assert.equal(res.shown, false);
  assert.equal(res.rewarded, false);
  assert.equal(res.errorCode, 'adblock');
  assert.deepEqual(events, ['pause:true', 'mute:true', 'mute:false', 'pause:false']);
});

test('verifyCrazyGamesDist accepts clean SDK build and rejects competing portals or missing SDK', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cg-verify-'));
  try {
    writeFileSync(
      join(dir, 'index.html'),
      `<!doctype html><html><head><script src="${CRAZYGAMES_SDK_URL}"></script></head><body><script type="module" src="./main.js"></script></body></html>`,
    );
    writeFileSync(join(dir, 'main.js'), 'console.log("ok");');
    const ok = verifyCrazyGamesDist(dir);
    assert.equal(ok.ok, true);

    writeFileSync(join(dir, 'main.js'), 'fetch("https://poki.com/sdk.js");');
    const badPortal = verifyCrazyGamesDist(dir);
    assert.equal(badPortal.ok, false);
    assert.ok(badPortal.errors.some((e) => e.includes('competing portal')));

    writeFileSync(join(dir, 'index.html'), '<!doctype html><html><body></body></html>');
    const noSdk = verifyCrazyGamesDist(dir);
    assert.equal(noSdk.ok, false);
    assert.ok(noSdk.errors.some((e) => e.includes('missing CrazyGames SDK')));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
