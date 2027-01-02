import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync , realpathSync} from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, posixRelative, sha256File, walkFiles } from './kit-utils.mjs';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const centralRuntimeDir = resolve(scriptDir, '..', 'runtime');
const MANIFEST = 'wechat-kit.manifest.json';

function runtimeFiles() {
  return walkFiles(centralRuntimeDir).filter((file) => file.endsWith('.ts')).sort();
}

export function expectedManifest() {
  const files = {};
  for (const file of runtimeFiles()) files[`runtime/${basename(file)}`] = sha256File(file);
  return { schemaVersion: 1, source: 'playship/platforms/wechat/runtime', files };
}

function stableManifestText() {
  const manifest = expectedManifest();
  return `${JSON.stringify(manifest, null, 2)}\n`;
}

export function checkTarget(targetDir) {
  const target = resolve(targetDir);
  const kitDir = join(target, 'wechat-kit');
  const runtimeDir = join(kitDir, 'runtime');
  const manifestPath = join(kitDir, MANIFEST);
  const problems = [];
  if (!existsSync(target)) return { ok: false, problems: [`target directory missing: ${target}`], target, kitDir };
  if (!existsSync(manifestPath)) problems.push(`missing ${posixRelative(target, manifestPath)}`);
  const expected = expectedManifest().files;
  const centralNames = new Set(Object.keys(expected).map((rel) => basename(rel)));
  for (const [rel, hash] of Object.entries(expected)) {
    const full = join(kitDir, rel);
    if (!existsSync(full)) problems.push(`missing vendored file wechat-kit/${rel}`);
    else if (sha256File(full) !== hash) problems.push(`hash drift in wechat-kit/${rel}`);
  }
  for (const file of walkFiles(runtimeDir)) {
    const base = basename(file);
    if (!centralNames.has(base)) problems.push(`extra file in vendored runtime: ${posixRelative(target, file)}`);
  }
  if (existsSync(manifestPath)) {
    try {
      const actual = JSON.parse(readFileSync(manifestPath, 'utf8'));
      if (JSON.stringify(actual.files || {}) !== JSON.stringify(expected)) problems.push(`${MANIFEST} does not match central runtime hashes`);
    } catch (err) {
      problems.push(`invalid ${MANIFEST}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return { ok: problems.length === 0, problems, target, kitDir, fileCount: Object.keys(expected).length };
}

export function syncTarget(targetDir) {
  const target = resolve(targetDir);
  if (!existsSync(target)) throw new Error(`target directory missing: ${target}`);
  const kitDir = join(target, 'wechat-kit');
  const runtimeDir = join(kitDir, 'runtime');
  mkdirSync(runtimeDir, { recursive: true });
  for (const file of runtimeFiles()) copyFileSync(file, join(runtimeDir, basename(file)));
  writeFileSync(join(kitDir, MANIFEST), stableManifestText());
  return checkTarget(target);
}

const HELP = `Usage: node sync-runtime.mjs <target-game-dir> [--check]\n\nVendors platforms/wechat/runtime into <target-game-dir>/wechat-kit/runtime\nand writes a deterministic SHA-256 wechat-kit.manifest.json. --check is read-only.\n`;

export function main(argv = process.argv.slice(2)) {
  const { flags, positional } = parseArgs(argv);
  if (flags.help || !positional[0]) { console.log(HELP); return flags.help ? 0 : 1; }
  if (flags.check) {
    const result = checkTarget(positional[0]);
    if (result.ok) console.log(`wechat-kit runtime sync ok: ${result.target} (${result.fileCount} files)`);
    else {
      console.error(`wechat-kit runtime sync drift (${result.problems.length} problem(s)): ${result.target}`);
      for (const problem of result.problems) console.error(`- ${problem}`);
    }
    return result.ok ? 0 : 1;
  }
  try {
    const result = syncTarget(positional[0]);
    console.log(`wechat-kit runtime synced: ${result.target} (${result.fileCount} files + ${MANIFEST})`);
    return 0;
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    return 1;
  }
}

if (process.argv[1] && realpathSync(fileURLToPath(import.meta.url)) === realpathSync(resolve(process.argv[1]))) process.exitCode = main();
