import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, relative, resolve, sep } from 'node:path';

export function parseArgs(argv) {
  const flags = {};
  const positional = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith('--')) {
      positional.push(arg);
      continue;
    }
    const eq = arg.indexOf('=');
    if (eq > 2) {
      flags[arg.slice(2, eq)] = arg.slice(eq + 1);
      continue;
    }
    const key = arg.slice(2);
    if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) {
      flags[key] = argv[i + 1];
      i += 1;
    } else {
      flags[key] = true;
    }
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
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch (err) {
    throw new Error(`invalid JSON in ${label || file}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

export function sha256File(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}

export function fingerprintTree(dir, extraFiles = []) {
  const hash = createHash('sha256');
  for (const file of walkFiles(dir)) {
    hash.update(posixRelative(dir, file));
    hash.update('\0');
    hash.update(sha256File(file));
    hash.update('\n');
  }
  for (const extra of extraFiles) {
    if (extra && existsSync(extra)) {
      hash.update(`EXTRA:${extra}\0${sha256File(extra)}\n`);
    }
  }
  return hash.digest('hex');
}

export function formatKiB(bytes) {
  return `${(bytes / 1024).toFixed(1)} KiB`;
}

export function resolveAppAndDist(targetPath) {
  const abs = resolvePath(targetPath);
  if (existsSync(join(abs, 'index.html')) && !existsSync(join(abs, 'toy.config.json'))) {
    return { appRoot: abs, distDir: abs };
  }
  if (existsSync(join(abs, 'toy.config.json'))) {
    return { appRoot: abs, distDir: join(abs, 'dist') };
  }
  const nested = join(abs, 'bilibili-toy');
  if (existsSync(nested)) {
    return { appRoot: nested, distDir: join(nested, 'dist') };
  }
  return { appRoot: abs, distDir: join(abs, 'dist') };
}
