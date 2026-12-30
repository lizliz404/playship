import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, statSync, writeFileSync , realpathSync} from 'node:fs';
import { basename, join , resolve} from 'node:path';
import { fileURLToPath } from 'node:url';
import { fingerprintTree, formatKiB, parseArgs, resolvePath, sha256File } from './kit-utils.mjs';
import { verifyProject } from './verify-douyin-studio.mjs';

export function buildSubmissionPack(target, outDir) {
  const verify = verifyProject(target);
  const { appRoot, openplay } = verify;
  const slug = basename(appRoot) === 'douyin-xiaozhan' ? basename(join(appRoot, '..')) : basename(appRoot);
  mkdirSync(outDir, { recursive: true });
  const zipPath = join(outDir, `${slug}-douyin.zip`);
  rmSync(zipPath, { force: true });

  let zipBytes = 0;
  let zipSha = null;
  if (verify.ok) {
    const res = spawnSync(
      'zip',
      ['-r', '-q', '-X', zipPath, '.', '-x', '.douyin-interact-bridge-cli/*', 'node_modules/*', '.git/*'],
      { cwd: appRoot, stdio: 'inherit' },
    );
    if (res.status !== 0) throw new Error(`zip failed with status ${res.status}`);
    zipBytes = statSync(zipPath).size;
    zipSha = sha256File(zipPath);
  }

  const packageFingerprint = existsSync(appRoot) ? fingerprintTree(appRoot) : null;
  const pack = {
    platform: 'douyin-xiaozhan',
    status: verify.ok ? 'ok' : 'failed',
    generatedAt: new Date().toISOString(),
    slug,
    detailEntry: openplay?.detailEntry || 'scenes/detail.js',
    fileCount: verify.fileCount,
    totalBytes: verify.totalBytes,
    zipPath: verify.ok ? zipPath : null,
    zipBytes,
    zipSha256: zipSha,
    packageFingerprint,
    verifyIssues: verify.issues,
  };

  writeFileSync(join(outDir, 'submission-pack.json'), `${JSON.stringify(pack, null, 2)}\n`);
  const md = [
    `# Douyin Xiaozhan Submission Pack — ${pack.slug}`,
    '',
    `- **Status**: \`${pack.status}\``,
    `- **Detail Entry**: \`${pack.detailEntry}\``,
    `- **Files**: ${pack.fileCount} (${formatKiB(pack.totalBytes)} unpacked / ${formatKiB(pack.zipBytes)} zip)`,
    `- **ZIP**: \`${pack.zipPath || 'N/A'}\``,
    `- **SHA-256**: \`${pack.zipSha256 || 'N/A'}\``,
    `- **Fingerprint**: \`${pack.packageFingerprint || 'N/A'}\``,
    '',
    '## Next steps (creator login & approval required)',
    '',
    `1. Official static check: \`douyin-interact-bridge-cli check ${appRoot} --json\``,
    `2. Headless dual-DPR preview self-test: \`douyin-interact-bridge-cli preview ${appRoot} --json --no-open --port 0 --selftest-browser auto\``,
    `3. Upload draft with title & cover: \`douyin-interact-bridge-cli upload ${appRoot} --title "<title>" --cover "<cover.png>"\``,
    `4. Open publish page (creator confirms submission): \`node platforms/douyin/dy.mjs publish ${appRoot} --confirm\``,
    '',
  ].join('\n');
  writeFileSync(join(outDir, 'submission-pack.md'), md);
  return pack;
}

if (process.argv[1] && realpathSync(fileURLToPath(import.meta.url)) === realpathSync(resolve(process.argv[1]))) {
  const { flags, positional } = parseArgs(process.argv.slice(2));
  if (flags.help || !positional[0] || !flags['out-dir']) {
    console.log('Usage: node submission-pack.mjs <game-dir|douyin-dir> --out-dir <dir>');
    process.exit(flags.help ? 0 : 1);
  }
  const pack = buildSubmissionPack(positional[0], resolvePath(flags['out-dir']));
  console.log(`douyin pack ${pack.status}: ${pack.slug} (${pack.fileCount} files, ${formatKiB(pack.zipBytes)} zip)`);
  process.exit(pack.status === 'ok' ? 0 : 1);
}
