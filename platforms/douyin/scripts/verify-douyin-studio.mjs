import { existsSync, readFileSync, statSync , realpathSync} from 'node:fs';
import { extname, join , resolve} from 'node:path';
import { fileURLToPath } from 'node:url';
import { formatKiB, parseArgs, posixRelative, readJson, resolveAppAndDist, walkFiles } from './kit-utils.mjs';
import { syncRuntime } from './sync-runtime.mjs';

const MAX_TOTAL_BYTES = 50 * 1024 * 1024;
const FORBIDDEN_EXTS = new Set(['.map', '.php', '.sh', '.exe']);
const FREE_TEXT_INPUT_RE = /<(?:input|textarea)\b/i;
const ANALYTICS_RE = /(?:googletagmanager\.com|google-analytics\.com|gtag\s*\(|doubleclick\.net|clarity\.ms)/i;

function pushIssue(issues, severity, rule, file, message) {
  issues.push({ severity, rule, file, message });
}

export function verifyProject(target, { skipRuntimeSync = false } = {}) {
  const { appRoot } = resolveAppAndDist(target);
  const issues = [];

  if (!existsSync(appRoot)) {
    pushIssue(issues, 'error', 'dir-missing', appRoot, 'Douyin Xiaozhan project directory does not exist');
    return { ok: false, appRoot, fileCount: 0, totalBytes: 0, openplay: null, issues };
  }

  if (!skipRuntimeSync && existsSync(join(appRoot, 'douyin-kit', 'douyin-kit.manifest.json'))) {
    const sync = syncRuntime(appRoot, { check: true });
    if (!sync.ok) {
      for (const p of sync.problems) pushIssue(issues, 'error', 'runtime-sync', 'douyin-kit', p);
    }
  }

  const indexPath = join(appRoot, 'index.html');
  if (!existsSync(indexPath)) {
    pushIssue(issues, 'error', 'missing-entry', 'index.html', 'index.html missing at project root');
  }

  const openplayPath = join(appRoot, 'openplay.json');
  let openplay = null;
  if (!existsSync(openplayPath)) {
    pushIssue(issues, 'error', 'missing-openplay', 'openplay.json', 'openplay.json is required for Douyin Xiaozhan');
  } else {
    try {
      openplay = readJson(openplayPath, 'openplay.json');
      const detailEntry = openplay.detailEntry || 'scenes/detail.js';
      if (!existsSync(join(appRoot, detailEntry))) {
        pushIssue(issues, 'error', 'missing-detail-scene', detailEntry, `detailEntry "${detailEntry}" does not exist`);
      }
      const detailOrientation = openplay.deviceOrientation || 'portrait';
      const feedOrientation = openplay.feedOrientation || detailOrientation;
      if (feedOrientation === 'landscape' && openplay.customDetailEntryButton === true) {
        pushIssue(
          issues,
          'error',
          'landscape-feed-custom-btn',
          'openplay.json',
          'landscape Feed requires platform main button (customDetailEntryButton must be false)',
        );
      }
    } catch (err) {
      pushIssue(issues, 'error', 'invalid-openplay', 'openplay.json', err instanceof Error ? err.message : String(err));
    }
  }

  if (!existsSync(join(appRoot, 'scenes', 'feed.js')) && !existsSync(join(appRoot, 'scenes', 'feed.ts'))) {
    pushIssue(issues, 'error', 'missing-feed-scene', 'scenes/feed.js', 'Feed scene must be split into scenes/feed.js');
  }

  const files = walkFiles(appRoot);
  const totalBytes = files.reduce((sum, f) => sum + statSync(f).size, 0);
  if (totalBytes > MAX_TOTAL_BYTES) {
    pushIssue(issues, 'error', 'package-size', '.', `${formatKiB(totalBytes)} exceeds 50 MiB Douyin Xiaozhan limit`);
  }

  const isLandscapeFeed = openplay && (openplay.feedOrientation || openplay.deviceOrientation || 'portrait') === 'landscape';
  let sawFeedReady = false;

  for (const file of files) {
    const rel = posixRelative(appRoot, file);
    if (rel.startsWith('vendor/') || rel.startsWith('douyin-kit/')) continue;
    const ext = extname(file).toLowerCase();

    if (FORBIDDEN_EXTS.has(ext)) {
      pushIssue(issues, 'error', 'forbidden-ext', rel, `disallowed extension in Douyin package: ${ext}`);
    }
    if (ext === '.webp') {
      pushIssue(issues, 'warn', 'webp-asset', rel, '.webp assets should be transcoded to .jpg/.png for Android WebView/GLB safety');
    }

    if (ext === '.html' || ext === '.js' || ext === '.mjs' || ext === '.ts') {
      const text = readFileSync(file, 'utf8');
      if (ANALYTICS_RE.test(text)) {
        pushIssue(issues, 'error', 'analytics-leak', rel, 'analytics/tracking snippet must be stripped for Douyin Xiaozhan');
      }
      if (FREE_TEXT_INPUT_RE.test(text) && ext === '.html') {
        pushIssue(issues, 'error', 'forbidden-free-text', rel, 'free-text <input>/<textarea> is prohibited in Douyin Xiaozhan');
      }
      if (/\bevent\.canvas[XY]\b/.test(text)) {
        pushIssue(issues, 'error', 'non-contract-pointer', rel, 'avoid non-contract event.canvasX/Y; use clientX/Y + getBoundingClientRect()');
      }
      if (/\bdeferFeedReady\b|\breportFirstSceneReady\b/.test(text)) {
        sawFeedReady = true;
      }
      if (isLandscapeFeed && /\bsetBtnVisibility\s*\(|\benterDetail\s*\(/.test(text)) {
        pushIssue(
          issues,
          'error',
          'landscape-feed-forbidden-api',
          rel,
          'landscape Feed must not call dy.setBtnVisibility() or dy.enterDetail()',
        );
      }
      if (/\bfetch\s*\(\s*['"]https?:\/\//.test(text)) {
        pushIssue(issues, 'warn', 'external-fetch', rel, 'external network fetch detected; Douyin packages should stay offline-first');
      }
    }
  }

  if (files.length > 0 && !sawFeedReady) {
    pushIssue(issues, 'warn', 'feed-ready-missing', '.', 'no call to dy.deferFeedReady() or dy.reportFirstSceneReady() detected');
  }

  const errors = issues.filter((i) => i.severity === 'error');
  return {
    ok: errors.length === 0,
    appRoot,
    fileCount: files.length,
    totalBytes,
    openplay,
    issues,
  };
}

if (process.argv[1] && realpathSync(fileURLToPath(import.meta.url)) === realpathSync(resolve(process.argv[1]))) {
  const { flags, positional } = parseArgs(process.argv.slice(2));
  if (flags.help || !positional[0]) {
    console.log('Usage: node verify-douyin-studio.mjs <game-dir|douyin-dir> [--json] [--skip-runtime-sync]');
    process.exit(flags.help ? 0 : 1);
  }
  const result = verifyProject(positional[0], { skipRuntimeSync: Boolean(flags['skip-runtime-sync']) });
  if (flags.json) {
    console.log(JSON.stringify(result, null, 2));
  } else if (result.ok) {
    const warns = result.issues.filter((i) => i.severity === 'warn');
    console.log(`douyin verify ok: ${result.appRoot} (${result.fileCount} files, ${formatKiB(result.totalBytes)}, ${warns.length} warn(s))`);
    for (const w of warns) console.log(`  WARN [${w.rule}] ${w.file}: ${w.message}`);
  } else {
    console.error(`douyin verify FAILED: ${result.appRoot}`);
    for (const issue of result.issues) {
      console.error(`  ${issue.severity.toUpperCase()} [${issue.rule}] ${issue.file}: ${issue.message}`);
    }
  }
  process.exit(result.ok ? 0 : 1);
}
