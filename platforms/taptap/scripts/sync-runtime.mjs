import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync , realpathSync} from 'node:fs';
import { dirname, join , resolve} from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, posixRelative, resolvePath, sha256File, walkFiles } from './kit-utils.mjs';

const kitDir = dirname(dirname(fileURLToPath(import.meta.url)));
const runtimeSrc = join(kitDir, 'runtime');
const MANIFEST = 'taptap-kit.manifest.json';

function collectRuntime() {
  return walkFiles(runtimeSrc).filter((f) => f.endsWith('.ts'));
}

function buildManifest(files) {
  const entries = {};
  for (const full of files) {
    const rel = `runtime/${posixRelative(runtimeSrc, full)}`;
    entries[rel] = sha256File(full);
  }
  return { kit: 'taptap-play-kit', schema: 1, files: entries };
}

export function resolveSyncTarget(target) {
  const abs = resolvePath(target);
  if (existsSync(join(abs, 'taptap-play')) && !abs.endsWith('taptap-play')) {
    return join(abs, 'taptap-play');
  }
  return abs;
}

export function syncRuntime(target, { check = false } = {}) {
  const appRoot = resolveSyncTarget(target);
  const vendorRoot = join(appRoot, 'taptap-kit');
  const vendorRuntime = join(vendorRoot, 'runtime');
  const manifestPath = join(vendorRoot, MANIFEST);
  const srcFiles = collectRuntime();
  const expected = buildManifest(srcFiles);

  if (check) {
    const problems = [];
    if (!existsSync(manifestPath)) {
      problems.push(`missing manifest: ${manifestPath}`);
    } else {
      const actualManifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
      const actualFiles = actualManifest.files || {};
      for (const [rel, hash] of Object.entries(expected.files)) {
        const dest = join(vendorRoot, rel);
        if (!existsSync(dest)) problems.push(`missing vendored file: ${rel}`);
        else if (sha256File(dest) !== hash) problems.push(`hash drift: ${rel}`);
        else if (actualFiles[rel] !== hash) problems.push(`manifest drift: ${rel}`);
      }
      for (const full of walkFiles(vendorRuntime)) {
        const rel = `runtime/${posixRelative(vendorRuntime, full)}`;
        if (!(rel in expected.files)) problems.push(`unexpected vendored file: ${rel}`);
      }
    }
    return { ok: problems.length === 0, target: appRoot, fileCount: srcFiles.length, problems };
  }

  rmSync(vendorRuntime, { recursive: true, force: true });
  mkdirSync(vendorRuntime, { recursive: true });
  for (const full of srcFiles) {
    const rel = posixRelative(runtimeSrc, full);
    const dest = join(vendorRuntime, rel);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, readFileSync(full));
  }
  writeFileSync(manifestPath, `${JSON.stringify(expected, null, 2)}\n`);
  return { ok: true, target: appRoot, fileCount: srcFiles.length, problems: [] };
}

const HELP = `Usage:\n  node sync-runtime.mjs <target-game-dir> [--check]\n\nVendors _system/taptap-play-kit/runtime into <target>/taptap-kit/runtime\nand writes deterministic SHA-256 taptap-kit.manifest.json. --check is read-only.\n`;

if (process.argv[1] && realpathSync(fileURLToPath(import.meta.url)) === realpathSync(resolve(process.argv[1]))) {
  const { flags, positional } = parseArgs(process.argv.slice(2));
  if (flags.help || !positional[0]) {
    console.log(HELP);
    process.exit(flags.help ? 0 : 1);
  }
  const result = syncRuntime(positional[0], { check: Boolean(flags.check) });
  if (flags.check) {
    if (result.ok) console.log(`taptap-play-kit runtime sync ok: ${result.target} (${result.fileCount} files)`);
    else {
      console.error(`taptap-play-kit runtime sync drift (${result.problems.length} problem(s)): ${result.target}`);
      for (const p of result.problems) console.error(`  - ${p}`);
      process.exit(1);
    }
  } else {
    console.log(`taptap-play-kit runtime synced: ${result.target} (${result.fileCount} files + ${MANIFEST})`);
  }
}
