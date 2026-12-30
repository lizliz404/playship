import { existsSync, readFileSync, statSync , realpathSync} from 'node:fs';
import { basename, join , resolve} from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  findProjectLayout, formatKiB, imageDimensions, lineCol, loadGameConfig, parseArgs,
  posixRelative, readJson, sha256File, stripComments, walkFiles,
} from './kit-utils.mjs';

const HARD_MAIN_BYTES = 4 * 1024 * 1024;
const HARD_TOTAL_BYTES = 30 * 1024 * 1024;
const DEFAULT_STUDIO_BUDGET_BYTES = Math.floor(3.5 * 1024 * 1024);
const SHARE_ASPECT = 1.25;
const SHARE_TOLERANCE = 0.03;

const PURITY_PATTERNS = [
  { label: 'document.', regex: /\bdocument\s*\./g },
  { label: 'window.', regex: /\bwindow\s*\./g },
  { label: 'navigator', regex: /\bnavigator\b/g },
  { label: 'localStorage', regex: /\blocalStorage\b/g },
  { label: 'sessionStorage', regex: /\bsessionStorage\b/g },
  { label: 'XMLHttpRequest', regex: /\bXMLHttpRequest\b/g },
  { label: 'HTMLElement', regex: /\bHTMLElement\b/g },
  { label: 'matchMedia', regex: /\bmatchMedia\b/g },
  { label: 'eval(', regex: /\beval\s*\(/g },
  { label: 'new Function', regex: /\bnew\s+Function\b/g },
  { label: 'globalThis', regex: /\bglobalThis\b/g },
  { label: 'dynamic script injection', regex: /\bcreateElement(?:NS)?\s*\(\s*['"]script/gi },
];
const FORBIDDEN_ASSET_EXTENSIONS = new Set(['.webp', '.woff2', '.svg', '.avif']);
const SOURCE_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs']);

function extension(file) {
  const base = basename(file).toLowerCase();
  const idx = base.lastIndexOf('.');
  return idx >= 0 ? base.slice(idx) : '';
}

function isSourceFile(file) {
  const lower = file.toLowerCase();
  return SOURCE_EXTENSIONS.has(extension(lower)) && !lower.endsWith('.d.ts');
}

function pushIssue(issues, code, file, message, line, column) {
  issues.push({ code, file: file || null, line: line || null, column: column || null, message });
}

function scanPurityFile(file, displayPath, text, issues) {
  const clean = stripComments(text);
  for (const pattern of PURITY_PATTERNS) {
    pattern.regex.lastIndex = 0;
    const match = pattern.regex.exec(clean);
    if (match) {
      const loc = lineCol(clean, match.index);
      pushIssue(issues, 'purity', displayPath, `forbidden DOM/BOM/eval reference: ${pattern.label}`, loc.line, loc.column);
    }
  }
}

function sourceRoots(appRoot, explicitSrc) {
  if (explicitSrc) return [explicitSrc];
  return [join(appRoot, 'src'), join(appRoot, 'openDataContext')].filter((dir) => existsSync(dir));
}

function deprecatedExempt(displayPath) {
  const normalized = displayPath.split('\\').join('/');
  return normalized === 'wechat-kit/runtime/safeArea.ts' || normalized === 'studio-runtime/safeArea.ts' || normalized.endsWith('/wechat-kit/runtime/safeArea.ts');
}

function scanSourceTree(root, appRoot, issues, socialHits) {
  for (const file of walkFiles(root)) {
    if (!isSourceFile(file)) continue;
    const rel = posixRelative(appRoot, file);
    const text = readFileSync(file, 'utf8');
    scanPurityFile(file, rel, text, issues);
    if (/getFriendCloudStorage|getGroupCloudStorage|setUserCloudStorage/.test(text)) socialHits.push(rel);
    const clean = stripComments(text);
    if (/\bgetSystemInfoSync\b/.test(clean) && !deprecatedExempt(rel)) {
      const idx = clean.indexOf('getSystemInfoSync');
      const loc = lineCol(clean, idx);
      pushIssue(issues, 'deprecated-wx-api', rel, 'wx.getSystemInfoSync is deprecated outside synced wechat-kit/runtime/safeArea.ts', loc.line, loc.column);
    }
  }
}

function parseGameJson(distDir, issues) {
  const file = join(distDir, 'game.json');
  if (!existsSync(file)) {
    pushIssue(issues, 'config', 'dist/game.json', 'missing game.json');
    return null;
  }
  try {
    const parsed = readJson(file, 'dist/game.json');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      pushIssue(issues, 'config', 'dist/game.json', 'game.json must be a JSON object');
      return null;
    }
    return parsed;
  } catch (err) {
    pushIssue(issues, 'config', 'dist/game.json', err instanceof Error ? err.message : String(err));
    return null;
  }
}

function parseProjectConfig(distDir, issues) {
  const file = join(distDir, 'project.config.json');
  if (!existsSync(file)) {
    pushIssue(issues, 'config', 'dist/project.config.json', 'missing project.config.json');
    return null;
  }
  try {
    const parsed = readJson(file, 'dist/project.config.json');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      pushIssue(issues, 'config', 'dist/project.config.json', 'project.config.json must be a JSON object');
      return null;
    }
    return parsed;
  } catch (err) {
    pushIssue(issues, 'config', 'dist/project.config.json', err instanceof Error ? err.message : String(err));
    return null;
  }
}

function subpackageRoots(gameJson) {
  const list = gameJson && Array.isArray(gameJson.subpackages || gameJson.subPackages) ? (gameJson.subpackages || gameJson.subPackages) : [];
  return list.map((entry) => String(entry && entry.root || '').replace(/^\/+|\/+$/g, '')).filter(Boolean).map((root) => `${root}/`);
}

function validateConfigs(gameJson, projectConfig, options, issues, distDir) {
  if (gameJson) {
    if (gameJson.deviceOrientation !== options.orientation) {
      pushIssue(issues, 'config', 'dist/game.json', `deviceOrientation must be "${options.orientation}" (got ${String(gameJson.deviceOrientation)})`);
    }
    const openDataDir = join(distDir, 'openDataContext');
    const hasOpenDataFiles = existsSync(join(openDataDir, 'index.js'));
    if (gameJson.openDataContext && !hasOpenDataFiles) pushIssue(issues, 'config', 'dist/game.json', `openDataContext declared but dist/openDataContext/index.js is missing`);
    if (!gameJson.openDataContext && hasOpenDataFiles) pushIssue(issues, 'config', 'dist/game.json', 'dist/openDataContext/index.js exists but game.json does not declare openDataContext');
  }
  if (projectConfig) {
    if (projectConfig.compileType !== options.compileType) {
      pushIssue(issues, 'config', 'dist/project.config.json', `compileType must be "${options.compileType}" (got ${String(projectConfig.compileType)})`);
    }
    if (typeof projectConfig.appid !== 'string' || projectConfig.appid.length === 0) pushIssue(issues, 'config', 'dist/project.config.json', 'appid must be a non-empty string');
    if (typeof projectConfig.libVersion !== 'string' || projectConfig.libVersion.length === 0) pushIssue(issues, 'config', 'dist/project.config.json', 'libVersion must be a non-empty string');
    if (typeof projectConfig.projectname !== 'string' || projectConfig.projectname.length === 0) pushIssue(issues, 'config', 'dist/project.config.json', 'projectname must be a non-empty string');
    if (!projectConfig.setting || typeof projectConfig.setting !== 'object') pushIssue(issues, 'config', 'dist/project.config.json', 'setting must be an object');
  }
}

function scanCnStrings(distDir, distFiles, forbiddenStrings, requiredTitle, cnRelease, issues) {
  if (forbiddenStrings.length === 0 && !(cnRelease && requiredTitle)) return;
  const textFiles = [join(distDir, 'game.json'), join(distDir, 'project.config.json'), ...distFiles.filter((file) => extension(file) === '.js')];
  const corpus = textFiles.filter((file) => existsSync(file)).map((file) => ({ file, text: readFileSync(file, 'utf8') }));
  for (const forbidden of forbiddenStrings) {
    for (const item of corpus) {
      const idx = item.text.toLowerCase().indexOf(forbidden.toLowerCase());
      if (idx >= 0) {
        const loc = lineCol(item.text, idx);
        pushIssue(issues, 'cn-string-leak', posixRelative(distDir, item.file), `CN forbidden string leaked: ${JSON.stringify(forbidden)}`, loc.line, loc.column);
        break;
      }
    }
  }
  if (cnRelease && requiredTitle) {
    const found = corpus.some((item) => item.text.includes(requiredTitle));
    if (!found) pushIssue(issues, 'cn-title', 'dist', `CN required title ${JSON.stringify(requiredTitle)} not found in dist config/bundle corpus`);
  }
}

function findShareCard(distDir, distFiles, configured, issues) {
  if (configured) {
    const rel = String(configured).replace(/^\/+/, '');
    const full = join(distDir, rel);
    if (!existsSync(full)) {
      pushIssue(issues, 'share-card', `dist/${rel}`, 'configured 5:4 share card is missing');
      return null;
    }
    return { full, rel };
  }
  const candidates = distFiles.filter((file) => /(^|\/)share[^/]*\.(png|jpe?g)$/i.test(posixRelative(distDir, file))).sort();
  if (candidates.length === 0) {
    pushIssue(issues, 'share-card', 'dist/assets/share-5x4.png', 'missing 5:4 share card (PNG/JPG; configure shareCard if nonstandard)');
    return null;
  }
  return { full: candidates[0], rel: posixRelative(distDir, candidates[0]) };
}

function validateShareCard(distDir, distFiles, configured, issues) {
  const card = findShareCard(distDir, distFiles, configured, issues);
  if (!card) return null;
  const dims = imageDimensions(card.full);
  if (!dims) {
    pushIssue(issues, 'share-card', `dist/${card.rel}`, 'share card dimensions are unreadable; use PNG or JPG');
    return null;
  }
  const ratio = dims.width / dims.height;
  if (Math.abs(ratio - SHARE_ASPECT) > SHARE_TOLERANCE) {
    pushIssue(issues, 'share-card', `dist/${card.rel}`, `share card aspect must be 5:4 within ±${SHARE_TOLERANCE} (got ${dims.width}x${dims.height}, ratio ${ratio.toFixed(4)})`);
  }
  return { path: card.rel, ...dims, ratio };
}

function validateHygiene(distDir, distFiles, issues) {
  for (const file of distFiles) {
    const rel = posixRelative(distDir, file);
    const lower = rel.toLowerCase();
    const parts = lower.split('/');
    if (lower.endsWith('.map')) pushIssue(issues, 'hygiene', `dist/${rel}`, 'source map must not ship in dist');
    if (parts.includes('test') || parts.includes('tests') || parts.includes('__tests__')) pushIssue(issues, 'hygiene', `dist/${rel}`, 'test files must not ship in dist');
    if (/^readme(\.|$)/i.test(basename(file))) pushIssue(issues, 'hygiene', `dist/${rel}`, 'README files must not ship in dist');
  }
}

function validateRuntimeSync(appRoot, issues) {
  const manifestPath = join(appRoot, 'wechat-kit', 'wechat-kit.manifest.json');
  if (!existsSync(manifestPath)) return null;
  try {
    const manifest = readJson(manifestPath, manifestPath);
    const files = manifest && manifest.files && typeof manifest.files === 'object' ? manifest.files : {};
    for (const [rel, expected] of Object.entries(files)) {
      const full = join(appRoot, 'wechat-kit', rel);
      if (!existsSync(full)) pushIssue(issues, 'runtime-sync', `wechat-kit/${rel}`, 'vendored runtime file missing');
      else if (sha256File(full) !== expected) pushIssue(issues, 'runtime-sync', `wechat-kit/${rel}`, 'vendored runtime hash drift; run sync-runtime.mjs');
    }
    return { checked: Object.keys(files).length };
  } catch (err) {
    pushIssue(issues, 'runtime-sync', 'wechat-kit/wechat-kit.manifest.json', err instanceof Error ? err.message : String(err));
    return null;
  }
}

export function verifyProject(options = {}) {
  const layout = findProjectLayout(options.project || process.cwd());
  const issues = [];
  const warnings = [];
  let config = {};
  let configFile = null;
  try {
    const loaded = loadGameConfig(layout.appRoot, options.configPath);
    config = loaded.config;
    configFile = loaded.file;
  } catch (err) {
    pushIssue(issues, 'config', 'wechat.config.json', err instanceof Error ? err.message : String(err));
  }
  const compileType = options.compileType || config.compileType || 'game';
  if (!['game', 'minigame'].includes(compileType)) pushIssue(issues, 'config', 'wechat.config.json', `--compile-type must be game or minigame (got ${compileType})`);
  const orientation = options.orientation || config.orientation || config.deviceOrientation || 'portrait';
  const configuredBudget = Number(options.studioBudgetKb || config.studioBudgetKb || 0) * 1024 || Number(config.studioBudgetBytes || 0) || DEFAULT_STUDIO_BUDGET_BYTES;
  const studioBudgetBytes = Math.min(configuredBudget, HARD_MAIN_BYTES);
  const cnRelease = Boolean(options.cnRelease || config.cnRelease || process.env.WX_RELEASE_CN === '1' || process.env.WX_RELEASE_CN === 'true');
  const forbiddenStrings = options.forbiddenStrings || config.cnForbiddenStrings || config.forbiddenStrings || [];
  const requiredTitle = options.requiredTitle || config.cnRequiredTitle || config.title || '';
  const shareCardConfigured = options.shareCard || config.shareCard || '';
  if (!existsSync(layout.distDir)) {
    pushIssue(issues, 'dist', posixRelative(layout.appRoot, layout.distDir) || 'dist', 'dist directory missing; run the game build first');
    return { ok: false, issues, warnings, appRoot: layout.appRoot, distDir: layout.distDir, configFile };
  }

  const distFiles = walkFiles(layout.distDir);
  const socialHits = [];
  for (const file of distFiles) {
    const rel = posixRelative(layout.distDir, file);
    const ext = extension(file);
    if (FORBIDDEN_ASSET_EXTENSIONS.has(ext)) pushIssue(issues, 'asset-format', `dist/${rel}`, `forbidden WeChat asset extension ${ext}`);
    if (ext === '.js') {
      const text = readFileSync(file, 'utf8');
      scanPurityFile(file, `dist/${rel}`, text, issues);
      if (/getFriendCloudStorage|getGroupCloudStorage|setUserCloudStorage/.test(text)) socialHits.push(`dist/${rel}`);
    }
  }
  for (const root of sourceRoots(layout.appRoot, options.srcDir)) scanSourceTree(root, layout.appRoot, issues, socialHits);

  const gameJson = parseGameJson(layout.distDir, issues);
  const projectConfig = parseProjectConfig(layout.distDir, issues);
  validateConfigs(gameJson, projectConfig, { orientation, compileType }, issues, layout.distDir);
  validateHygiene(layout.distDir, distFiles, issues);
  const share = validateShareCard(layout.distDir, distFiles, shareCardConfigured, issues);
  scanCnStrings(layout.distDir, distFiles, forbiddenStrings, requiredTitle, cnRelease, issues);

  if (config.offlineOnly === true && socialHits.length > 0) pushIssue(issues, 'privacy', socialHits[0], 'offlineOnly config conflicts with friend/cloud storage API usage');
  if (config.offlineOnly !== true && socialHits.length > 0 && config.usesFriendData !== true) pushIssue(issues, 'privacy', socialHits[0], 'friend/cloud APIs used but wechat.config.json does not declare usesFriendData=true');

  const totalBytes = distFiles.reduce((sum, file) => sum + statSync(file).size, 0);
  const roots = subpackageRoots(gameJson);
  const mainBytes = roots.length === 0 ? totalBytes : distFiles.filter((file) => {
    const rel = posixRelative(layout.distDir, file);
    return !roots.some((root) => rel.startsWith(root));
  }).reduce((sum, file) => sum + statSync(file).size, 0);
  if (mainBytes >= HARD_MAIN_BYTES) pushIssue(issues, 'size', 'dist', `main package ${formatKiB(mainBytes)} meets/exceeds hard WeChat 4 MiB cap`);
  if (totalBytes >= HARD_TOTAL_BYTES) pushIssue(issues, 'size', 'dist', `total package ${formatKiB(totalBytes)} meets/exceeds hard WeChat 30 MiB cap`);
  if (mainBytes >= studioBudgetBytes) pushIssue(issues, 'size', 'dist', `main package ${formatKiB(mainBytes)} meets/exceeds studio budget ${formatKiB(studioBudgetBytes)}`);
  const runtimeSync = validateRuntimeSync(layout.appRoot, issues);

  return {
    ok: issues.length === 0,
    issues,
    warnings,
    appRoot: layout.appRoot,
    distDir: layout.distDir,
    configFile,
    stats: { mainBytes, totalBytes, studioBudgetBytes, compileType, orientation, cnRelease, share, runtimeSync },
  };
}

function printHuman(report) {
  if (report.ok) {
    const share = report.stats.share ? `; share=${report.stats.share.path} ${report.stats.share.width}x${report.stats.share.height}` : '';
    console.log(`wechat-studio verify ok: ${report.distDir}; main=${formatKiB(report.stats.mainBytes)}; total=${formatKiB(report.stats.totalBytes)}; compileType=${report.stats.compileType}${share}`);
    return;
  }
  console.error(`wechat-studio verify failed (${report.issues.length} issue(s)): ${report.distDir}`);
  for (const issue of report.issues) {
    const where = `${issue.file || 'dist'}${issue.line ? `:${issue.line}:${issue.column}` : ''}`;
    console.error(`- [${issue.code}] ${where} ${issue.message}`);
  }
}

const HELP = `Usage: node verify-wechat-studio.mjs [game-dir|dist-dir] [options]\n\nOptions:\n  --project <path>             Game app root or dist directory\n  --src <path>                 Override source directory scan root\n  --compile-type game|minigame Expected project.config compileType (default: game)\n  --studio-budget-kb <n>       Studio main-package budget in KiB (default: 3584, clamped to 4096)\n  --orientation <value>        Expected deviceOrientation (default: portrait)\n  --share-card <dist-relative> Share card path override\n  --cn-release                 Enforce CN title presence\n  --forbid <a,b>               Extra comma-separated CN forbidden strings\n  --config <path>              Explicit wechat.config.json\n  --json                       Machine-readable report\n`;

export function main(argv = process.argv.slice(2)) {
  const { flags, positional } = parseArgs(argv);
  if (flags.help || positional[0] === 'help') { console.log(HELP); return 0; }
  const extraForbidden = typeof flags.forbid === 'string' ? flags.forbid.split(',').map((s) => s.trim()).filter(Boolean) : [];
  const report = verifyProject({
    project: flags.project || positional[0] || process.cwd(),
    srcDir: flags.src ? String(flags.src) : undefined,
    configPath: flags.config ? String(flags.config) : undefined,
    compileType: flags['compile-type'] ? String(flags['compile-type']) : undefined,
    studioBudgetKb: flags['studio-budget-kb'] ? Number(flags['studio-budget-kb']) : undefined,
    orientation: flags.orientation ? String(flags.orientation) : undefined,
    shareCard: flags['share-card'] ? String(flags['share-card']) : undefined,
    cnRelease: Boolean(flags['cn-release']),
    forbiddenStrings: extraForbidden.length ? extraForbidden : undefined,
  });
  if (flags.json) console.log(JSON.stringify(report, null, 2));
  else printHuman(report);
  return report.ok ? 0 : 1;
}

if (process.argv[1] && realpathSync(fileURLToPath(import.meta.url)) === realpathSync(resolve(process.argv[1]))) {
  process.exitCode = main();
}
