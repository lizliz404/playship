import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync , realpathSync} from 'node:fs';
import { dirname, join , resolve} from 'node:path';
import { fileURLToPath } from 'node:url';
import { fingerprintTree, parseArgs, readJson, resolveAppAndDist } from './scripts/kit-utils.mjs';
import { INSTALL_COMMAND, resolveToyBinary, runToyCli, SKILL_INSTALL_COMMAND } from './scripts/toy-cli.mjs';

const kitDir = dirname(fileURLToPath(import.meta.url));
const PENDING_FILE = '.toy-preview-pending.json';

const HELP = `Bilibili Toy studio kit (symmetry with wechat/wx.mjs, taptap/tap.mjs, douyin/dy.mjs)

Usage:
  node toy-kit.mjs verify <game-dir|dist-dir> [--json] [--skip-doctor]
  node toy-kit.mjs sync <game-dir> [--check]
  node toy-kit.mjs pack <game-dir|dist-dir> --out-dir <dir>
  node toy-kit.mjs preview <game-dir> [--dry-run] [--id <toy-id>]
  node toy-kit.mjs submit <game-dir> --confirm-preview [--id <toy-id>]
  node toy-kit.mjs doctor
  node toy-kit.mjs login | whoami | mylist | stats | notify
`;

function runScript(script, args) {
  const res = spawnSync(process.execPath, [join(kitDir, 'scripts', script), ...args], { stdio: 'inherit' });
  return res.status === null ? 1 : res.status;
}

function buildCreateOrUpdateArgs(appRoot, distDir, config, id, includeYes) {
  const args = id ? ['update', String(id), distDir] : ['create', distDir];
  if (config?.title) args.push('--title', config.title);
  if (!id && config?.slug) args.push('--slug', config.slug);
  if (config?.category) args.push('--category', config.category);
  if (config?.visibility) args.push('--visibility', config.visibility);
  if (config?.theme) args.push('--theme', config.theme);
  if (config?.poster && existsSync(join(appRoot, config.poster))) args.push('--poster', join(appRoot, config.poster));
  if (config?.icon && existsSync(join(appRoot, config.icon))) args.push('--icon', join(appRoot, config.icon));
  args.push('--json');
  if (includeYes) args.push('--yes');
  return args;
}

export function main(argv = process.argv.slice(2)) {
  const [command, ...rest] = argv;
  if (!command || command === '--help' || command === 'help') {
    console.log(HELP);
    return command ? 0 : 1;
  }

  switch (command) {
    case 'verify':
      return runScript('verify-toy-studio.mjs', rest);
    case 'sync':
      return runScript('sync-runtime.mjs', rest);
    case 'pack':
      return runScript('submission-pack.mjs', rest);
    case 'doctor': {
      const bin = resolveToyBinary();
      const info = {
        toyBinary: bin,
        installed: Boolean(bin),
        installCommand: INSTALL_COMMAND,
        skillInstallCommand: SKILL_INSTALL_COMMAND,
        doctorScript: join(kitDir, 'vendor', 'toy_doctor.py'),
      };
      console.log(JSON.stringify(info, null, 2));
      return 0;
    }
    case 'preview': {
      const { flags, positional } = parseArgs(rest);
      const target = positional[0];
      if (!target) {
        console.error('Usage: node toy-kit.mjs preview <game-dir> [--dry-run] [--id <toy-id>]');
        return 1;
      }
      const verifyExit = runScript('verify-toy-studio.mjs', [target]);
      if (verifyExit !== 0) return verifyExit;
      const { appRoot, distDir } = resolveAppAndDist(target);
      const config = existsSync(join(appRoot, 'toy.config.json'))
        ? readJson(join(appRoot, 'toy.config.json'), 'toy.config.json')
        : {};
      const id = flags.id || config.toyId || null;
      const cliArgs = buildCreateOrUpdateArgs(appRoot, distDir, config, id, false);
      if (flags['dry-run']) {
        console.log(JSON.stringify({ ok: true, dryRun: true, binaryInstalled: Boolean(resolveToyBinary()), command: ['toy', ...cliArgs] }, null, 2));
        return 0;
      }
      const res = runToyCli(cliArgs, { capture: true });
      if (res.missing || res.status !== 0) {
        process.stderr.write(res.stderr || res.stdout);
        return res.status;
      }
      const fp = fingerprintTree(distDir, [
        config.poster ? join(appRoot, config.poster) : null,
        config.icon ? join(appRoot, config.icon) : null,
      ].filter(Boolean));
      let parsed = {};
      try { parsed = JSON.parse(res.stdout); } catch { /* leave raw */ }
      writeFileSync(join(appRoot, PENDING_FILE), `${JSON.stringify({ id, fingerprint: fp, args: cliArgs, preview: parsed, createdAt: new Date().toISOString() }, null, 2)}\n`);
      console.log(res.stdout.trim());
      return 0;
    }
    case 'submit': {
      const { flags, positional } = parseArgs(rest);
      const target = positional[0];
      if (!target || !flags['confirm-preview']) {
        console.error('Refusing to submit without explicit --confirm-preview after opening preview_url.');
        return 1;
      }
      const { appRoot, distDir } = resolveAppAndDist(target);
      const pendingPath = join(appRoot, PENDING_FILE);
      if (!existsSync(pendingPath)) {
        console.error(`Missing ${PENDING_FILE}; run "toy-kit.mjs preview ${target}" first.`);
        return 1;
      }
      const pending = JSON.parse(readFileSync(pendingPath, 'utf8'));
      const config = existsSync(join(appRoot, 'toy.config.json'))
        ? readJson(join(appRoot, 'toy.config.json'), 'toy.config.json')
        : {};
      const fp = fingerprintTree(distDir, [
        config.poster ? join(appRoot, config.poster) : null,
        config.icon ? join(appRoot, config.icon) : null,
      ].filter(Boolean));
      if (fp !== pending.fingerprint) {
        console.error('Package fingerprint changed since preview; re-run preview before submitting.');
        return 1;
      }
      const cliArgs = buildCreateOrUpdateArgs(appRoot, distDir, config, flags.id || pending.id || null, true);
      const res = runToyCli(cliArgs, { capture: false });
      return res.status;
    }
    case 'login':
    case 'whoami':
    case 'mylist':
    case 'stats':
    case 'notify': {
      const res = runToyCli([command, ...rest], { capture: false });
      if (res.missing) process.stderr.write(res.stderr);
      return res.status;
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
