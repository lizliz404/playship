#!/usr/bin/env node
/**
 * Zero-leak hygiene gate for playship.
 * Ensures no personal machine paths, private studio domains, secrets, or stray artifacts exist.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(import.meta.url), '..', '..');
const SKIP_DIRS = new Set(['.git', 'node_modules']);
const TEXT_EXTS = new Set(['.md', '.mjs', '.js', '.ts', '.tsx', '.json', '.css', '.html', '.py', '.txt', '.yml', '.yaml', '']);
const FORBIDDEN_PATHS = [
  /\/home\/liz\b/i,
  /\/Users\/[A-Za-z0-9._-]+\//,
  /\/workspace\//,
  /\b_system\//,
];
const FORBIDDEN_DOMAINS = [
  /\blizliz\.xyz\b/i,
  /\bbrainrush\.run\b/i,
  /\bpep-words\.lizliz\.xyz\b/i,
];
const FORBIDDEN_SECRETS = [
  /\bghp_[A-Za-z0-9]{20,}\b/,
  /\bgithub_pat_[A-Za-z0-9_]{20,}\b/,
  /\bsk-[A-Za-z0-9]{20,}\b/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\bwx[0-9a-f]{16}\b/,
  /\btt[0-9a-f]{16}\b/,
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
];
const FORBIDDEN_FILES = [
  /^HANDOFF-.*\.md$/i,
  /^PROMO-.*\.md$/i,
  /^TODO\.md$/i,
  /^QUEUE\.md$/i,
  /^reincarnation-/i,
];

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    if (SKIP_DIRS.has(entry)) continue;
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) out.push(...walk(full));
    else if (st.isFile()) out.push(full);
  }
  return out.sort();
}

const violations = [];
const files = walk(ROOT);
const selfRel = 'scripts/verify-hygiene.mjs';

if (existsSync(join(ROOT, 'node_modules'))) {
  violations.push({ file: 'node_modules', rule: 'forbidden-dir', detail: 'node_modules must not be present' });
}

for (const file of files) {
  const rel = relative(ROOT, file).split(sep).join('/');
  const base = rel.split('/').pop() || rel;
  if (rel === selfRel) continue;

  for (const re of FORBIDDEN_FILES) {
    if (re.test(base)) {
      violations.push({ file: rel, rule: 'forbidden-file', detail: `matches ${re}` });
    }
  }

  // Skip vendor blobs for generic text heuristics except path/secret checks
  const isVendor = rel.includes('/vendor/');
  const ext = extname(file).toLowerCase();
  if (!TEXT_EXTS.has(ext) && !base.startsWith('.')) continue;

  const text = readFileSync(file, 'utf8');
  const lines = text.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    for (const re of FORBIDDEN_PATHS) {
      if (re.test(line)) {
        violations.push({ file: `${rel}:${i + 1}`, rule: 'personal-path', detail: line.trim().slice(0, 120) });
      }
    }
    for (const re of FORBIDDEN_SECRETS) {
      if (re.test(line)) {
        violations.push({ file: `${rel}:${i + 1}`, rule: 'secret-leak', detail: '[redacted match]' });
      }
    }
    if (!isVendor) {
      for (const re of FORBIDDEN_DOMAINS) {
        if (re.test(line)) {
          violations.push({ file: `${rel}:${i + 1}`, rule: 'private-domain', detail: line.trim().slice(0, 120) });
        }
      }
    }
  }
}

if (violations.length > 0) {
  console.error(`verify:hygiene FAILED (${violations.length} violation(s)):`);
  for (const v of violations) {
    console.error(`  [${v.rule}] ${v.file}: ${v.detail}`);
  }
  process.exit(1);
}

console.log(`verify:hygiene OK (${files.length} files scanned, 0 leaks)`);
