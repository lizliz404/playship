import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, statSync, writeFileSync , realpathSync} from 'node:fs';
import { join , resolve} from 'node:path';
import { fileURLToPath } from 'node:url';
import { fingerprintTree, formatKiB, parseArgs, resolvePath, sha256File } from './kit-utils.mjs';
import { INSTALL_COMMAND } from './toy-cli.mjs';
import { verifyProject } from './verify-toy-studio.mjs';

export function buildSubmissionPack(target, outDir) {
  const verify = verifyProject(target);
  const { appRoot, distDir, config } = verify;
  const slug = config?.slug || 'toy-game';
  mkdirSync(outDir, { recursive: true });
  const zipPath = join(outDir, `${slug}.zip`);
  rmSync(zipPath, { force: true });

  let zipBytes = 0;
  let zipSha = null;
  if (verify.ok) {
    const res = spawnSync('zip', ['-r', '-q', '-X', zipPath, '.'], { cwd: distDir, stdio: 'inherit' });
    if (res.status !== 0) throw new Error(`zip failed with status ${res.status}`);
    zipBytes = statSync(zipPath).size;
    zipSha = sha256File(zipPath);
  }

  const posterPath = config?.poster ? join(appRoot, config.poster) : null;
  const iconPath = config?.icon ? join(appRoot, config.icon) : null;
  const packageFingerprint = existsSync(distDir)
    ? fingerprintTree(distDir, [posterPath, iconPath].filter(Boolean))
    : null;

  const pack = {
    platform: 'bilibili-toy',
    status: verify.ok ? 'ok' : 'failed',
    generatedAt: new Date().toISOString(),
    slug,
    title: config?.title || slug,
    category: config?.category || 'game',
    visibility: config?.visibility || 'link',
    poster: config?.poster || null,
    icon: config?.icon || null,
    fileCount: verify.fileCount,
    totalBytes: verify.totalBytes,
    zipPath: verify.ok ? zipPath : null,
    zipBytes,
    zipSha256: zipSha,
    packageFingerprint,
    shareUrl: `https://www.bilibili.com/toy/${slug}/index.html`,
    verifyIssues: verify.issues,
  };

  writeFileSync(join(outDir, 'submission-pack.json'), `${JSON.stringify(pack, null, 2)}\n`);
  const md = [
    `# Bilibili Toy Submission Pack — ${pack.title}`,
    '',
    `- **Status**: \`${pack.status}\``,
    `- **Slug** (immutable after publish!): \`${pack.slug}\``,
    `- **Planned URL**: ${pack.shareUrl}`,
    `- **Visibility**: \`${pack.visibility}\` (start with \`link\` to test before switching to public)`,
    `- **Files**: ${pack.fileCount} (${formatKiB(pack.totalBytes)} unpacked / ${formatKiB(pack.zipBytes)} zip)`,
    `- **ZIP**: \`${pack.zipPath || 'N/A'}\``,
    `- **Fingerprint**: \`${pack.packageFingerprint || 'N/A'}\``,
    `- **Poster**: \`${pack.poster || 'MISSING'}\``,
    `- **Icon**: \`${pack.icon || 'MISSING'}\``,
    '',
    '## Next steps (creator consent & login required)',
    '',
    `1. Install official \`toy\` CLI (after your approval): \`${INSTALL_COMMAND}\``,
    '2. Log in via Bilibili OAuth: `toy login`',
    `3. Generate preview URL (does NOT submit): \`node platforms/bilibili-toy/toy-kit.mjs preview ${appRoot}\``,
    `4. Open preview URL and confirm, then submit: \`node platforms/bilibili-toy/toy-kit.mjs submit ${appRoot} --confirm-preview\``,
    '',
  ].join('\n');
  writeFileSync(join(outDir, 'submission-pack.md'), md);
  return pack;
}

if (process.argv[1] && realpathSync(fileURLToPath(import.meta.url)) === realpathSync(resolve(process.argv[1]))) {
  const { flags, positional } = parseArgs(process.argv.slice(2));
  if (flags.help || !positional[0] || !flags['out-dir']) {
    console.log('Usage: node submission-pack.mjs <game-dir|dist-dir> --out-dir <dir>');
    process.exit(flags.help ? 0 : 1);
  }
  const pack = buildSubmissionPack(positional[0], resolvePath(flags['out-dir']));
  console.log(`bilibili-toy pack ${pack.status}: ${pack.title} (${pack.fileCount} files, ${formatKiB(pack.zipBytes)} zip)`);
  process.exit(pack.status === 'ok' ? 0 : 1);
}
