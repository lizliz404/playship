import { mkdirSync, readFileSync, statSync, writeFileSync , realpathSync} from 'node:fs';
import { join , resolve} from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { formatKiB, parseArgs, posixRelative, readJson, resolvePath, walkFiles } from './kit-utils.mjs';
import { verifyProject } from './verify-taptap-studio.mjs';

export function buildSubmissionPack(target, outDir) {
  const verify = verifyProject(target);
  const { distDir } = verify;
  const files = walkFiles(distDir);
  let totalRaw = 0;
  let totalGz = 0;
  const inventory = files.map((file) => {
    const buf = readFileSync(file);
    const gz = gzipSync(buf, { level: 6 }).length;
    totalRaw += buf.length;
    totalGz += gz;
    return { path: posixRelative(distDir, file), rawBytes: buf.length, gzBytes: gz };
  });

  const gameJson = readJson(join(distDir, 'game.json'), 'game.json');
  const enMeta = readJson(join(distDir, 'locales/en.json'), 'locales/en.json')._meta || {};
  const zhMeta = readJson(join(distDir, 'locales/zh-CN.json'), 'locales/zh-CN.json')._meta || {};
  const coverRel = gameJson.cover || 'cover.webp';
  const coverBytes = statSync(join(distDir, coverRel)).size;

  const pack = {
    platform: 'taptap-play',
    status: verify.ok ? 'ok' : 'failed',
    generatedAt: new Date().toISOString(),
    slug: gameJson.slug || null,
    title: gameJson.title,
    titleZh: zhMeta.title || gameJson.title,
    titleEn: enMeta.title || gameJson.title,
    category: gameJson.category,
    orientation: gameJson.orientation,
    takeover: gameJson.takeover || 'continue',
    devModel: gameJson.devModel,
    cover: { path: coverRel, bytes: coverBytes },
    fileCount: files.length,
    totalRawBytes: totalRaw,
    totalGzBytes: totalGz,
    underFirstLoadTarget: totalGz <= 1024 * 1024,
    underFirstLoadHardLimit: totalGz <= 1.5 * 1024 * 1024,
    distDir,
    verifyIssues: verify.issues,
    files: inventory,
  };

  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'submission-pack.json'), `${JSON.stringify(pack, null, 2)}\n`);
  const md = [
    `# TapTap Play Submission Pack — ${pack.titleZh} / ${pack.titleEn}`,
    '',
    `- **Status**: \`${pack.status}\``,
    `- **Slug**: \`${pack.slug || '(auto)'}\``,
    `- **Category**: \`${pack.category}\``,
    `- **Orientation**: \`${pack.orientation}\``,
    `- **Takeover**: \`${pack.takeover}\``,
    `- **devModel**: \`${pack.devModel}\``,
    `- **Files**: ${pack.fileCount}`,
    `- **Total size**: ${formatKiB(pack.totalRawBytes)} raw / **${formatKiB(pack.totalGzBytes)} gzip** (aim ≤ 1024 KiB, hard ≤ 1536 KiB)`,
    `- **Cover**: \`${pack.cover.path}\` (${formatKiB(pack.cover.bytes)})`,
    '',
    '## Next step (manual creator action)',
    '',
    '1. Authenticate once: `node platforms/taptap/tap.mjs login`',
    `2. Preview in sandbox: \`node platforms/taptap/tap.mjs dev ${distDir}\``,
    `3. Quality rehearsal: \`node platforms/taptap/tap.mjs quality ${distDir} --json\``,
    `4. After explicit creator approval: \`node platforms/taptap/tap.mjs publish ${distDir} --confirm\``,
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
  console.log(`taptap-play pack ${pack.status}: ${pack.titleZh} (${pack.fileCount} files, ${formatKiB(pack.totalGzBytes)} gz)`);
  process.exit(pack.status === 'ok' ? 0 : 1);
}
