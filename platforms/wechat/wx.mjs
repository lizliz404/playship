import { realpathSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join , resolve} from 'node:path';
import { fileURLToPath } from 'node:url';

const kitDir = dirname(fileURLToPath(import.meta.url));
const commands = {
  verify: 'verify-wechat-studio.mjs',
  sync: 'sync-runtime.mjs',
  upload: 'upload-wechat.mjs',
  pack: 'submission-pack.mjs',
};

const HELP = `WeChat mini-game studio kit (WeChat-only, no multi-platform abstraction)\n\nUsage:\n  node wx.mjs verify <game-dir|dist-dir> [verify options]\n  node wx.mjs sync <game-dir> [--check]\n  node wx.mjs upload <game-dir|dist-dir> (--dry-run|--preview|--upload) [options]\n  node wx.mjs pack <game-dir|dist-dir> [--out-dir <path>]\n\nCommand help:\n  node wx.mjs verify --help\n  node wx.mjs sync --help\n  node wx.mjs upload --help\n  node wx.mjs pack --help\n`;

function printHelp() {
  console.log(HELP);
}

export function main(argv = process.argv.slice(2)) {
  const [command, ...rest] = argv;
  if (!command || command === '--help' || command === 'help') { printHelp(); return command ? 0 : 1; }
  const script = commands[command];
  if (!script) {
    console.error(`unknown command: ${command}`);
    printHelp();
    return 1;
  }
  const result = spawnSync(process.execPath, [join(kitDir, 'scripts', script), ...rest], { stdio: 'inherit' });
  if (result.error) {
    console.error(result.error.message);
    return 1;
  }
  return result.status === null ? 1 : result.status;
}

if (process.argv[1] && realpathSync(fileURLToPath(import.meta.url)) === realpathSync(resolve(process.argv[1]))) process.exitCode = main();
