import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const INSTALL_COMMAND = 'curl -fsSL https://boss.hdslb.com/toy-cli/toy/install.sh | bash';
export const SKILL_INSTALL_COMMAND = 'npx skills add bilibili/toy -a codex -g';

export function resolveToyBinary() {
  const fromPath = spawnSync('which', ['toy'], { encoding: 'utf8' });
  if (fromPath.status === 0 && fromPath.stdout.trim()) return fromPath.stdout.trim();
  const localBin = join(homedir(), '.local', 'bin', 'toy');
  if (existsSync(localBin)) return localBin;
  return null;
}

export function runToyCli(args, { capture = false } = {}) {
  const bin = resolveToyBinary();
  if (!bin) {
    return {
      missing: true,
      status: 127,
      stdout: '',
      stderr: `toy CLI not installed. After creator consent, run:\n  ${INSTALL_COMMAND}\nThen authenticate with:\n  toy login\n`,
    };
  }
  if (capture) {
    const res = spawnSync(bin, args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
    return { missing: false, status: res.status ?? 1, stdout: res.stdout || '', stderr: res.stderr || '' };
  }
  const res = spawnSync(bin, args, { stdio: 'inherit' });
  return { missing: false, status: res.status ?? 1, stdout: '', stderr: '' };
}
