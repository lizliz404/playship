import { existsSync, mkdirSync, statSync, writeFileSync , realpathSync} from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findProjectLayout, formatKiB, imageDimensions, loadGameConfig, parseArgs, readJson, walkFiles } from './kit-utils.mjs';

function status(id, state, evidence, action) {
  return { id, status: state, evidence, action: action || '' };
}

function sameOrMissing(actual, expected) {
  if (!actual) return 'missing';
  return actual === expected ? 'match' : 'mismatch';
}

export function buildSubmissionPack(options) {
  const layout = findProjectLayout(options.project || process.cwd());
  const loaded = loadGameConfig(layout.appRoot, options.configPath);
  if (!loaded.file) throw new Error(`missing wechat.config.json in ${layout.appRoot}`);
  const config = loaded.config;
  const issues = [];
  const title = String(config.cnRequiredTitle || config.title || '').trim();
  if (!title) issues.push('wechat.config.json must declare title or cnRequiredTitle');
  const gameJsonPath = join(layout.distDir, 'game.json');
  const projectConfigPath = join(layout.distDir, 'project.config.json');
  const gameJson = existsSync(gameJsonPath) ? readJson(gameJsonPath, gameJsonPath) : {};
  const projectConfig = existsSync(projectConfigPath) ? readJson(projectConfigPath, projectConfigPath) : {};
  const gameTitle = String(gameJson.title || gameJson.appName || gameJson.name || '');
  const gameTitleState = sameOrMissing(gameTitle, title);
  if (gameTitleState === 'mismatch') issues.push(`game.json title ${JSON.stringify(gameTitle)} does not match config title ${JSON.stringify(title)}`);
  const shareTitle = String(config.shareTitle || '');
  if (shareTitle && title && !shareTitle.includes(title) && !title.includes(shareTitle)) issues.push('config shareTitle is not consistent with config title');
  const projectDescription = String(projectConfig.description || '');
  if (title && projectDescription && !projectDescription.includes(title)) issues.push('project.config.json description does not contain the config title');
  const shareRel = String(config.shareCard || 'assets/share-5x4.png').replace(/^\/+/, '');
  const sharePath = join(layout.distDir, shareRel);
  const shareExists = existsSync(sharePath);
  const dims = shareExists ? imageDimensions(sharePath) : null;
  if (!shareExists) issues.push(`share card missing: dist/${shareRel}`);
  else if (!dims) issues.push(`share card is not readable PNG/JPG: dist/${shareRel}`);
  else if (Math.abs(dims.width / dims.height - 1.25) > 0.03) issues.push(`share card aspect is not 5:4±0.03: ${dims.width}x${dims.height}`);
  const distFiles = walkFiles(layout.distDir);
  const totalBytes = distFiles.reduce((sum, file) => sum + statSync(file).size, 0);
  const slug = String(config.slug || basename(layout.appRoot)).toLowerCase();
  const checklist = [
    status('title-config', title ? 'pass' : 'fail', title || 'missing config title'),
    status('title-game-json', gameTitleState === 'match' ? 'pass' : gameTitleState === 'missing' ? 'manual' : 'fail', gameTitle || 'game.json has no standard title field', 'If the MP backend registered name differs, stop and reconcile before submission.'),
    status('title-share-visual', shareExists && dims ? 'manual' : 'fail', shareExists ? `dist/${shareRel} ${dims ? `${dims.width}x${dims.height}` : 'unreadable'}` : 'missing share card', 'Open the image and visually confirm the Chinese title matches the registered MP name.'),
    status('share-aspect', dims && Math.abs(dims.width / dims.height - 1.25) <= 0.03 ? 'pass' : 'fail', dims ? `ratio ${(dims.width / dims.height).toFixed(4)}` : 'unavailable'),
    status('mechanical-gate', 'manual', `node _system/wechat-kit/wx.mjs verify ${layout.distDir}`, 'Must be rerun at the exact final dist before upload.'),
    status('preview-real-device', 'manual', 'devtools preview QR', 'Android + iOS smoke: cold start <3s to first interaction, audio interruption, safe area, share challenge, ad no-fill path.'),
    status('privacy-scope', config.usesFriendData ? 'manual' : 'pass', config.usesFriendData ? 'usesFriendData=true' : 'offline/no friend data declared', 'Friend/cloud data requires matching MP privacy guidance and authorization degradation.'),
    status('ad-readiness', config.rewardedAdUnitId ? 'manual' : 'not-applicable', config.rewardedAdUnitId ? 'rewarded ad configured; validate complete vs early-close and no-fill' : 'no rewarded ad declared'),
  ];
  const pack = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    ok: issues.length === 0,
    issues,
    game: {
      slug, title, appRoot: layout.appRoot, distDir: layout.distDir,
      compileType: config.compileType || projectConfig.compileType || 'game', orientation: config.orientation || gameJson.deviceOrientation || 'portrait',
    },
    titleSot: {
      sourceOfTruth: 'wechat.config.json title/cnRequiredTitle must equal the registered WeChat MP name',
      configTitle: title, gameJsonTitle: gameTitle || null, shareTitle: shareTitle || null, projectDescription: projectDescription || null,
    },
    dist: { fileCount: distFiles.length, totalBytes, totalKiB: formatKiB(totalBytes), shareCard: { path: shareRel, dimensions: dims } },
    checklist,
    submission: {
      version: config.version || '', description: config.submissionDescription || config.description || '',
      privacy: { offlineOnly: config.offlineOnly === true, usesFriendData: config.usesFriendData === true },
      monetization: { rewardedAd: Boolean(config.rewardedAdUnitId) },
    },
  };
  return { pack, layout, config, configFile: loaded.file, slug };
}

function markdownFor(pack) {
  const lines = [
    `# WeChat Submission Pack — ${pack.game.title}`,
    '',
    `Status: ${pack.ok ? 'ready for human submission review' : 'blocked'}`,
    `Generated: ${pack.generatedAt}`,
    `Game: ${pack.game.slug} · dist ${pack.dist.totalKiB} · ${pack.dist.fileCount} files`,
    '',
    '## Blocking issues',
  ];
  if (pack.issues.length === 0) lines.push('- none');
  for (const issue of pack.issues) lines.push(`- ${issue}`);
  lines.push('', '## Title SOT consistency', `- Config title: ${pack.titleSot.configTitle || '(missing)'}`);
  lines.push(`- game.json title: ${pack.titleSot.gameJsonTitle || '(no standard field present)'}`);
  lines.push(`- shareTitle: ${pack.titleSot.shareTitle || '(not configured)'}`);
  lines.push(`- project.config description: ${pack.titleSot.projectDescription || '(missing)'}`);
  lines.push('', '## Checklist');
  for (const item of pack.checklist) {
    lines.push(`- [${item.status === 'pass' ? 'x' : ' '}] **${item.id}** — ${item.status}: ${item.evidence}${item.action ? ` — ${item.action}` : ''}`);
  }
  lines.push('', '## Do not automate', '- This pack does not upload, submit review, touch the MP backend, or read secrets.');
  return `${lines.join('\n')}\n`;
}

const HELP = `Usage: node submission-pack.mjs <game-dir|dist-dir> [--out-dir <path>] [--config <path>]\n\nReads wechat.config.json, validates title/share consistency, and writes submission-pack.json + submission-pack.md.\nDefault output: <game-dir>/submission-pack/\n`;

export function main(argv = process.argv.slice(2)) {
  const { flags, positional } = parseArgs(argv);
  if (flags.help || !positional[0]) { console.log(HELP); return positional[0] ? 0 : 1; }
  try {
    const built = buildSubmissionPack({ project: positional[0], configPath: flags.config ? String(flags.config) : undefined });
    const outDir = resolve(String(flags['out-dir'] || join(built.layout.appRoot, 'submission-pack')));
    mkdirSync(outDir, { recursive: true });
    const jsonPath = join(outDir, 'submission-pack.json');
    const mdPath = join(outDir, 'submission-pack.md');
    writeFileSync(jsonPath, `${JSON.stringify(built.pack, null, 2)}\n`);
    writeFileSync(mdPath, markdownFor(built.pack));
    console.log(`submission pack written: ${jsonPath} + ${mdPath}; status=${built.pack.ok ? 'ok' : 'blocked'}; config=${built.configFile}`);
    return built.pack.ok ? 0 : 1;
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    return 1;
  }
}

if (process.argv[1] && realpathSync(fileURLToPath(import.meta.url)) === realpathSync(resolve(process.argv[1]))) process.exitCode = main();
