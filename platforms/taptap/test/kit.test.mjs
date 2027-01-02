import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { syncRuntime } from '../scripts/sync-runtime.mjs';
import { verifyProject, verifyVendorIntegrity } from '../scripts/verify-taptap-studio.mjs';

test('pinned vendor taptap-play.mjs passes sha256 integrity', () => {
  const res = verifyVendorIntegrity();
  assert.equal(res.ok, true, res.message);
});

test('syncRuntime vendors runtime cleanly and detects drift', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tap-sync-'));
  try {
    const synced = syncRuntime(dir);
    assert.equal(synced.ok, true);
    assert.equal(synced.fileCount, 3);

    const checkOk = syncRuntime(dir, { check: true });
    assert.equal(checkOk.ok, true);

    const target = join(dir, 'taptap-kit', 'runtime', 'feedBridge.ts');
    writeFileSync(target, `${readFileSync(target, 'utf8')}\n// drift\n`);
    const drifted = syncRuntime(dir, { check: true });
    assert.equal(drifted.ok, false);
    assert.ok(drifted.problems.some((p) => p.includes('hash drift')));

    writeFileSync(join(dir, 'taptap-kit', 'runtime', 'extra.ts'), 'export {};\n');
    const extra = syncRuntime(dir, { check: true });
    assert.ok(extra.problems.some((p) => p.includes('unexpected vendored file')));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('verifyProject catches missing anchor, analytics leak, forbidden ext, and passes clean dist', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tap-verify-'));
  try {
    const dist = join(dir, 'dist');
    mkdirSync(join(dist, 'locales'), { recursive: true });
    writeFileSync(join(dist, 'game.json'), JSON.stringify({
      title: 'Test Game',
      desc: 'A short test arcade game.',
      category: 'arcade',
      tags: ['Arcade'],
      howto: ['Tap to play', 'Avoid walls'],
      hint: 'Tap to start',
      inputs: ['tap', 'keyboard'],
      platforms: ['mobile', 'desktop'],
      orientation: 'any',
      cover: 'cover.webp',
      poster: '#101820',
      mark: '🎮',
      ai: true,
      devModel: 'Gemini',
    }));
    writeFileSync(join(dist, 'locales', 'zh-CN.json'), JSON.stringify({ _meta: { title: '测试游戏' } }));
    writeFileSync(join(dist, 'locales', 'en.json'), JSON.stringify({ _meta: { title: 'Test Game' } }));
    writeFileSync(join(dist, 'cover.webp'), Buffer.alloc(64));
    writeFileSync(join(dist, 'index.html'), '<!doctype html><html><body><script src="https://www.googletagmanager.com/gtag/js"></script></body></html>');
    writeFileSync(join(dist, 'bad.webm'), Buffer.alloc(8));

    const bad = verifyProject(dir, { skipVendorCheck: true, skipRuntimeSync: true });
    assert.equal(bad.ok, false);
    assert.ok(bad.issues.some((i) => i.rule === 'feed-anchor'));
    assert.ok(bad.issues.some((i) => i.rule === 'analytics-leak'));
    assert.ok(bad.issues.some((i) => i.rule === 'external-resource'));
    assert.ok(bad.issues.some((i) => i.rule === 'forbidden-ext'));

    rmSync(join(dist, 'bad.webm'));
    writeFileSync(join(dist, 'index.html'), '<!doctype html><html><body><div data-feed-anchor></div><script type="module" src="./main.js"></script></body></html>');
    writeFileSync(join(dist, 'main.js'), 'export const ok = true;\n');

    const good = verifyProject(dir, { skipVendorCheck: true, skipRuntimeSync: true });
    assert.equal(good.ok, true, JSON.stringify(good.issues));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('project link survives a rebuilt dist: hydrate from app source and persist back', async () => {
  const { hydrateProjectLink, persistProjectLink } = await import('../tap.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'tap-link-'));
  try {
    const appRoot = join(dir, 'taptap-play');
    const distDir = join(appRoot, 'dist');
    mkdirSync(distDir, { recursive: true });
    const link = { api: 'https://play.taptap.com/api/xd/', game: 'u-ww58tqg4uy', code: 'n263v7' };
    writeFileSync(join(appRoot, '.taptap-play.json'), JSON.stringify(link));

    // Freshly built dist has no project file yet.
    hydrateProjectLink(appRoot, distDir);
    assert.deepEqual(JSON.parse(readFileSync(join(distDir, '.taptap-play.json'), 'utf8')), link);

    // Publish writes a new code/url into dist; it must land back in the app source.
    const updated = { ...link, code: 'n263v7', url: 'https://play.taptap.com/p/n263v7-brain-rush' };
    writeFileSync(join(distDir, '.taptap-play.json'), JSON.stringify(updated));
    persistProjectLink(appRoot, distDir);
    assert.deepEqual(JSON.parse(readFileSync(join(appRoot, '.taptap-play.json'), 'utf8')), updated);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
