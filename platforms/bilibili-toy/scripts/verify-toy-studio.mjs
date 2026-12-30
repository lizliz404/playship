import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, statSync , realpathSync} from 'node:fs';
import { dirname, extname, join , resolve} from 'node:path';
import { fileURLToPath } from 'node:url';
import { formatKiB, parseArgs, posixRelative, readJson, resolveAppAndDist, sha256File, walkFiles } from './kit-utils.mjs';
import { syncRuntime } from './sync-runtime.mjs';

const kitDir = dirname(dirname(fileURLToPath(import.meta.url)));
const DOCTOR_PY = join(kitDir, 'vendor', 'toy_doctor.py');
const DOCTOR_SHA = join(kitDir, 'vendor', 'toy_doctor.sha256');
const MAX_INDEX_BYTES = 1024 * 1024;
const MAX_TOTAL_BYTES = 50 * 1024 * 1024;
const SLUG_RE = /^[A-Za-z0-9_-]{1,64}$/;
const ALLOWED_IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg']);
const FORBIDDEN_FILES = new Set(['toy.yaml', 'wechat-qr.png', '.DS_Store']);
const FORBIDDEN_EXTS = new Set(['.map', '.php', '.sh', '.exe', '.py']);
const ANALYTICS_RE = /(?:googletagmanager\.com|google-analytics\.com|gtag\s*\(|doubleclick\.net|clarity\.ms)/i;
const FORBIDDEN_COMPLIANCE_RE = /(?:afdian\.net|爱发电|wx\.tenpay|alipay\.com\/qr|x\.com\/intent\/post|看视频.*(?:复活|加时|领奖|继续)|Watch Ad\s*·)/i;

function pushIssue(issues, severity, rule, file, message) {
  issues.push({ severity, rule, file, message });
}

export function verifyDoctorIntegrity() {
  if (!existsSync(DOCTOR_PY) || !existsSync(DOCTOR_SHA)) {
    return { ok: false, message: 'missing pinned vendor/toy_doctor.py or .sha256' };
  }
  const expected = readFileSync(DOCTOR_SHA, 'utf8').trim().split(/\s+/)[0];
  const actual = sha256File(DOCTOR_PY);
  return { ok: actual === expected, message: actual === expected ? 'ok' : `sha256 mismatch: expected ${expected}, got ${actual}` };
}

export function verifyProject(target, { skipDoctor = false, skipRuntimeSync = false } = {}) {
  const { appRoot, distDir } = resolveAppAndDist(target);
  const issues = [];

  const doctorCheck = verifyDoctorIntegrity();
  if (!doctorCheck.ok) {
    pushIssue(issues, 'error', 'vendor-integrity', 'vendor/toy_doctor.py', doctorCheck.message);
  }

  let config = null;
  const configPath = join(appRoot, 'toy.config.json');
  if (existsSync(configPath)) {
    try {
      config = readJson(configPath, 'toy.config.json');
      if (config.slug && !SLUG_RE.test(config.slug)) {
        pushIssue(issues, 'error', 'invalid-slug', 'toy.config.json', `slug "${config.slug}" must match ${SLUG_RE}`);
      }
      const VALID_CATS = new Set(['GAME', 'INTERACTIVE_PLAY', 'TOOL', 'TEST', 'GUIDE', 'COLLECTION', 'OTHER']);
      if (config.category && !VALID_CATS.has(config.category)) {
        pushIssue(issues, 'error', 'invalid-category', 'toy.config.json', `category "${config.category}" must be one of ${[...VALID_CATS].join('|')}`);
      }
      const VALID_VIS = new Set(['link-only', 'password', 'public']);
      if (config.visibility && !VALID_VIS.has(config.visibility)) {
        pushIssue(issues, 'error', 'invalid-visibility', 'toy.config.json', `visibility "${config.visibility}" must be one of ${[...VALID_VIS].join('|')}`);
      }
      for (const field of ['poster', 'icon']) {
        const rel = config[field];
        if (!rel) continue;
        const full = join(appRoot, rel);
        if (!existsSync(full)) {
          pushIssue(issues, 'error', `${field}-missing`, rel, `${field} image missing`);
        } else if (!ALLOWED_IMAGE_EXTS.has(extname(full).toLowerCase())) {
          pushIssue(issues, 'error', `${field}-format`, rel, `${field} must be .png, .jpg, or .jpeg`);
        }
      }
      if (config.poster && config.icon && config.poster === config.icon) {
        pushIssue(issues, 'error', 'poster-icon-same', config.poster, 'poster (4:3) and icon (square) must be distinct assets');
      }
    } catch (err) {
      pushIssue(issues, 'error', 'invalid-config', 'toy.config.json', err instanceof Error ? err.message : String(err));
    }
  }

  if (!existsSync(distDir)) {
    pushIssue(issues, 'error', 'dist-missing', distDir, 'built dist directory does not exist; run build first');
    return { ok: false, appRoot, distDir, fileCount: 0, totalBytes: 0, config, issues };
  }

  if (!skipRuntimeSync && existsSync(join(appRoot, 'toy-kit', 'toy-kit.manifest.json'))) {
    const sync = syncRuntime(appRoot, { check: true });
    if (!sync.ok) {
      for (const p of sync.problems) pushIssue(issues, 'error', 'runtime-sync', 'toy-kit', p);
    }
  }

  const indexPath = join(distDir, 'index.html');
  if (!existsSync(indexPath)) {
    pushIssue(issues, 'error', 'missing-entry', 'index.html', 'index.html missing at dist root');
  } else {
    const indexSize = statSync(indexPath).size;
    if (indexSize > MAX_INDEX_BYTES) {
      pushIssue(issues, 'error', 'index-size', 'index.html', `${formatKiB(indexSize)} exceeds 1 MiB Toy entry limit (error 307000)`);
    }
  }

  const files = walkFiles(distDir);
  const totalBytes = files.reduce((sum, f) => sum + statSync(f).size, 0);
  if (totalBytes > MAX_TOTAL_BYTES) {
    pushIssue(issues, 'error', 'package-size', '.', `${formatKiB(totalBytes)} exceeds 50 MiB Toy package limit`);
  }

  for (const file of files) {
    const rel = posixRelative(distDir, file);
    const base = rel.split('/').pop() || rel;
    const ext = extname(file).toLowerCase();
    if (FORBIDDEN_FILES.has(base)) pushIssue(issues, 'error', 'forbidden-file', rel, `disallowed file in Toy package: ${base}`);
    if (FORBIDDEN_EXTS.has(ext)) pushIssue(issues, 'error', 'forbidden-ext', rel, `disallowed extension in Toy package: ${ext}`);

    if (ext === '.html') {
      const html = readFileSync(file, 'utf8');
      if (/<iframe\b/i.test(html)) pushIssue(issues, 'error', 'forbidden-iframe', rel, 'iframes are prohibited in Bilibili Toy');
      if (ANALYTICS_RE.test(html)) pushIssue(issues, 'error', 'analytics-leak', rel, 'analytics/tracking snippet must be stripped for Toy');
    }

    if (ext === '.html' || ext === '.js' || ext === '.mjs') {
      const text = readFileSync(file, 'utf8');
      if (ANALYTICS_RE.test(text)) pushIssue(issues, 'error', 'analytics-leak', rel, 'analytics/tracking reference found in bundle');
      if (FORBIDDEN_COMPLIANCE_RE.test(text)) pushIssue(issues, 'error', 'compliance-leak', rel, 'forbidden external payment/share URL found');
      if (/taptap\.com|qq\.com\/oauth|weixin\.qq\.com\/connect/i.test(text)) {
        pushIssue(issues, 'error', 'third-party-login', rel, 'third-party platform login/link forbidden in Bilibili Toy');
      }
      if (process.env.PLAYSHIP_BLOCKED_DOMAINS) {
        const blocked = process.env.PLAYSHIP_BLOCKED_DOMAINS.split(',').map((d) => d.trim()).filter(Boolean);
        if (blocked.some((domain) => text.includes(domain))) {
          pushIssue(issues, 'warn', 'external-url', rel, 'blocked external domain string present; confirm no outbound navigation or fetch');
        }
      }
    }
  }

  let doctorResult = null;
  if (!skipDoctor && doctorCheck.ok && existsSync(indexPath)) {
    const args = [DOCTOR_PY, distDir, '--json'];
    if (config?.poster && existsSync(join(appRoot, config.poster))) {
      args.push('--poster', join(appRoot, config.poster));
    }
    if (config?.slug) args.push('--slug', config.slug);
    const res = spawnSync('python3', args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
    const raw = (res.stdout || '').trim();
    try {
      doctorResult = JSON.parse(raw);
    } catch {
      pushIssue(issues, 'error', 'doctor-parse', '.', `toy_doctor.py failed to parse JSON (exit ${res.status}): ${raw || res.stderr}`);
    }
    if (doctorResult?.findings) {
      for (const f of doctorResult.findings) {
        const sev = f.severity === 'ERROR' ? 'error' : 'warn';
        pushIssue(issues, sev, 'toy-doctor', f.file || '.', f.message);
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
    config,
    doctorOk: doctorResult ? Boolean(doctorResult.ok) : null,
    issues,
  };
}

if (process.argv[1] && realpathSync(fileURLToPath(import.meta.url)) === realpathSync(resolve(process.argv[1]))) {
  const { flags, positional } = parseArgs(process.argv.slice(2));
  if (flags.help || !positional[0]) {
    console.log('Usage: node verify-toy-studio.mjs <game-dir|dist-dir> [--json] [--skip-doctor] [--skip-runtime-sync]');
    process.exit(flags.help ? 0 : 1);
  }
  const result = verifyProject(positional[0], {
    skipDoctor: Boolean(flags['skip-doctor']),
    skipRuntimeSync: Boolean(flags['skip-runtime-sync']),
  });
  if (flags.json) {
    console.log(JSON.stringify(result, null, 2));
  } else if (result.ok) {
    const warns = result.issues.filter((i) => i.severity === 'warn');
    console.log(`bilibili-toy verify ok: ${result.distDir} (${result.fileCount} files, ${formatKiB(result.totalBytes)}, ${warns.length} warn(s))`);
    for (const w of warns) console.log(`  WARN [${w.rule}] ${w.file}: ${w.message}`);
  } else {
    console.error(`bilibili-toy verify FAILED: ${result.distDir}`);
    for (const issue of result.issues) {
      console.error(`  ${issue.severity.toUpperCase()} [${issue.rule}] ${issue.file}: ${issue.message}`);
    }
  }
  process.exit(result.ok ? 0 : 1);
}
