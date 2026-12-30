import { existsSync, readFileSync, statSync , realpathSync} from 'node:fs';
import { dirname, extname, join , resolve} from 'node:path';
import { fileURLToPath } from 'node:url';
import { formatKiB, parseArgs, posixRelative, readJson, resolveAppAndDist, sha256File, walkFiles } from './kit-utils.mjs';
import { syncRuntime } from './sync-runtime.mjs';
import { runVendorCli } from './taptap-cli.mjs';

const kitDir = dirname(dirname(fileURLToPath(import.meta.url)));
const FORBIDDEN_EXTS = new Set(['.webm', '.mp4', '.ktx2', '.basis', '.map']);
const FORBIDDEN_FILES = new Set(['wechat-qr.png', 'toy.yaml']);
const EXTERNAL_RESOURCE_RE = /(?:src|href)\s*=\s*["']https?:\/\/(?!play\.taptap\.com)/gi;
const ANALYTICS_RE = /(?:googletagmanager\.com|google-analytics\.com|gtag\s*\(|doubleclick\.net|clarity\.ms|mixpanel|amplitude)/i;
const AD_MONETIZATION_RE = /(?:看视频.*(?:复活|加时|领奖|继续)|Watch Ad\s*·|createRewardedVideoAd)/i;
const THIRD_PARTY_LINK_RE = /https?:\/\/(?:x\.com|twitter\.com)/i;
const UNSAFE_BROWSER_APIS = [
  ['document.cookie', /\bdocument\.cookie\b/],
  ['indexedDB', /\bindexedDB\b/],
  ['sessionStorage', /\bsessionStorage\b/],
];
const MAX_FILES = 500;
const MAX_FILE_BYTES = 8 * 1024 * 1024;
const MAX_TOTAL_BYTES = 32 * 1024 * 1024;
const MAX_COVER_BYTES = 300 * 1024;

function pushIssue(issues, severity, rule, file, message) {
  issues.push({ severity, rule, file, message });
}

export function verifyVendorIntegrity() {
  const shaFile = join(kitDir, 'vendor', 'taptap-play.sha256');
  const cliFile = join(kitDir, 'vendor', 'taptap-play.mjs');
  if (!existsSync(cliFile) || !existsSync(shaFile)) {
    return { ok: false, message: 'missing pinned vendor/taptap-play.mjs or .sha256' };
  }
  const expected = readFileSync(shaFile, 'utf8').trim().split(/\s+/)[0];
  const actual = sha256File(cliFile);
  return { ok: actual === expected, message: actual === expected ? 'ok' : `sha256 mismatch: expected ${expected}, got ${actual}` };
}

export function verifyProject(target, { skipVendorCheck = false, skipRuntimeSync = false } = {}) {
  const { appRoot, distDir } = resolveAppAndDist(target, 'taptap-play');
  const issues = [];

  const vendorCheck = verifyVendorIntegrity();
  if (!vendorCheck.ok) {
    pushIssue(issues, 'error', 'vendor-integrity', 'vendor/taptap-play.mjs', vendorCheck.message);
  }

  if (!existsSync(distDir)) {
    pushIssue(issues, 'error', 'dist-missing', distDir, 'built dist directory does not exist; run build first');
    return { ok: false, appRoot, distDir, fileCount: 0, totalBytes: 0, issues };
  }

  if (!skipRuntimeSync && existsSync(join(appRoot, 'taptap-kit', 'taptap-kit.manifest.json'))) {
    const sync = syncRuntime(appRoot, { check: true });
    if (!sync.ok) {
      for (const p of sync.problems) pushIssue(issues, 'error', 'runtime-sync', 'taptap-kit', p);
    }
  }

  const indexPath = join(distDir, 'index.html');
  const gameJsonPath = join(distDir, 'game.json');
  if (!existsSync(indexPath)) pushIssue(issues, 'error', 'missing-entry', 'index.html', 'index.html missing in dist root');
  if (!existsSync(gameJsonPath)) pushIssue(issues, 'error', 'missing-config', 'game.json', 'game.json missing in dist root');

  let gameJson = null;
  if (existsSync(gameJsonPath)) {
    try {
      gameJson = readJson(gameJsonPath, 'game.json');
      if (!gameJson.devModel || gameJson.devModel === 'undisclosed') {
        pushIssue(issues, 'error', 'dev-model', 'game.json', 'devModel must be set to actual lead AI model name or "human-only"');
      }
      const coverRel = gameJson.cover || 'cover.webp';
      const coverPath = join(distDir, coverRel);
      if (!existsSync(coverPath)) {
        pushIssue(issues, 'error', 'cover-missing', coverRel, 'cover image missing in dist');
      } else if (statSync(coverPath).size > MAX_COVER_BYTES) {
        pushIssue(issues, 'error', 'cover-size', coverRel, `cover exceeds 300 KiB (${formatKiB(statSync(coverPath).size)})`);
      }
    } catch (err) {
      pushIssue(issues, 'error', 'invalid-config', 'game.json', err instanceof Error ? err.message : String(err));
    }
  }

  for (const localeFile of ['locales/zh-CN.json', 'locales/en.json']) {
    const full = join(distDir, localeFile);
    if (!existsSync(full)) {
      pushIssue(issues, 'error', 'locale-missing', localeFile, 'both zh-CN.json and en.json are required for recommendation');
    } else {
      try {
        const parsed = readJson(full, localeFile);
        if (!parsed || typeof parsed !== 'object' || !parsed._meta?.title) {
          pushIssue(issues, 'error', 'locale-meta', localeFile, 'locale must be a non-empty object with _meta.title');
        }
      } catch (err) {
        pushIssue(issues, 'error', 'locale-invalid', localeFile, err instanceof Error ? err.message : String(err));
      }
    }
  }

  const files = walkFiles(distDir);
  const totalBytes = files.reduce((sum, f) => sum + statSync(f).size, 0);
  if (files.length > MAX_FILES) pushIssue(issues, 'error', 'file-count', '.', `${files.length} files exceeds ${MAX_FILES}`);
  if (totalBytes > MAX_TOTAL_BYTES) pushIssue(issues, 'error', 'package-size', '.', `${formatKiB(totalBytes)} exceeds 32 MiB standard limit`);

  for (const file of files) {
    const rel = posixRelative(distDir, file);
    const base = rel.split('/').pop() || rel;
    const ext = extname(file).toLowerCase();
    const size = statSync(file).size;
    if (size > MAX_FILE_BYTES) pushIssue(issues, 'error', 'file-size', rel, `${formatKiB(size)} exceeds 8 MiB per-file limit`);
    if (FORBIDDEN_EXTS.has(ext)) pushIssue(issues, 'error', 'forbidden-ext', rel, `excluded file type: ${ext}`);
    if (FORBIDDEN_FILES.has(base)) pushIssue(issues, 'error', 'forbidden-file', rel, `disallowed leftover file: ${base}`);

    if (ext === '.html') {
      const html = readFileSync(file, 'utf8');
      if (rel === 'index.html' && !/data-feed-anchor/.test(html)) {
        pushIssue(issues, 'error', 'feed-anchor', rel, 'index.html must include data-feed-anchor on the play-area container');
      }
      if (EXTERNAL_RESOURCE_RE.test(html)) {
        pushIssue(issues, 'error', 'external-resource', rel, 'index.html references external http(s) src/href (blocked by sandbox)');
      }
      EXTERNAL_RESOURCE_RE.lastIndex = 0;
      if (ANALYTICS_RE.test(html)) {
        pushIssue(issues, 'error', 'analytics-leak', rel, 'index.html contains analytics/tracking snippet');
      }
      if (/application\/ld\+json/i.test(html) || /googletagmanager/i.test(html)) {
        pushIssue(issues, 'warn', 'seo-leftover', rel, 'remove SEO JSON-LD/GA metadata from sandbox build');
      }
      if (/<iframe\b/i.test(html)) {
        pushIssue(issues, 'error', 'forbidden-iframe', rel, 'nested iframes are forbidden in TapTap Play');
      }
    }

    if (ext === '.js' || ext === '.mjs' || ext === '.html') {
      const text = readFileSync(file, 'utf8');
      if (ANALYTICS_RE.test(text)) {
        pushIssue(issues, 'error', 'analytics-leak', rel, 'analytics/tracking reference found in bundle');
      }
      if (AD_MONETIZATION_RE.test(text)) {
        pushIssue(issues, 'error', 'ad-monetization-leak', rel, 'rewarded-ad/monetization copy found; TapTap Play requires strictly free, ad-free builds');
      }
      if (THIRD_PARTY_LINK_RE.test(text)) {
        pushIssue(issues, 'warn', 'external-url', rel, 'external site URL reference found; verify no outbound navigation/requests occur');
      }
      for (const [label, re] of UNSAFE_BROWSER_APIS) {
        if (re.test(text)) {
          pushIssue(issues, 'warn', 'sandbox-api', rel, `uses ${label} (unavailable inside TapTap Play sandbox)`);
        }
      }
      if (ext !== '.html' && /\blocalStorage\b/.test(text) && !/feedStore/.test(text)) {
        pushIssue(issues, 'warn', 'local-storage', rel, 'raw localStorage reference found; ensure try/catch or route via feed.storage');
      }
    }
  }

  let vendorResult = null;
  if (!skipVendorCheck && vendorCheck.ok && existsSync(indexPath) && existsSync(gameJsonPath)) {
    const res = runVendorCli(['check', distDir, '--json'], { capture: true });
    const raw = (res.stdout || '').trim();
    try {
      vendorResult = JSON.parse(raw);
    } catch {
      pushIssue(issues, 'error', 'vendor-check-parse', '.', `taptap-play check did not return JSON (exit ${res.status}): ${raw || res.stderr}`);
    }
    if (vendorResult) {
      for (const item of vendorResult.issues || vendorResult.items || []) {
        const sev = item.level === 'block' || item.severity === 'error' ? 'error' : 'warn';
        pushIssue(issues, sev, item.id || 'taptap-check', item.path || item.file || '.', item.message || String(item));
      }
      if (res.status !== 0 && !issues.some((i) => i.severity === 'error')) {
        pushIssue(issues, 'error', 'taptap-check-failed', '.', vendorResult.message || `taptap-play check exited ${res.status}`);
      }
    }
  }

  const errors = issues.filter((i) => i.severity === 'error');
  return {
    ok: errors.length === 0,
    appRoot,
    distDir,
    fileCount: files.length,
    totalBytes,
    gameTitle: gameJson?.title || null,
    vendorOk: vendorResult ? Boolean(vendorResult.ok) : null,
    issues,
  };
}

const HELP = `Usage:\n  node verify-taptap-studio.mjs <game-dir|dist-dir> [--json] [--skip-vendor] [--skip-runtime-sync]\n`;

if (process.argv[1] && realpathSync(fileURLToPath(import.meta.url)) === realpathSync(resolve(process.argv[1]))) {
  const { flags, positional } = parseArgs(process.argv.slice(2));
  if (flags.help || !positional[0]) {
    console.log(HELP);
    process.exit(flags.help ? 0 : 1);
  }
  const result = verifyProject(positional[0], {
    skipVendorCheck: Boolean(flags['skip-vendor']),
    skipRuntimeSync: Boolean(flags['skip-runtime-sync']),
  });
  if (flags.json) {
    console.log(JSON.stringify(result, null, 2));
  } else if (result.ok) {
    const warns = result.issues.filter((i) => i.severity === 'warn');
    console.log(`taptap-play verify ok: ${result.distDir} (${result.fileCount} files, ${formatKiB(result.totalBytes)}, ${warns.length} warn(s))`);
    for (const w of warns) console.log(`  WARN [${w.rule}] ${w.file}: ${w.message}`);
  } else {
    console.error(`taptap-play verify FAILED: ${result.distDir}`);
    for (const issue of result.issues) {
      console.error(`  ${issue.severity.toUpperCase()} [${issue.rule}] ${issue.file}: ${issue.message}`);
    }
  }
  process.exit(result.ok ? 0 : 1);
}
