import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const testDir = dirname(fileURLToPath(import.meta.url));
const kitTestDir = join(testDir, '..');
const runtimeDir = join(kitTestDir, '..', 'runtime');
const tmpDir = join(kitTestDir, '.tmp-runtime');

export async function loadRuntime() {
  rmSync(tmpDir, { recursive: true, force: true });
  mkdirSync(tmpDir, { recursive: true });
  for (const name of readdirSync(runtimeDir).filter((entry) => entry.endsWith('.ts'))) {
    const source = readFileSync(join(runtimeDir, name), 'utf8');
    const rewritten = source.replace(/(from\s+['"]\.\/[^'"]+)\.js(['"])/g, '$1.ts$2');
    writeFileSync(join(tmpDir, name), rewritten);
  }
  const mod = await import(pathToFileURL(join(tmpDir, 'index.ts')).href);
  process.once('exit', () => {
    if (existsSync(tmpDir)) rmSync(tmpDir, { recursive: true, force: true });
  });
  return mod;
}
