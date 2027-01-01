#!/usr/bin/env node
/**
 * CrazyGames HTML5 SDK v3 studio kit (symmetry with wechat/wx.mjs, douyin/dy.mjs, taptap/tap.mjs, bilibili-toy/toy-kit.mjs).
 *
 * Usage:
 *   node cg.mjs verify <game-dir|dist-dir> [--json]
 *   node cg.mjs pack <game-dir|dist-dir> --out-dir <dir> [--dry-run]
 *   node cg.mjs doctor
 */
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, realpathSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const KIT_DIR = dirname(fileURLToPath(import.meta.url));
export const CRAZYGAMES_SDK_URL = 'https://sdk.crazygames.com/crazygames-sdk-v3.js';
const VENDOR_DTS = join(KIT_DIR, 'vendor', 'crazygames-sdk-v3.d.ts');
const VENDOR_SHA = join(KIT_DIR, 'vendor', 'crazygames-sdk-v3.d.ts.sha256');
const MAX_TOTAL_BYTES = 250 * 1024 * 1024; // CrazyGames web bundle limit (250 MB)
const MAX_INITIAL_BYTES = 20 * 1024 * 1024; // Recommended initial load target (20 MB)

const COMPETING_PORTAL_PATTERNS = [
  /poki\.com/i,
  /gamepix\.com/i,
  /gamedistribution\.com/i,
  /gamemonetize\.com/i,
  /lagged\.com/i,
  /s1\.hdslb\.com\/bfs\/seed\/toy/i,
  /douyin-interact-bridge-sdk/i,
];

const EXTERNAL_AD_PATTERNS = [
  /googlesyndication\.com/i,
  /adsbygoogle/i,
  /doubleclick\.net/i,
];

const HELP = `CrazyGames HTML5 SDK v3 studio kit

Usage:
  node cg.mjs verify <game-dir|dist-dir> [--json]
  node cg.mjs pack <game-dir|dist-dir> --out-dir <dir> [--dry-run]
  node cg.mjs doctor
`;

function parseArgs(argv) {
  const flags = {};
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json' || a === '--dry-run') {
      flags[a.slice(2)] = true;
    } else if (a === '--out-dir' && argv[i + 1]) {
      flags['out-dir'] = argv[++i];
    } else if (!a.startsWith('-')) {
      positional.push(a);
    }
  }
  return { flags, positional };
}

function resolveDistDir(target) {
  const abs = resolve(target);
  if (existsSync(join(abs, 'crazygames', 'dist', 'index.html'))) return join(abs, 'crazygames', 'dist');
  if (existsSync(join(abs, 'dist', 'index.html'))) return join(abs, 'dist');
  if (existsSync(join(abs, 'index.html'))) return abs;
  return abs;
}

function walkFiles(dir) {
  const out = [];
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) out.push(...walkFiles(full));
    else if (st.isFile()) out.push({ path: full, size: st.size });
  }
  return out;
}

export function verifyVendorIntegrity() {
  if (!existsSync(VENDOR_DTS) || !existsSync(VENDOR_SHA)) {
    return { ok: false, reason: 'missing vendored crazygames-sdk-v3.d.ts or .sha256' };
  }
  const actual = createHash('sha256').update(readFileSync(VENDOR_DTS)).digest('hex');
  const expected = readFileSync(VENDOR_SHA, 'utf8').trim();
  return { ok: actual === expected, actual, expected };
}

export function verifyCrazyGamesDist(target) {
  const distDir = resolveDistDir(target);
  const errors = [];
  const warnings = [];
  const indexPath = join(distDir, 'index.html');

  if (!existsSync(indexPath)) {
    return {
      ok: false,
      distDir,
      errors: [`missing index.html at ${indexPath}`],
      warnings,
      stats: { fileCount: 0, totalBytes: 0 },
    };
  }

  const html = readFileSync(indexPath, 'utf8');
  if (!html.includes('crazygames-sdk-v3.js')) {
    errors.push(`index.html missing CrazyGames SDK v3 script (${CRAZYGAMES_SDK_URL})`);
  }

  const files = walkFiles(distDir);
  let totalBytes = 0;
  for (const f of files) {
    totalBytes += f.size;
    const rel = relative(distDir, f.path).split(sep).join('/');
    if (!/\.(html|js|mjs|css|json)$/i.test(rel)) continue;
    const text = readFileSync(f.path, 'utf8');
    for (const re of COMPETING_PORTAL_PATTERNS) {
      if (re.test(text)) {
        errors.push(`${rel} contains competing portal reference (${re})`);
      }
    }
    for (const re of EXTERNAL_AD_PATTERNS) {
      if (re.test(text)) {
        errors.push(`${rel} contains external ad reference (${re})`);
      }
    }
  }

  if (totalBytes > MAX_TOTAL_BYTES) {
    errors.push(`bundle exceeds 250 MB CrazyGames limit (${(totalBytes / 1024 / 1024).toFixed(1)} MB)`);
  } else if (totalBytes > MAX_INITIAL_BYTES) {
    warnings.push(`bundle is ${(totalBytes / 1024 / 1024).toFixed(1)} MB (keep initial download <= 20 MB for fast CrazyGames startup)`);
  }

  if (/(?:src|href)\s*=\s*["']\/(?!\/)/i.test(html)) {
    warnings.push('index.html has root-absolute asset paths; prefer relative "./" paths for portal hosting');
  }

  return {
    ok: errors.length === 0,
    distDir,
    errors,
    warnings,
    stats: { fileCount: files.length, totalBytes },
  };
}

export function main(argv = process.argv.slice(2)) {
  const [command, ...rest] = argv;
  if (!command || command === '--help' || command === 'help') {
    console.log(HELP);
    return command ? 0 : 1;
  }

  if (command === 'doctor') {
    const vendor = verifyVendorIntegrity();
    console.log(JSON.stringify({
      target: 'crazygames',
      sdkUrl: CRAZYGAMES_SDK_URL,
      vendorDts: VENDOR_DTS,
      vendorIntegrity: vendor,
      note: 'Portal submissions happen manually on developer.crazygames.com (no CLI upload API). Local testing requires localhost / 127.0.0.1 or ?useLocalSdk=true.',
    }, null, 2));
    return vendor.ok ? 0 : 1;
  }

  const { flags, positional } = parseArgs(rest);
  const target = positional[0];
  if (!target) {
    console.error(`Usage: node cg.mjs ${command} <game-dir|dist-dir>`);
    return 1;
  }

  if (command === 'verify') {
    const result = verifyCrazyGamesDist(target);
    if (flags.json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.log(result.ok ? `crazygames verify OK: ${result.distDir}` : `crazygames verify FAILED: ${result.distDir}`);
      for (const e of result.errors) console.error(`  [ERROR] ${e}`);
      for (const w of result.warnings) console.warn(`  [WARN]  ${w}`);
    }
    return result.ok ? 0 : 1;
  }

  if (command === 'pack') {
    const outDir = flags['out-dir'] ? resolve(flags['out-dir']) : null;
    if (!outDir) {
      console.error('Usage: node cg.mjs pack <game-dir|dist-dir> --out-dir <dir> [--dry-run]');
      return 1;
    }
    const result = verifyCrazyGamesDist(target);
    if (!result.ok) {
      console.error(`crazygames pack aborted: verify failed for ${result.distDir}`);
      for (const e of result.errors) console.error(`  [ERROR] ${e}`);
      return 1;
    }
    if (flags['dry-run']) {
      console.log(JSON.stringify({ ok: true, dryRun: true, src: result.distDir, outDir, stats: result.stats }, null, 2));
      return 0;
    }
    rmSync(outDir, { recursive: true, force: true });
    mkdirSync(outDir, { recursive: true });
    cpSync(result.distDir, outDir, { recursive: true });
    console.log(JSON.stringify({ ok: true, src: result.distDir, outDir, stats: result.stats }, null, 2));
    return 0;
  }

  console.error(`unknown command: ${command}`);
  console.log(HELP);
  return 1;
}

if (process.argv[1] && realpathSync(fileURLToPath(import.meta.url)) === realpathSync(resolve(process.argv[1]))) {
  process.exitCode = main();
}
