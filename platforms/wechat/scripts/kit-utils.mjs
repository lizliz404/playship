import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path';

export function parseArgs(argv) {
  const flags = {};
  const positional = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith('--')) { positional.push(arg); continue; }
    const eq = arg.indexOf('=');
    if (eq > 2) { flags[arg.slice(2, eq)] = arg.slice(eq + 1); continue; }
    const key = arg.slice(2);
    if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) { flags[key] = argv[i + 1]; i += 1; }
    else flags[key] = true;
  }
  return { flags, positional };
}

export function expandHome(value) {
  if (!value) return value;
  if (value === '~') return homedir();
  return value.startsWith('~/') ? join(homedir(), value.slice(2)) : value;
}

export function resolvePath(value, base = process.cwd()) {
  return resolve(base, expandHome(String(value || '')));
}

export function walkFiles(dir) {
  const out = [];
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) out.push(...walkFiles(full));
    else if (stat.isFile()) out.push(full);
  }
  return out.sort();
}

export function folderBytes(dir) {
  return walkFiles(dir).reduce((sum, file) => sum + statSync(file).size, 0);
}

export function posixRelative(from, to) {
  return relative(from, to).split(sep).join('/');
}

export function readJson(file, label) {
  try { return JSON.parse(readFileSync(file, 'utf8')); }
  catch (err) { throw new Error(`invalid JSON in ${label || file}: ${err instanceof Error ? err.message : String(err)}`); }
}

export function sha256File(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}

export function formatKiB(bytes) {
  return `${(bytes / 1024).toFixed(1)} KiB`;
}

export function lineCol(text, index) {
  const before = text.slice(0, index);
  const line = before.split('\n').length;
  const last = before.lastIndexOf('\n');
  return { line, column: index - last };
}

export function stripComments(source) {
  const out = source.split('');
  let state = 'code';
  let quote = '';
  let escaped = false;
  let braceDepth = 0;
  let inRegexClass = false;
  let canRegex = true;
  let ident = '';
  const regexKeywords = new Set(['return', 'throw', 'case', 'in', 'of', 'delete', 'void', 'typeof', 'instanceof', 'else', 'new', 'await', 'yield', 'do']);
  const templateExprDepths = [];
  const blank = (i) => { if (out[i] !== '\n' && out[i] !== '\r') out[i] = ' '; };
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    const next = source[i + 1];
    if (state === 'lineComment') {
      blank(i);
      if (ch === '\n') state = 'code';
      continue;
    }
    if (state === 'blockComment') {
      blank(i);
      if (ch === '*' && next === '/') { blank(i + 1); i += 1; state = 'code'; }
      continue;
    }
    if (state === 'string') {
      blank(i);
      if (escaped) { escaped = false; continue; }
      if (ch === '\\') { escaped = true; continue; }
      if (ch === quote) { state = 'code'; canRegex = false; }
      continue;
    }
    if (state === 'regex') {
      blank(i);
      if (ch === '\n' || ch === '\r') { state = 'code'; inRegexClass = false; canRegex = true; continue; }
      if (escaped) { escaped = false; continue; }
      if (ch === '\\') { escaped = true; continue; }
      if (ch === '[') { inRegexClass = true; continue; }
      if (ch === ']' && inRegexClass) { inRegexClass = false; continue; }
      if (ch === '/' && !inRegexClass) { state = 'code'; canRegex = false; }
      continue;
    }
    if (state === 'template') {
      if (escaped) { blank(i); escaped = false; continue; }
      if (ch === '\\') { blank(i); escaped = true; continue; }
      if (ch === '`') { blank(i); state = 'code'; canRegex = false; continue; }
      if (ch === '$' && next === '{') {
        blank(i); blank(i + 1); i += 1;
        templateExprDepths.push(braceDepth + 1);
        braceDepth += 1;
        state = 'code';
        canRegex = true;
        ident = '';
        continue;
      }
      blank(i);
      continue;
    }
    if (/[A-Za-z0-9_$]/.test(ch)) {
      ident += ch;
      canRegex = false;
      continue;
    }
    if (ident) {
      if (regexKeywords.has(ident)) canRegex = true;
      ident = '';
    }
    if (ch === '/' && next === '/') { blank(i); blank(i + 1); i += 1; state = 'lineComment'; continue; }
    if (ch === '/' && next === '*') { blank(i); blank(i + 1); i += 1; state = 'blockComment'; continue; }
    if (ch === '/' && canRegex) { blank(i); state = 'regex'; inRegexClass = false; continue; }
    if (ch === "'" || ch === '"') { blank(i); quote = ch; state = 'string'; continue; }
    if (ch === '`') { blank(i); state = 'template'; continue; }
    if (ch === '{') { braceDepth += 1; canRegex = true; continue; }
    if (ch === '}') {
      if (templateExprDepths.length > 0 && braceDepth === templateExprDepths[templateExprDepths.length - 1]) {
        templateExprDepths.pop();
        braceDepth -= 1;
        blank(i);
        state = 'template';
        continue;
      }
      braceDepth = Math.max(0, braceDepth - 1);
      canRegex = true;
      continue;
    }
    if (ch === ')' || ch === ']') { canRegex = false; continue; }
    if (!/\s/.test(ch)) canRegex = true;
  }
  return out.join('');
}

export function findProjectLayout(input) {
  const given = resolvePath(input || process.cwd());
  if (basename(given) === 'dist') return { appRoot: resolve(given, '..'), distDir: given };
  if (existsSync(join(given, 'dist'))) return { appRoot: given, distDir: join(given, 'dist') };
  return { appRoot: given, distDir: join(given, 'dist') };
}

export function loadGameConfig(appRoot, explicitPath) {
  const candidates = explicitPath ? [resolvePath(explicitPath)] : [join(appRoot, 'wechat.config.json'), join(appRoot, '..', 'wechat.config.json')];
  const file = candidates.find((candidate) => existsSync(candidate));
  if (!file) return { file: null, config: {} };
  const config = readJson(file, file);
  if (!config || typeof config !== 'object' || Array.isArray(config)) throw new Error(`wechat config must be a JSON object: ${file}`);
  return { file, config };
}

export function pngDimensions(file) {
  const buf = readFileSync(file);
  if (buf.length < 24) return null;
  const sig = '89504e470d0a1a0a';
  if (buf.subarray(0, 8).toString('hex') !== sig || buf.toString('ascii', 12, 16) !== 'IHDR') return null;
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), format: 'png' };
}

export function jpegDimensions(file) {
  const buf = readFileSync(file);
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 9 < buf.length) {
    while (offset < buf.length && buf[offset] === 0xff) offset += 1;
    const marker = buf[offset];
    offset += 1;
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (offset + 2 > buf.length) return null;
    const len = buf.readUInt16BE(offset);
    if (len < 2 || offset + len > buf.length) return null;
    const sof = [0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker);
    if (sof) return { height: buf.readUInt16BE(offset + 3), width: buf.readUInt16BE(offset + 5), format: 'jpeg' };
    offset += len;
  }
  return null;
}

export function imageDimensions(file) {
  const lower = file.toLowerCase();
  if (lower.endsWith('.png')) return pngDimensions(file);
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return jpegDimensions(file);
  return null;
}
