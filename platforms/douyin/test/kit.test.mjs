import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { syncRuntime } from '../scripts/sync-runtime.mjs';
import { verifyProject } from '../scripts/verify-douyin-studio.mjs';
import {
  computeSymmetricSafeWidth,
  createDouyinBridge,
  isPointInteractive,
  pointerToCanvasUV,
} from '../runtime/index.ts';

test('syncRuntime vendors Douyin runtime cleanly and detects drift', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dy-sync-'));
  try {
    const synced = syncRuntime(dir);
    assert.equal(synced.ok, true);
    assert.equal(synced.fileCount, 3);
    assert.equal(syncRuntime(dir, { check: true }).ok, true);

    const target = join(dir, 'douyin-kit', 'runtime', 'douyinBridge.ts');
    writeFileSync(target, `${readFileSync(target, 'utf8')}\n// drift\n`);
    const drifted = syncRuntime(dir, { check: true });
    assert.equal(drifted.ok, false);
    assert.ok(drifted.problems.some((p) => p.includes('hash drift')));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('verifyProject enforces Feed/Detail split, blocks event.canvasX/Y & free-text input, and guards landscape Feed', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dy-verify-'));
  try {
    mkdirSync(join(dir, 'scenes'), { recursive: true });
    writeFileSync(join(dir, 'openplay.json'), JSON.stringify({
      detailEntry: 'scenes/detail.js',
      deviceOrientation: 'landscape',
      feedOrientation: 'landscape',
      customDetailEntryButton: true,
    }));
    writeFileSync(join(dir, 'index.html'), '<!doctype html><html><body><input type="text" /></body></html>');
    writeFileSync(join(dir, 'scenes', 'feed.js'), 'const x = event.canvasX; dy.setBtnVisibility(false);');
    writeFileSync(join(dir, 'scenes', 'detail.js'), 'export default {};');

    const bad = verifyProject(dir, { skipRuntimeSync: true });
    assert.equal(bad.ok, false);
    assert.ok(bad.issues.some((i) => i.rule === 'landscape-feed-custom-btn'));
    assert.ok(bad.issues.some((i) => i.rule === 'forbidden-free-text'));
    assert.ok(bad.issues.some((i) => i.rule === 'non-contract-pointer'));
    assert.ok(bad.issues.some((i) => i.rule === 'landscape-feed-forbidden-api'));

    // Fix all violations
    writeFileSync(join(dir, 'openplay.json'), JSON.stringify({
      detailEntry: 'scenes/detail.js',
      deviceOrientation: 'portrait',
    }));
    writeFileSync(join(dir, 'index.html'), '<!doctype html><html><body><canvas id="game"></canvas></body></html>');
    writeFileSync(join(dir, 'scenes', 'feed.js'), 'const done = dy.deferFeedReady(); done();');
    writeFileSync(join(dir, 'scenes', 'detail.js'), 'export const mounted = true;');

    const good = verifyProject(dir, { skipRuntimeSync: true });
    assert.equal(good.ok, true, JSON.stringify(good.issues));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('douyinBridge handles pointer UV, symmetric safe width, interactive hit-test, lifecycle, and archive fallback', async () => {
  const uv = pointerToCanvasUV(
    { clientX: 150, clientY: 300 },
    { getBoundingClientRect: () => ({ left: 50, top: 100, width: 200, height: 400 }) },
  );
  assert.deepEqual(uv, { x: 0.5, y: 0.5 });

  const snap = {
    safeArea: { left: 0, top: 40, right: 390, bottom: 800, width: 390, height: 760 },
    avoidAreas: [{ left: 320, top: 400, right: 390, bottom: 700, width: 70, height: 300 }],
    hasAvoidAreas: true,
  };
  // Center is 195; right edge minus gap is 312 -> symmetric half-width = 117 -> width = 234
  assert.equal(computeSymmetricSafeWidth(snap, 450, 500, 8), 234);
  assert.equal(isPointInteractive(100, 500, snap), true);
  assert.equal(isPointInteractive(350, 500, snap), false);

  let readyCount = 0;
  let stored = null;
  let lifeCb = null;
  const mockDy = {
    getSafeArea: () => snap,
    onLifecycleChange: (cb) => { lifeCb = cb; },
    offLifecycleChange: () => { lifeCb = null; },
    deferFeedReady: () => () => { readyCount += 1; },
    enterDetail: async () => {},
    loadArchive: async () => ({ ok: true, code: 0, exist: Boolean(stored), archive: stored, updateTime: 1 }),
    saveArchive: async (s) => { stored = s; return { ok: true, code: 0, updateTime: 2 }; },
  };

  const bridge = createDouyinBridge({ dy: mockDy });
  assert.equal(bridge.available, true);
  const done = bridge.deferFeedReady();
  done();
  done(); // idempotent
  assert.equal(readyCount, 1);

  lifeCb?.({ type: 'scene', visible: true, scene: 'detail' });
  assert.equal(bridge.scene, 'detail');

  assert.equal(await bridge.saveArchive({ best: 42 }), true);
  assert.deepEqual(await bridge.loadArchive(), { best: 42 });
  assert.equal(await bridge.enterDetail(), true);
  bridge.destroy();
});
