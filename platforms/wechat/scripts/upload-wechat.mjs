import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync , realpathSync} from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expandHome, findProjectLayout, loadGameConfig, parseArgs, posixRelative, readJson } from './kit-utils.mjs';
import { verifyProject } from './verify-wechat-studio.mjs';

function parseEnvFile(contents) {
  const out = {};
  for (const rawLine of contents.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const sep = line.indexOf('=');
    if (sep <= 0) continue;
    const key = line.slice(0, sep).trim().replace(/^export\s+/, '');
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    let value = line.slice(sep + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    out[key] = value;
  }
  return out;
}

function inferSlug(appRoot, distDir) {
  try {
    const project = readJson(join(distDir, 'project.config.json'));
    const name = String(project.projectname || '').trim();
    if (name) return name.replace(/[-_]?wechat[-_]?minigame$/i, '').replace(/[-_]+$/g, '').toLowerCase();
  } catch { }
  const base = basename(appRoot).toLowerCase();
  if (!['wechat-minigame', 'minigame', 'dist'].includes(base)) return base;
  const parent = basename(dirname(appRoot)).toLowerCase();
  return parent === 'apps' ? basename(dirname(dirname(appRoot))).toLowerCase() : parent;
}

function envValue(envDefaults, key) {
  return process.env[key] !== undefined ? process.env[key] : envDefaults[key];
}

function redactSecrets(value, secrets) {
  let text = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
  for (const secret of secrets) {
    if (secret && secret.length >= 8) text = text.split(secret).join('[redacted]');
  }
  return text;
}

function loadMiniprogramCi(appRoot) {
  const req = createRequire(import.meta.url);
  try { return req('miniprogram-ci'); } catch { }
  let globalRoot = '';
  try { globalRoot = execFileSync('npm', ['root', '-g'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { }
  const paths = [appRoot];
  if (globalRoot) paths.push(globalRoot, join(globalRoot, '@weadmin/minigame-helper/node_modules'));
  try { return req(req.resolve('miniprogram-ci', { paths })); } catch { }
  throw new Error('miniprogram-ci not found locally or globally; install it in the game tool environment (no automatic install was attempted)');
}

export function resolveUploadContext(options) {
  const layout = findProjectLayout(options.project || process.cwd());
  let config = {};
  try { config = loadGameConfig(layout.appRoot, options.configPath).config; } catch { }
  const slug = options.slug || config.slug || inferSlug(layout.appRoot, layout.distDir);
  const explicitEnv = options.envFile || process.env.WX_ENV_FILE;
  const envPath = expandHome(explicitEnv || join(homedir(), '.agents', 'secrets', `wechat-minigame-${slug}.env`));
  const envDefaults = existsSync(envPath) ? parseEnvFile(readFileSync(envPath, 'utf8')) : {};
  const appId = String(envValue(envDefaults, 'WX_APPID') || config.appid || '').trim();
  const version = String(options.version || envValue(envDefaults, 'WX_VERSION') || '').trim();
  const desc = String(options.desc || envValue(envDefaults, 'WX_DESC') || '').trim();
  const inlinePrivateKey = String(envValue(envDefaults, 'WX_PRIVATE_KEY') || '');
  const defaultKeyPath = join(homedir(), '.agents', 'secrets', `wechat-private.${appId || '<appid>'}.key`);
  const privateKeyPath = expandHome(String(envValue(envDefaults, 'WX_PRIVATE_KEY_PATH') || defaultKeyPath));
  return { layout, slug, envPath, envLoaded: existsSync(envPath), appId, version, desc, inlinePrivateKey, privateKeyPath, config };
}

function printVerifyFailures(report) {
  console.error(`wechat verify failed before upload (${report.issues.length} issue(s))`);
  for (const issue of report.issues.slice(0, 30)) {
    console.error(`- [${issue.code}] ${issue.file || 'dist'}${issue.line ? `:${issue.line}:${issue.column}` : ''} ${issue.message}`);
  }
  if (report.issues.length > 30) console.error(`- ... ${report.issues.length - 30} more`);
}

const HELP = `Usage: node upload-wechat.mjs <game-dir|dist-dir> (--preview|--upload) [options]\n\nOptions:\n  --dry-run                  Print the redacted miniprogram-ci plan without network access\n  --preview                  Create a preview QR code through miniprogram-ci\n  --upload                   Upload a development version through miniprogram-ci\n  --slug <slug>              Secret env suffix (default: inferred from projectname)\n  --env-file <path>          Override ~/.agents/secrets/wechat-minigame-<slug>.env\n  --version <semver>         Version passed to miniprogram-ci\n  --desc <text>              Upload description\n  --qrcode-out <path>        Preview QR image output path\n  --compile-type <type>      Verification compileType override (game|minigame)\n  --no-verify                Skip verify gate (not recommended)\n`;

export async function main(argv = process.argv.slice(2)) {
  const { flags, positional } = parseArgs(argv);
  if (flags.help || !positional[0]) { console.log(HELP); return positional[0] ? 0 : 1; }
  const dryRun = Boolean(flags['dry-run']);
  const preview = Boolean(flags.preview);
  const upload = Boolean(flags.upload);
  if (preview && upload) { console.error('choose exactly one action: --preview or --upload'); return 1; }
  if (!dryRun && !preview && !upload) { console.error('refusing network action without explicit --preview or --upload'); return 1; }
  const ctx = resolveUploadContext({
    project: positional[0], slug: flags.slug ? String(flags.slug) : undefined,
    envFile: flags['env-file'] ? String(flags['env-file']) : undefined,
    version: flags.version ? String(flags.version) : undefined,
    desc: flags.desc ? String(flags.desc) : undefined,
    configPath: flags.config ? String(flags.config) : undefined,
  });
  const secrets = [ctx.inlinePrivateKey];
  if (!flags['no-verify']) {
    const report = verifyProject({ project: ctx.layout.distDir, compileType: flags['compile-type'] ? String(flags['compile-type']) : undefined, configPath: flags.config ? String(flags.config) : undefined });
    if (!report.ok) { printVerifyFailures(report); return 1; }
  }
  const action = preview ? 'miniprogram-ci.preview' : 'miniprogram-ci.upload';
  if (!ctx.appId || ctx.appId === 'touristappid') {
    if (!dryRun) { console.error('WX_APPID is required and must not be touristappid'); return 1; }
  }
  if (!dryRun) {
    if (!ctx.inlinePrivateKey && !existsSync(ctx.privateKeyPath)) { console.error(`missing miniprogram-ci private key at ${ctx.privateKeyPath}`); return 1; }
    if (!ctx.version || !ctx.desc) { console.error('--version and --desc (or WX_VERSION/WX_DESC) are required'); return 1; }
  }
  const projectConfig = {
    appid: ctx.appId || '<WX_APPID>',
    type: 'miniGame',
    projectPath: ctx.layout.distDir,
    ignores: ['node_modules/**/*'],
    ...(ctx.inlinePrivateKey ? { privateKey: '<inline-redacted>' } : { privateKeyPath: ctx.privateKeyPath }),
  };
  const plan = {
    dryRun, action, slug: ctx.slug, envFile: ctx.envLoaded ? ctx.envPath : null,
    project: projectConfig,
    options: { version: ctx.version || '<version>', desc: ctx.desc || '<desc>', setting: { es6: false, minify: false } },
    dist: posixRelative(ctx.layout.appRoot, ctx.layout.distDir),
  };
  if (dryRun) {
    console.log(redactSecrets(plan, secrets));
    return 0;
  }
  try {
    const ci = loadMiniprogramCi(ctx.layout.appRoot);
    const project = new ci.Project({
      ...projectConfig,
      ...(ctx.inlinePrivateKey ? { privateKey: ctx.inlinePrivateKey } : { privateKeyPath: ctx.privateKeyPath }),
    });
    const common = { project, version: ctx.version, desc: ctx.desc, setting: { es6: false, minify: false } };
    const result = preview
      ? await ci.preview({ ...common, ...(flags['qrcode-out'] ? { qrcodeFormat: 'image', qrcodeOutputDest: resolve(String(flags['qrcode-out'])) } : { qrcodeFormat: 'terminal' }) })
      : await ci.upload(common);
    console.log(redactSecrets({ ok: true, action, result }, secrets));
    return 0;
  } catch (err) {
    console.error(redactSecrets(err instanceof Error ? err.message : String(err), secrets));
    return 1;
  }
}

if (process.argv[1] && realpathSync(fileURLToPath(import.meta.url)) === realpathSync(resolve(process.argv[1]))) {
  main().then((code) => { process.exitCode = code }).catch((err) => { console.error(err instanceof Error ? err.message : String(err)); process.exitCode = 1 });
}
