import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { syncRuntime } from '../scripts/sync-runtime.mjs';
import { verifyDoctorIntegrity, verifyProject } from '../scripts/verify-toy-studio.mjs';

test('pinned vendor toy_doctor.py passes sha256 integrity', () => {
  const res = verifyDoctorIntegrity();
  assert.equal(res.ok, true, res.message);
});

test('syncRuntime vendors Toy runtime cleanly and detects drift', () => {
  const dir = mkdtempSync(join(tmpdir(), 'toy-sync-'));
  try {
    const synced = syncRuntime(dir);
    assert.equal(synced.ok, true);
    assert.equal(synced.fileCount, 3);
    assert.equal(syncRuntime(dir, { check: true }).ok, true);

    const target = join(dir, 'toy-kit', 'runtime', 'toyBridge.ts');
    writeFileSync(target, `${readFileSync(target, 'utf8')}\n// drift\n`);
    const drifted = syncRuntime(dir, { check: true });
    assert.equal(drifted.ok, false);
    assert.ok(drifted.problems.some((p) => p.includes('hash drift')));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('verifyProject enforces index < 1MiB, blocks absolute paths via toy_doctor, and passes clean relative bundle', () => {
  const dir = mkdtempSync(join(tmpdir(), 'toy-verify-'));
  try {
    const dist = join(dir, 'dist');
    mkdirSync(dist, { recursive: true });
    writeFileSync(join(dir, 'poster.png'), Buffer.alloc(64));
    writeFileSync(join(dir, 'icon.png'), Buffer.alloc(64));
    writeFileSync(join(dir, 'toy.config.json'), JSON.stringify({
      slug: 'sample-toy',
      title: '测试玩具',
      category: 'GAME',
      visibility: 'link-only',
      poster: 'poster.png',
      icon: 'icon.png',
    }));
    writeFileSync(join(dist, 'index.html'), '<!doctype html><html><body><script src="/assets/abs.js"></script><script src="https://www.googletagmanager.com/gtag/js"></script></body></html>');

    const bad = verifyProject(dir, { skipRuntimeSync: true });
    assert.equal(bad.ok, false);
    assert.ok(bad.issues.some((i) => i.rule === 'analytics-leak'));
    assert.ok(bad.issues.some((i) => i.rule === 'toy-doctor' && i.severity === 'error'));

    writeFileSync(join(dist, 'assets-app.js'), 'export const ok = true;\n');
    writeFileSync(join(dist, 'index.html'), '<!doctype html><html><body><script type="module" src="./assets-app.js"></script></body></html>');
    const good = verifyProject(dir, { skipRuntimeSync: true });
    assert.equal(good.ok, true, JSON.stringify(good.issues));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
