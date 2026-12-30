import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync , realpathSync} from 'node:fs';
import { dirname, join , resolve} from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, resolveAppAndDist, resolvePath } from './scripts/kit-utils.mjs';

const kitDir = dirname(fileURLToPath(import.meta.url));
const DOUYIN_CLI_BIN = 'douyin-interact-bridge-cli';

const HELP = `Douyin Xiaozhan studio kit (symmetry with wechat/wx.mjs, taptap/tap.mjs, bilibili-toy/toy-kit.mjs)

Usage:
  node dy.mjs verify <game-dir|douyin-dir> [--json] [--skip-runtime-sync]
  node dy.mjs sync <game-dir> [--check]
  node dy.mjs pack <game-dir|douyin-dir> --out-dir <dir>
  node dy.mjs check <game-dir|douyin-dir> [--json]
  node dy.mjs preview <game-dir|douyin-dir> [--no-open] [--json]
  node dy.mjs publish <game-dir|douyin-dir> (--dry-run | --confirm)
  node dy.mjs doctor
`;

function runScript(script, args) {
  const res = spawnSync(process.execPath, [join(kitDir, 'scripts', script), ...args], { stdio: 'inherit' });
  return res.status === null ? 1 : res.status;
}

function resolveDouyinCli() {
  const probe = spawnSync('which', [DOUYIN_CLI_BIN], { encoding: 'utf8' });
  if (probe.status === 0 && probe.stdout.trim()) return probe.stdout.trim();
  return null;
}

function runDouyinCli(args) {
  const bin = resolveDouyinCli();
  if (!bin) {
    console.error(`Missing official CLI "${DOUYIN_CLI_BIN}". Install it from the Douyin Xiaozhan creator portal first.`);
    return 127;
  }
  const res = spawnSync(bin, args, { stdio: 'inherit' });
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
      return runScript('verify-douyin-studio.mjs', rest);
    case 'sync':
      return runScript('sync-runtime.mjs', rest);
    case 'pack':
      return runScript('submission-pack.mjs', rest);
    case 'doctor': {
      const bin = resolveDouyinCli();
      console.log(JSON.stringify({
        cli: DOUYIN_CLI_BIN,
        binary: bin,
        installed: Boolean(bin),
        note: 'Official Douyin Xiaozhan CLI is optional for local static verify/sync/pack and required for upload/real-device preview/publish.',
      }, null, 2));
      return 0;
    }
    case 'check': {
      const { flags, positional } = parseArgs(rest);
      const target = positional[0];
      if (!target) {
        console.error('Usage: node dy.mjs check <game-dir|douyin-dir> [--json]');
        return 1;
      }
      const { appRoot } = resolveAppAndDist(target);
      const args = ['check', appRoot];
      if (flags.json) args.push('--json');
      return runDouyinCli(args);
    }
    case 'preview': {
      const { flags, positional } = parseArgs(rest);
      const target = positional[0];
      if (!target) {
        console.error('Usage: node dy.mjs preview <game-dir|douyin-dir> [--no-open] [--json]');
        return 1;
      }
      const { appRoot } = resolveAppAndDist(target);
      const args = ['preview', appRoot];
      if (flags['no-open']) args.push('--no-open');
      if (flags.json) args.push('--json');
      return runDouyinCli(args);
    }
    case 'publish': {
      const { flags, positional } = parseArgs(rest);
      const target = positional[0];
      if (!target) {
        console.error('Usage: node dy.mjs publish <game-dir|douyin-dir> (--dry-run | --confirm)');
        return 1;
      }
      const verifyExit = runScript('verify-douyin-studio.mjs', [target]);
      if (verifyExit !== 0) return verifyExit;
      const { appRoot } = resolveAppAndDist(target);
      const statePath = join(appRoot, '.douyin-interact-bridge-cli', 'state.json');
      let existingTask = null;
      if (existsSync(statePath)) {
        try {
          existingTask = JSON.parse(readFileSync(statePath, 'utf8')).task_id || null;
        } catch {
          existingTask = null;
        }
      }
      if (flags['dry-run'] || !flags.confirm) {
        console.log(JSON.stringify({
          ok: true,
          dryRun: true,
          action: `${DOUYIN_CLI_BIN} publish`,
          appRoot,
          existingTaskId: existingTask,
          note: 'Refusing to open publish page without explicit --confirm after full headless self-test & creator approval.',
        }, null, 2));
        return 0;
      }
      return runDouyinCli(['publish', resolvePath(appRoot)]);
    }
    default:
      console.error(`unknown command: ${command}`);
      console.log(HELP);
      return 1;
  }
}

if (process.argv[1] && realpathSync(fileURLToPath(import.meta.url)) === realpathSync(resolve(process.argv[1]))) {
  process.exitCode = main();
}
