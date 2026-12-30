import { realpathSync } from 'node:fs';
import { dirname, join , resolve} from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, resolveAppAndDist, resolvePath } from './scripts/kit-utils.mjs';
import { runVendorCli } from './scripts/taptap-cli.mjs';
import { spawnSync } from 'node:child_process';

const kitDir = dirname(fileURLToPath(import.meta.url));
const HELP = `TapTap Play studio kit (symmetry with wechat/wx.mjs, bilibili-toy/toy-kit.mjs, douyin/dy.mjs)

Usage:
  node tap.mjs verify <game-dir|dist-dir> [--json] [--skip-vendor]
  node tap.mjs sync <game-dir> [--check]
  node tap.mjs pack <game-dir|dist-dir> --out-dir <dir>
  node tap.mjs dev <game-dir|dist-dir> [--port 8790]
  node tap.mjs quality <game-dir|dist-dir> [--quick] [--size WxH] [--json]
  node tap.mjs cover <src-image> <out-webp>
  node tap.mjs login [--start] [--json]
  node tap.mjs whoami [--json]
  node tap.mjs list [--json]
  node tap.mjs status <game-dir|dist-dir> [--json]
  node tap.mjs publish <game-dir|dist-dir> (--dry-run | --confirm) [--submit-review] [--json]
  node tap.mjs recommend <subcommand...>
  node tap.mjs model <game-dir|dist-dir> [options]
  node tap.mjs stats <game-dir|dist-dir> [options]
  node tap.mjs version
`;

function runScript(script, args) {
  const res = spawnSync(process.execPath, [join(kitDir, 'scripts', script), ...args], { stdio: 'inherit' });
  return res.status === null ? 1 : res.status;
}

export function main(argv = process.argv.slice(2)) {
  const [command, ...rest] = argv;
  if (!command || command === '--help' || command === 'help') {
    console.log(HELP);
    return command ? 0 : 1;
  }

  switch (command) {
    case 'verify':
      return runScript('verify-taptap-studio.mjs', rest);
    case 'sync':
      return runScript('sync-runtime.mjs', rest);
    case 'pack':
      return runScript('submission-pack.mjs', rest);
    case 'version':
      return runVendorCli(['--version']).status ?? 1;
    case 'dev':
    case 'quality':
    case 'status':
    case 'model':
    case 'stats': {
      const target = rest[0] && !rest[0].startsWith('--') ? resolveAppAndDist(rest[0], 'taptap-play').distDir : null;
      const forward = target ? [command, target, ...rest.slice(1)] : [command, ...rest];
      return runVendorCli(forward).status ?? 1;
    }
    case 'cover': {
      if (rest.length < 2) {
        console.error('Usage: node tap.mjs cover <src-image> <out-webp>');
        return 1;
      }
      const res = spawnSync('magick', [
        resolvePath(rest[0]),
        '-auto-orient',
        '-resize', '600x800^',
        '-gravity', 'center',
        '-extent', '600x800',
        '-quality', '84',
        resolvePath(rest[1]),
      ], { stdio: 'inherit' });
      return res.status === null ? 1 : res.status;
    }
    case 'publish': {
      const { flags, positional } = parseArgs(rest);
      const target = positional[0];
      if (!target) {
        console.error('Usage: node tap.mjs publish <game-dir|dist-dir> (--dry-run | --confirm)');
        return 1;
      }
      const { distDir } = resolveAppAndDist(target, 'taptap-play');
      const verifyExit = runScript('verify-taptap-studio.mjs', [target]);
      if (verifyExit !== 0) return verifyExit;
      if (flags['dry-run'] || !flags.confirm) {
        console.log(JSON.stringify({
          ok: true,
          dryRun: true,
          action: 'taptap-play publish',
          distDir,
          submitReview: Boolean(flags['submit-review']),
          note: 'Refusing to publish without explicit --confirm after creator login & review.',
        }, null, 2));
        return 0;
      }
      const forward = ['publish', distDir];
      if (flags['submit-review']) forward.push('--submit-review');
      if (flags.json) forward.push('--json');
      if (flags['no-wait']) forward.push('--no-wait');
      return runVendorCli(forward).status ?? 1;
    }
    case 'login':
    case 'whoami':
    case 'list':
    case 'recommend':
    case 'guide':
      return runVendorCli([command, ...rest]).status ?? 1;
    default:
      console.error(`unknown command: ${command}`);
      console.log(HELP);
      return 1;
  }
}

if (process.argv[1] && realpathSync(fileURLToPath(import.meta.url)) === realpathSync(resolve(process.argv[1]))) {
  process.exitCode = main();
}
