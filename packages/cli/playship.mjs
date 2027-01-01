#!/usr/bin/env node
/**
 * playship — Zero-dependency multi-target CLI for HTML5 / Three.js / Canvas games.
 *
 * Build once. Ship to Web, WeChat Mini-Game, Douyin Xiaozhan, Bilibili Toy, and TapTap Play,
 * with a Multimodal Cold-Start Critic.
 *
 * Usage:
 *   playship <status|verify|build|pack|sync-hub|critic> [game-name|--all]
 *     [--dir <workspace>] [--target web|taptap|toy|wechat|douyin]
 *     [--json] [--dry-run] [--preset mobile|desktop] [--out <file.mp4>]
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync , realpathSync} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { VALID_TARGETS } from './viteTargetPlugin.mjs';

const THIS_DIR = dirname(fileURLToPath(import.meta.url));
export const PLAYSHIP_ROOT = resolve(THIS_DIR, '..', '..');
export const DEFAULT_WORKSPACE_ROOT = process.cwd();
export const VALID_COMMANDS = /** @type {const} */ ([
  'status',
  'verify',
  'build',
  'pack',
  'sync-hub',
  'critic',
]);

const TARGET_DIR_MAP = {
  taptap: 'taptap-play',
  toy: 'bilibili-toy',
  wechat: 'wechat-minigame',
  douyin: 'douyin-xiaozhan',
  crazygames: 'crazygames',
};

const DOC_FILES = ['README.md', 'DESIGN.md', 'ONTOLOGY.md', 'IA.md', 'KERNEL.md'];

const HELP = `playship — Build once. Ship everywhere. (zero-dependency CLI)

Usage:
  playship <command> [game-name|--all] [options]

Commands:
  status      Scan workspace game repos and print capability/gate/platform matrix
  verify      Run verify:all (web) or target-specific verification gate
  build       Build web or target bundle via game scripts
  pack        Pack target submission artifact into <tmpdir>/<game>-<target>-pack
  sync-hub    Sync game dist to a portal hub (via sync script in package.json)
  critic      Record Cold-Start Critic audiovisual playthrough MP4

Options:
  --all                 Apply command to all matching games
  --target <name>       web | taptap | toy | wechat | douyin | crazygames (default: web)
  --preset <name>       mobile | desktop for critic (default: mobile)
  --out <path.mp4>      Output path for critic
  --dir <path>          Workspace directory to scan (default: current directory)
  --root <path>         Alias for --dir
  --json                Emit machine-readable JSON output
  --dry-run             Print planned commands without executing
  -h, --help            Show help

Examples:
  playship status
  playship status --dir ./my-games --json
  playship verify my-game --target douyin
  playship pack my-game --target toy --dry-run
  playship critic my-game --preset mobile --out ./out/critic.mp4
`;

function safeReadJson(filePath) {
  try {
    return JSON.parse(readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

/**
 * @param {string[]} argv
 */
export function parseCliArgs(argv) {
  const opts = {
    command: null,
    game: null,
    all: false,
    target: 'web',
    preset: 'mobile',
    out: null,
    root: DEFAULT_WORKSPACE_ROOT,
    json: false,
    dryRun: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-h' || a === '--help') {
      opts.help = true;
    } else if (a === '--all') {
      opts.all = true;
    } else if (a === '--json') {
      opts.json = true;
    } else if (a === '--dry-run') {
      opts.dryRun = true;
    } else if (a === '--target' && argv[i + 1]) {
      opts.target = argv[++i];
    } else if ((a === '--dir' || a === '--root') && argv[i + 1]) {
      opts.root = resolve(argv[++i]);
    } else if (a === '--preset' && argv[i + 1]) {
      opts.preset = argv[++i];
    } else if (a === '--out' && argv[i + 1]) {
      opts.out = argv[++i];
    } else if (!a.startsWith('-')) {
      if (!opts.command) opts.command = a;
      else if (!opts.game) opts.game = a;
      else throw new Error(`Unexpected positional argument: ${a}`);
    } else {
      throw new Error(`Unknown flag: ${a}`);
    }
  }

  if (opts.help) return opts;
  if (!opts.command) {
    opts.command = 'status';
  }
  if (!VALID_COMMANDS.includes(opts.command)) {
    throw new Error(`Unknown command "${opts.command}". Expected: ${VALID_COMMANDS.join(', ')}`);
  }
  if (!VALID_TARGETS.includes(opts.target)) {
    throw new Error(`Unknown target "${opts.target}". Expected: ${VALID_TARGETS.join(', ')}`);
  }
  if (opts.preset !== 'mobile' && opts.preset !== 'desktop') {
    throw new Error(`Unknown preset "${opts.preset}". Expected: mobile, desktop`);
  }
  return opts;
}

function findCriticScenario(gameDir, gameName, manifest, workspaceRoot) {
  const candidates = [];
  if (manifest?.critic?.scenario) {
    candidates.push(resolve(gameDir, manifest.critic.scenario));
    candidates.push(resolve(workspaceRoot, 'critic', 'scenarios', manifest.critic.scenario));
    candidates.push(resolve(workspaceRoot, '_system', 'cold-start-critic', 'scenarios', manifest.critic.scenario));
    candidates.push(resolve(PLAYSHIP_ROOT, 'critic', 'scenarios', manifest.critic.scenario));
  }
  candidates.push(join(gameDir, 'critic', 'scenario.mjs'));
  candidates.push(join(workspaceRoot, 'critic', 'scenarios', `${gameName}.mjs`));
  candidates.push(join(workspaceRoot, '_system', 'cold-start-critic', 'scenarios', `${gameName}.mjs`));
  candidates.push(join(PLAYSHIP_ROOT, 'critic', 'scenarios', `${gameName}.mjs`));
  return candidates.find((p) => existsSync(p)) || null;
}

function detectHubHosts(workspaceRoot) {
  if (!existsSync(workspaceRoot)) return [];
  const hosts = [];
  for (const entry of readdirSync(workspaceRoot)) {
    if (entry.startsWith('.') || entry.startsWith('_')) continue;
    const full = join(workspaceRoot, entry);
    try {
      if (!statSync(full).isDirectory()) continue;
    } catch {
      continue;
    }
    if (!existsSync(join(full, 'package.json'))) continue;
    const manifest = safeReadJson(join(full, 'game.manifest.json'));
    if (manifest?.hub?.host === true || existsSync(join(full, 'public', 'play'))) {
      hosts.push({ name: entry, dir: full });
    }
  }
  return hosts;
}

function findSyncHubScript(scripts, manifest) {
  if (manifest?.hub?.syncScript && scripts[manifest.hub.syncScript]) {
    return manifest.hub.syncScript;
  }
  if (scripts['sync:hub']) return 'sync:hub';
  const legacy = Object.keys(scripts).find((k) => k.startsWith('sync:') && k !== 'sync:runtime');
  return legacy || null;
}

/**
 * Inspect a single game directory and return structured studio metadata.
 * @param {string} gameDir
 * @param {string} [workspaceRoot]
 * @param {{ name: string, dir: string }[]} [hubHosts]
 */
export function inspectGame(gameDir, workspaceRoot = DEFAULT_WORKSPACE_ROOT, hubHosts = null) {
  const name = gameDir.split(/[\\/]/).filter(Boolean).pop() || '';
  const pkg = safeReadJson(join(gameDir, 'package.json')) || {};
  const scripts = pkg.scripts && typeof pkg.scripts === 'object' ? pkg.scripts : {};
  const manifestPath = join(gameDir, 'game.manifest.json');
  const manifest = existsSync(manifestPath) ? safeReadJson(manifestPath) : null;

  const docs = {};
  for (const d of DOC_FILES) {
    docs[d] = existsSync(join(gameDir, d));
  }

  const targets = {
    web: Boolean(scripts.build || existsSync(join(gameDir, 'index.html'))),
    taptap: Boolean(
      manifest?.targets?.taptap?.enabled ||
      existsSync(join(gameDir, TARGET_DIR_MAP.taptap)) ||
      scripts['build:taptap'] ||
      scripts['verify:taptap'],
    ),
    toy: Boolean(
      manifest?.targets?.toy?.enabled ||
      existsSync(join(gameDir, TARGET_DIR_MAP.toy)) ||
      scripts['build:toy'] ||
      scripts['verify:toy'],
    ),
    wechat: Boolean(
      manifest?.targets?.wechat?.enabled ||
      existsSync(join(gameDir, TARGET_DIR_MAP.wechat)) ||
      scripts['build:wechat'] ||
      scripts['verify:wechat'],
    ),
    douyin: Boolean(
      manifest?.targets?.douyin?.enabled ||
      existsSync(join(gameDir, TARGET_DIR_MAP.douyin)) ||
      scripts['build:dy'] ||
      scripts['verify:dy'] ||
      scripts['build:douyin'] ||
      scripts['verify:douyin'],
    ),
    crazygames: Boolean(
      manifest?.targets?.crazygames?.enabled ||
      existsSync(join(gameDir, TARGET_DIR_MAP.crazygames)) ||
      scripts['build:crazygames'] ||
      scripts['verify:crazygames'],
    ),
  };

  const hosts = hubHosts ?? detectHubHosts(workspaceRoot);
  const isHubHost = Boolean(manifest?.hub?.host === true || hosts.some((h) => h.dir === gameDir));
  const hubSlug = manifest?.hub?.slug || name;
  const hubDestRel = manifest?.hub?.dest || join('public', 'play', hubSlug);
  const inHub = isHubHost || hosts.some((h) => existsSync(join(h.dir, hubDestRel)));
  const syncHubScript = findSyncHubScript(scripts, manifest);

  return {
    name,
    dir: gameDir,
    hasManifest: Boolean(manifest),
    manifestId: manifest?.id || null,
    docs,
    docCount: Object.values(docs).filter(Boolean).length,
    hasVerifyAll: Boolean(scripts['verify:all']),
    hasDist: existsSync(join(gameDir, 'dist', 'index.html')),
    hasSyncHub: Boolean(syncHubScript),
    syncHubScript,
    targets,
    criticScenario: findCriticScenario(gameDir, name, manifest, workspaceRoot),
    hubSlug,
    inHub,
    isHubHost,
    scripts,
  };
}

/**
 * Discover all game repositories (directories containing package.json, excluding _system/hidden).
 * Also treats workspaceRoot itself as a game if it directly contains package.json + game.manifest.json or index.html.
 * @param {string} [workspaceRoot]
 */
export function discoverGames(workspaceRoot = DEFAULT_WORKSPACE_ROOT) {
  if (!existsSync(workspaceRoot)) return [];
  const entries = readdirSync(workspaceRoot).sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
  const hubHosts = detectHubHosts(workspaceRoot);
  const games = [];
  for (const entry of entries) {
    if (entry.startsWith('.') || entry.startsWith('_')) continue;
    const full = join(workspaceRoot, entry);
    let isDir = false;
    try {
      isDir = statSync(full).isDirectory();
    } catch {
      continue;
    }
    if (!isDir) continue;
    if (!existsSync(join(full, 'package.json'))) continue;
    games.push(inspectGame(full, workspaceRoot, hubHosts));
  }
  if (
    games.length === 0 &&
    existsSync(join(workspaceRoot, 'package.json')) &&
    (existsSync(join(workspaceRoot, 'game.manifest.json')) || existsSync(join(workspaceRoot, 'index.html')))
  ) {
    games.push(inspectGame(workspaceRoot, dirname(workspaceRoot), hubHosts));
  }
  return games;
}

function pad(str, width) {
  const s = String(str);
  return s.length >= width ? s : s + ' '.repeat(width - s.length);
}

/**
 * Render crisp status matrix table.
 * @param {ReturnType<typeof inspectGame>[]} games
 */
export function formatStatusTable(games) {
  if (games.length === 0) {
    return 'No game projects found in workspace. Pass --dir <workspace> or initialize a game with package.json.';
  }
  const cols = [
    { label: 'GAME', width: Math.max(15, ...games.map((g) => g.name.length)) + 1 },
    { label: 'DOCS', width: 7 },
    { label: 'VERIFY', width: 7 },
    { label: 'MANIF', width: 6 },
    { label: 'TARGETS', width: 28 },
    { label: 'CRITIC', width: 7 },
    { label: 'HUB', width: 6 },
  ];

  const header = cols.map((c) => pad(c.label, c.width)).join(' ');
  const sep = cols.map((c) => '-'.repeat(c.width)).join(' ');
  const lines = [header, sep];

  for (const g of games) {
    const docTag = `${g.docCount}/${DOC_FILES.length}`;
    const verifyTag = g.hasVerifyAll ? 'OK' : '-';
    const manifTag = g.hasManifest ? 'YES' : '-';
    const targetList = VALID_TARGETS.filter((t) => g.targets[t]).join(',') || '-';
    const criticTag = g.criticScenario ? 'YES' : '-';
    const hubTag = g.isHubHost ? 'HOST' : g.inHub ? 'YES' : '-';
    const row = [
      pad(g.name, cols[0].width),
      pad(docTag, cols[1].width),
      pad(verifyTag, cols[2].width),
      pad(manifTag, cols[3].width),
      pad(targetList, cols[4].width),
      pad(criticTag, cols[5].width),
      pad(hubTag, cols[6].width),
    ];
    lines.push(row.join(' '));
  }

  const summary = `\nTotal: ${games.length} games | verify:all=${games.filter((g) => g.hasVerifyAll).length} | manifest=${games.filter((g) => g.hasManifest).length} | taptap=${games.filter((g) => g.targets.taptap).length} | toy=${games.filter((g) => g.targets.toy).length} | wechat=${games.filter((g) => g.targets.wechat).length} | douyin=${games.filter((g) => g.targets.douyin).length} | crazygames=${games.filter((g) => g.targets.crazygames).length} | critic=${games.filter((g) => g.criticScenario).length}`;
  return lines.join('\n') + summary;
}

function resolveKitEntry(kitRel) {
  return join(PLAYSHIP_ROOT, kitRel);
}

/**
 * Resolve the executable command plan for a given action and game.
 * Returns `{ cmd, args, cwd }` or `{ skipped: true, reason }`.
 */
export function planCommand(command, game, opts = {}) {
  const target = opts.target || 'web';
  const root = opts.root || DEFAULT_WORKSPACE_ROOT;
  const s = game.scripts || {};
  const pm = existsSync(join(game.dir, 'pnpm-lock.yaml')) ? 'pnpm' : 'npm';

  if (command === 'verify') {
    if (target === 'web') {
      if (!s['verify:all']) return { skipped: true, reason: 'missing verify:all script' };
      return { cmd: pm, args: ['run', 'verify:all'], cwd: game.dir };
    }
    if (!game.targets[target]) return { skipped: true, reason: `no ${target} target` };
    if (target === 'taptap') {
      if (s['verify:taptap']) return { cmd: pm, args: ['run', 'verify:taptap'], cwd: game.dir };
      return {
        cmd: process.execPath,
        args: [resolveKitEntry('platforms/taptap/tap.mjs'), 'verify', join(game.dir, 'taptap-play')],
        cwd: game.dir,
      };
    }
    if (target === 'toy') {
      if (s['verify:toy']) return { cmd: pm, args: ['run', 'verify:toy'], cwd: game.dir };
      return {
        cmd: process.execPath,
        args: [resolveKitEntry('platforms/bilibili-toy/toy-kit.mjs'), 'verify', join(game.dir, 'bilibili-toy')],
        cwd: game.dir,
      };
    }
    if (target === 'wechat') {
      if (s['verify:wechat']) return { cmd: pm, args: ['run', 'verify:wechat'], cwd: game.dir };
      return {
        cmd: process.execPath,
        args: [resolveKitEntry('platforms/wechat/wx.mjs'), 'verify', join(game.dir, 'wechat-minigame')],
        cwd: game.dir,
      };
    }
    if (target === 'douyin') {
      if (s['verify:dy']) return { cmd: pm, args: ['run', 'verify:dy'], cwd: game.dir };
      if (s['verify:douyin']) return { cmd: pm, args: ['run', 'verify:douyin'], cwd: game.dir };
      return {
        cmd: process.execPath,
        args: [resolveKitEntry('platforms/douyin/dy.mjs'), 'verify', join(game.dir, 'douyin-xiaozhan')],
        cwd: game.dir,
      };
    }
    if (target === 'crazygames') {
      if (s['verify:crazygames']) return { cmd: pm, args: ['run', 'verify:crazygames'], cwd: game.dir };
      return {
        cmd: process.execPath,
        args: [resolveKitEntry('platforms/crazygames/cg.mjs'), 'verify', join(game.dir, 'crazygames')],
        cwd: game.dir,
      };
    }
  }

  if (command === 'build') {
    if (target === 'web') {
      if (!s.build) return { skipped: true, reason: 'missing build script' };
      return { cmd: pm, args: ['run', 'build'], cwd: game.dir };
    }
    const scriptKey = target === 'douyin' ? (s['build:dy'] ? 'build:dy' : 'build:douyin') : `build:${target}`;
    if (!game.targets[target]) return { skipped: true, reason: `no ${target} target` };
    if (s[scriptKey]) return { cmd: pm, args: ['run', scriptKey], cwd: game.dir };
    return { skipped: true, reason: `missing ${scriptKey} script` };
  }

  if (command === 'pack') {
    if (target === 'web') return { skipped: true, reason: 'pack requires a sandbox target (taptap|toy|wechat|douyin|crazygames)' };
    if (!game.targets[target]) return { skipped: true, reason: `no ${target} target` };
    const packScript = `pack:${target}`;
    if (s[packScript]) return { cmd: pm, args: ['run', packScript], cwd: game.dir };
    const outDir = join(tmpdir(), `${game.name}-${target}-pack`);
    const kitMap = {
      taptap: 'platforms/taptap/tap.mjs',
      toy: 'platforms/bilibili-toy/toy-kit.mjs',
      wechat: 'platforms/wechat/wx.mjs',
      douyin: 'platforms/douyin/dy.mjs',
      crazygames: 'platforms/crazygames/cg.mjs',
    };
    const subDir = TARGET_DIR_MAP[target];
    return {
      cmd: process.execPath,
      args: [resolveKitEntry(kitMap[target]), 'pack', join(game.dir, subDir), '--out-dir', outDir],
      cwd: game.dir,
    };
  }

  if (command === 'sync-hub') {
    if (game.isHubHost) return { skipped: true, reason: 'project is a hub host' };
    if (!game.syncHubScript) return { skipped: true, reason: 'missing hub sync script' };
    return { cmd: pm, args: ['run', game.syncHubScript], cwd: game.dir };
  }

  if (command === 'critic') {
    if (!game.hasDist) return { skipped: true, reason: 'missing dist/index.html (build first)' };
    const preset = opts.preset || 'mobile';
    const outFile = opts.out || join(tmpdir(), `${game.name}-critic`, `${preset}-playthrough.mp4`);
    const args = [
      resolveKitEntry('critic/record-playthrough.mjs'),
      '--dist', join(game.dir, 'dist'),
      '--preset', preset,
      '--out', outFile,
    ];
    if (game.criticScenario) {
      args.push('--scenario', game.criticScenario);
    }
    return { cmd: process.execPath, args, cwd: root };
  }

  return { skipped: true, reason: `unsupported command: ${command}` };
}

function selectGames(games, opts) {
  if (opts.all || (!opts.game && opts.command === 'status')) {
    return games;
  }
  if (!opts.game) {
    throw new Error(`Command "${opts.command}" requires <game-name> or --all`);
  }
  const exact = games.find((g) => g.name.toLowerCase() === opts.game.toLowerCase());
  if (!exact) {
    throw new Error(`Game "${opts.game}" not found. Available: ${games.map((g) => g.name).join(', ')}`);
  }
  return [exact];
}

export function main(argv = process.argv.slice(2)) {
  let opts;
  try {
    opts = parseCliArgs(argv);
  } catch (err) {
    console.error(`playship: ${err.message}`);
    return 1;
  }
  if (opts.help) {
    console.log(HELP);
    return 0;
  }

  const allGames = discoverGames(opts.root);
  let selected;
  try {
    selected = selectGames(allGames, opts);
  } catch (err) {
    console.error(`playship: ${err.message}`);
    return 1;
  }

  if (opts.command === 'status') {
    if (opts.json) {
      console.log(JSON.stringify({ root: opts.root, games: selected }, null, 2));
    } else {
      console.log(formatStatusTable(selected));
    }
    return 0;
  }

  const results = [];
  let failed = 0;
  for (const g of selected) {
    const plan = planCommand(opts.command, g, opts);
    if (plan.skipped) {
      results.push({ game: g.name, status: 'skipped', reason: plan.reason });
      if (!opts.json) console.log(`[skip] ${g.name} (${opts.command}/${opts.target}): ${plan.reason}`);
      continue;
    }
    if (opts.dryRun) {
      const cmdStr = `${plan.cmd} ${plan.args.join(' ')}`;
      results.push({ game: g.name, status: 'dry-run', cmd: cmdStr, cwd: plan.cwd });
      if (!opts.json) console.log(`[dry-run] ${g.name}: (cd ${plan.cwd} && ${cmdStr})`);
      continue;
    }
    if (!opts.json) console.log(`[run] ${g.name}: ${plan.cmd} ${plan.args.join(' ')}`);
    const res = spawnSync(plan.cmd, plan.args, { cwd: plan.cwd, stdio: opts.json ? 'pipe' : 'inherit' });
    const ok = res.status === 0;
    if (!ok) failed++;
    results.push({ game: g.name, status: ok ? 'ok' : 'fail', exitCode: res.status ?? 1 });
  }

  if (opts.json) {
    console.log(JSON.stringify({ command: opts.command, target: opts.target, results }, null, 2));
  }
  return failed > 0 ? 1 : 0;
}

const isEntrypoint = process.argv[1] && realpathSync(fileURLToPath(import.meta.url)) === realpathSync(resolve(process.argv[1]));
if (isEntrypoint) {
  process.exit(main());
}
