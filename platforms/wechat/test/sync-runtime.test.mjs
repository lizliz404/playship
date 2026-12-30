import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync, appendFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const testDir = dirname(fileURLToPath(import.meta.url));
const syncScript = join(testDir, '..', 'scripts', 'sync-runtime.mjs');
const tmpRoot = join(testDir, '.tmp-sync-runtime');
const target = join(tmpRoot, 'game');

function runSync(args) {
  return spawnSync(process.execPath, [syncScript, ...args], { encoding: 'utf8' });
}

before(() => {
  rmSync(tmpRoot, { recursive: true, force: true });
  mkdirSync(target, { recursive: true });
});
after(() => rmSync(tmpRoot, { recursive: true, force: true }));

test('sync-runtime vendors runtime with deterministic SHA-256 manifest and --check passes', () => {
  const first = runSync([target]);
  assert.equal(first.status, 0, first.stderr);
  const manifestPath = join(target, 'wechat-kit', 'wechat-kit.manifest.json');
  assert.equal(existsSync(join(target, 'wechat-kit', 'runtime', 'safeArea.ts')), true);
  assert.equal(existsSync(manifestPath), true);
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  assert.equal(manifest.schemaVersion, 1);
  assert.equal(typeof manifest.files['runtime/safeArea.ts'], 'string');
  const check = runSync([target, '--check']);
  assert.equal(check.status, 0, check.stderr + check.stdout);
});

test('sync-runtime --check detects hand-edit drift without rewriting files', () => {
  const drifted = join(target, 'wechat-kit', 'runtime', 'telemetry.ts');
  appendFileSync(drifted, '\n// hand edit\n');
  const check = runSync([target, '--check']);
  assert.equal(check.status, 1);
  assert.ok((check.stderr + check.stdout).includes('hash drift'));
  assert.ok(readFileSync(drifted, 'utf8').endsWith('// hand edit\n'));
  writeFileSync(join(target, 'wechat-kit', 'runtime', 'extra.ts'), 'export {};\n');
  const extra = runSync([target, '--check']);
  assert.equal(extra.status, 1);
  assert.ok((extra.stderr + extra.stdout).includes('extra file'));
});
