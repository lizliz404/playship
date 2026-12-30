import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const kitDir = dirname(dirname(fileURLToPath(import.meta.url)));
export const VENDOR_CLI = join(kitDir, 'vendor', 'taptap-play.mjs');
export const LOCAL_PLAYWRIGHT = join(kitDir, 'node_modules', 'playwright-core');

const DEFAULT_BROWSERS = ['/usr/bin/chromium', '/usr/bin/google-chrome', '/usr/bin/microsoft-edge'];

export function buildTapTapEnv(extra = {}) {
  const env = { ...process.env, ...extra };
  if (!env.XD_QUALITY_PLAYWRIGHT && existsSync(LOCAL_PLAYWRIGHT)) {
    env.XD_QUALITY_PLAYWRIGHT = LOCAL_PLAYWRIGHT;
  }
  if (!env.XD_QUALITY_BROWSER) {
    const found = DEFAULT_BROWSERS.find((p) => existsSync(p));
    if (found) env.XD_QUALITY_BROWSER = found;
  }
  return env;
}

export function runVendorCli(args, { capture = false, env } = {}) {
  const finalEnv = buildTapTapEnv(env);
  if (capture) {
    return spawnSync(process.execPath, [VENDOR_CLI, ...args], {
      encoding: 'utf8',
      env: finalEnv,
      maxBuffer: 16 * 1024 * 1024,
    });
  }
  return spawnSync(process.execPath, [VENDOR_CLI, ...args], {
    stdio: 'inherit',
    env: finalEnv,
  });
}
