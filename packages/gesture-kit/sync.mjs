#!/usr/bin/env node
/**
 * Sync the studio gesture hint kit into a consumer repo.
 *
 *   node packages/gesture-kit/sync.mjs <game-dir> [--check]
 *
 * Copies gestureHintKit.ts + gesture-hint.css into <game-dir>/src/vendor/gesture-kit/
 * and writes a deterministic SHA-256 manifest. `--check` is read-only.
 */
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const kitDir = dirname(fileURLToPath(import.meta.url));
const KIT_FILES = ['gestureHintKit.ts', 'gesture-hint.css'];
const MANIFEST = 'gesture-kit.manifest.json';

function sha256File(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}

function expectedManifest() {
  const files = {};
  for (const name of KIT_FILES) files[name] = sha256File(join(kitDir, name));
  return { schemaVersion: 1, source: 'playship/packages/gesture-kit', files };
}

function manifestText() {
  return `${JSON.stringify(expectedManifest(), null, 2)}\n`;
}

function vendorDir(targetDir) {
  return join(resolve(targetDir), 'src', 'vendor', 'gesture-kit');
}

export function checkTarget(targetDir) {
  const target = resolve(targetDir);
  const dir = vendorDir(target);
  const problems = [];
  if (!existsSync(target)) return { ok: false, problems: [`target directory missing: ${target}`], target, dir };
  const manifestPath = join(dir, MANIFEST);
  if (!existsSync(manifestPath)) problems.push(`missing ${relative(target, manifestPath)}`);
  const expected = expectedManifest().files;
  for (const [name, hash] of Object.entries(expected)) {
    const full = join(dir, name);
    if (!existsSync(full)) problems.push(`missing vendored file ${relative(target, full)}`);
    else if (sha256File(full) !== hash) problems.push(`hash drift in ${relative(target, full)}`);
  }
  if (existsSync(manifestPath)) {
    try {
      const actual = JSON.parse(readFileSync(manifestPath, 'utf8'));
      if (JSON.stringify(actual.files || {}) !== JSON.stringify(expected)) {
        problems.push(`${MANIFEST} does not match central gesture-kit hashes`);
      }
    } catch (err) {
      problems.push(`invalid ${MANIFEST}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return { ok: problems.length === 0, problems, target, dir, fileCount: KIT_FILES.length };
}

export function syncTarget(targetDir) {
  const target = resolve(targetDir);
  if (!existsSync(target)) throw new Error(`target directory missing: ${target}`);
  const dir = vendorDir(target);
  mkdirSync(dir, { recursive: true });
  for (const name of KIT_FILES) copyFileSync(join(kitDir, name), join(dir, name));
  writeFileSync(join(dir, MANIFEST), manifestText());
  return checkTarget(target);
}

const HELP = `Usage: node packages/gesture-kit/sync.mjs <game-dir> [--check]\n\nVendors playship/packages/gesture-kit into <game-dir>/src/vendor/gesture-kit and writes\na deterministic SHA-256 ${MANIFEST}. --check is read-only.\n`;

export function main(argv = process.argv.slice(2)) {
  const help = argv.includes('--help') || argv.includes('-h');
  const check = argv.includes('--check');
  const positional = argv.filter((arg) => !arg.startsWith('--') && arg !== '-h');
  if (help || !positional[0]) {
    console.log(HELP);
    return help ? 0 : 1;
  }
  if (check) {
    const result = checkTarget(positional[0]);
    if (result.ok) {
      console.log(`gesture-kit sync ok: ${result.target} (${result.fileCount} files)`);
    } else {
      console.error(`gesture-kit sync drift (${result.problems.length} problem(s)): ${result.target}`);
      for (const problem of result.problems) console.error(`- ${problem}`);
    }
    return result.ok ? 0 : 1;
  }
  try {
    const result = syncTarget(positional[0]);
    console.log(`gesture-kit synced: ${result.target} (${result.fileCount} files + ${MANIFEST})`);
    return 0;
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    return 1;
  }
}

if (process.argv[1] && realpathSync(fileURLToPath(import.meta.url)) === realpathSync(resolve(process.argv[1]))) {
  process.exitCode = main();
}
