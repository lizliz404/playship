import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import {
  DEFAULT_DOUYIN_SDK_SRC,
  DEFAULT_TOY_SDK_URL,
  VALID_TARGETS,
  stripJunkFiles,
  transformTargetHtml,
  viteTargetPlugin,
} from './viteTargetPlugin.mjs';
import {
  discoverGames,
  formatStatusTable,
  parseCliArgs,
  planCommand,
} from './playship.mjs';

const SAMPLE_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Sample Game</title>
    <meta name="description" content="SEO description" />
    <meta name="robots" content="index,follow" />
    <meta property="og:title" content="Sample OG" />
    <meta name="twitter:card" content="summary_large_image" />
    <link rel="canonical" href="https://example.com/sample/" />
    <link rel="icon" type="image/svg+xml" href="./favicon.svg" />
    <link rel="apple-touch-icon" href="./apple-touch-icon.png" />
    <script type="application/ld+json">{"@type":"VideoGame"}</script>
    <script src="https://www.googletagmanager.com/gtag/js?id=G-TEST"></script>
    <script>try{if(localStorage.getItem('x'))location.replace('/en/');}catch(e){}</script>
  </head>
  <body>
    <canvas id="game"></canvas>
    <script type="module" src="/src/main.ts"></script>
  </body>
</html>`;

test('transformTargetHtml strips SEO/analytics/icons and injects feed anchor + xd-i18n for taptap', () => {
  const out = transformTargetHtml(SAMPLE_HTML, { target: 'taptap' });
  assert.doesNotMatch(out, /rel="canonical"/i);
  assert.doesNotMatch(out, /rel="icon"/i);
  assert.doesNotMatch(out, /apple-touch-icon/i);
  assert.doesNotMatch(out, /name="robots"/i);
  assert.doesNotMatch(out, /og:title/i);
  assert.doesNotMatch(out, /twitter:card/i);
  assert.doesNotMatch(out, /application\/ld\+json/i);
  assert.doesNotMatch(out, /googletagmanager/i);
  assert.doesNotMatch(out, /location\.replace/i);
  assert.match(out, /data-feed-anchor/);
  assert.match(out, /src="\.\/xd-i18n\.js"/);
  assert.match(out, /src="\.\/src\/main\.ts"/);
  assert.ok(out.indexOf('./xd-i18n.js') < out.indexOf('./src/main.ts'));
});

test('transformTargetHtml injects Toy SDK and relative entry for bilibili toy', () => {
  const out = transformTargetHtml(SAMPLE_HTML, { target: 'toy', disableExternalShare: true });
  assert.doesNotMatch(out, /googletagmanager/i);
  assert.doesNotMatch(out, /data-feed-anchor/);
  assert.ok(out.includes(DEFAULT_TOY_SDK_URL));
  assert.match(out, /src="\.\/src\/main\.ts"/);
  assert.match(out, /__GAME_HOST_BUILD__/);
  assert.match(out, /disableExternalShare:true/);
});

test('transformTargetHtml injects Douyin SDK and strips web SEO for douyin & wechat', () => {
  const dy = transformTargetHtml(SAMPLE_HTML, { target: 'douyin' });
  assert.ok(dy.includes(DEFAULT_DOUYIN_SDK_SRC));
  assert.doesNotMatch(dy, /application\/ld\+json/i);

  const wx = transformTargetHtml(SAMPLE_HTML, { target: 'wechat' });
  assert.doesNotMatch(wx, /rel="canonical"/i);
  assert.doesNotMatch(wx, /googletagmanager/i);
  assert.match(wx, /src="\.\/src\/main\.ts"/);
});

test('transformTargetHtml preserves SEO tags for web target', () => {
  const web = transformTargetHtml(SAMPLE_HTML, { target: 'web' });
  assert.match(web, /rel="canonical"/i);
  assert.match(web, /application\/ld\+json/i);
  assert.match(web, /src="\/src\/main\.ts"/);
});

test('viteTargetPlugin sets relative base, defines, transform hook, and cleans junk on closeBundle', () => {
  const plugin = viteTargetPlugin({ target: 'taptap' });
  const cfg = plugin.config();
  assert.equal(cfg.base, './');
  assert.equal(cfg.define.__STUDIO_TARGET__, '"taptap"');
  assert.equal(cfg.define.__DISABLE_EXTERNAL_SHARE__, 'true');

  const transformed = plugin.transformIndexHtml.handler(SAMPLE_HTML);
  assert.match(transformed, /data-feed-anchor/);

  const dir = mkdtempSync(join(tmpdir(), 'playship-junk-'));
  try {
    writeFileSync(join(dir, 'og.png'), 'x');
    writeFileSync(join(dir, 'favicon.svg'), 'x');
    writeFileSync(join(dir, 'keep.js'), 'ok');
    plugin.configResolved({ build: { outDir: dir } });
    plugin.closeBundle();
    assert.equal(existsSync(join(dir, 'og.png')), false);
    assert.equal(existsSync(join(dir, 'favicon.svg')), false);
    assert.equal(existsSync(join(dir, 'keep.js')), true);
    assert.deepEqual(stripJunkFiles(dir), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('parseCliArgs supports --dir, --root alias, defaults to cwd, and rejects invalid inputs', () => {
  const def = parseCliArgs([]);
  assert.equal(def.command, 'status');
  assert.equal(def.target, 'web');
  assert.equal(def.root, process.cwd());

  const p = parseCliArgs(['verify', 'sample-game', '--dir', './games', '--target', 'douyin', '--dry-run', '--json']);
  assert.equal(p.command, 'verify');
  assert.equal(p.game, 'sample-game');
  assert.equal(p.root, resolve('./games'));
  assert.equal(p.target, 'douyin');
  assert.equal(p.dryRun, true);
  assert.equal(p.json, true);

  assert.throws(() => parseCliArgs(['bogus']), /Unknown command/);
  assert.throws(() => parseCliArgs(['verify', 'foo', '--target', 'ios']), /Unknown target/);
  assert.throws(() => parseCliArgs(['verify', 'foo', '--target', 'crazygames']), /Unknown target/);
  assert.deepEqual([...VALID_TARGETS], ['web', 'taptap', 'toy', 'wechat', 'douyin']);
});

test('discoverGames, formatStatusTable, and planCommand work symmetrically across all 4 platforms', () => {
  const root = mkdtempSync(join(tmpdir(), 'playship-ws-'));
  try {
    const g1 = join(root, 'alpha');
    mkdirSync(join(g1, 'taptap-play'), { recursive: true });
    mkdirSync(join(g1, 'douyin-xiaozhan'), { recursive: true });
    mkdirSync(join(g1, 'wechat-minigame'), { recursive: true });
    mkdirSync(join(g1, 'dist'), { recursive: true });
    mkdirSync(join(root, 'critic', 'scenarios'), { recursive: true });
    mkdirSync(join(root, 'portal', 'public', 'play', 'alpha'), { recursive: true });
    writeFileSync(join(root, 'portal', 'package.json'), JSON.stringify({ name: 'portal', scripts: { build: 'vite build' } }));
    writeFileSync(join(g1, 'README.md'), '# Alpha');
    writeFileSync(join(g1, 'DESIGN.md'), '# Design');
    writeFileSync(join(g1, 'dist', 'index.html'), '<html></html>');
    writeFileSync(join(root, 'critic', 'scenarios', 'alpha.mjs'), 'export async function run() {}');
    writeFileSync(join(g1, 'game.manifest.json'), JSON.stringify({
      id: 'alpha',
      title: { en: 'Alpha' },
      targets: { taptap: { enabled: true }, douyin: { enabled: true }, wechat: { enabled: true } },
    }));
    writeFileSync(join(g1, 'package.json'), JSON.stringify({
      name: 'alpha',
      scripts: {
        build: 'vite build',
        'verify:all': 'npm run build',
        'build:taptap': 'node taptap-play/scripts/build.mjs',
        'sync:hub': 'node scripts/sync-hub.mjs',
      },
    }));

    const games = discoverGames(root);
    assert.equal(games.length, 2);
    const alpha = games.find((g) => g.name === 'alpha');
    assert.ok(alpha);
    assert.equal(alpha.hasManifest, true);
    assert.equal(alpha.hasVerifyAll, true);
    assert.equal(alpha.targets.taptap, true);
    assert.equal(alpha.targets.douyin, true);
    assert.equal(alpha.targets.wechat, true);
    assert.equal(alpha.targets.toy, false);
    assert.equal(alpha.inHub, true);
    assert.ok(alpha.criticScenario);

    const table = formatStatusTable(games);
    assert.match(table, /alpha/);
    assert.match(table, /HOST/);
    assert.match(table, /web,taptap,wechat,douyin/);

    const buildPlan = planCommand('build', alpha, { target: 'taptap', root });
    assert.equal(buildPlan.cmd, 'npm');
    assert.deepEqual(buildPlan.args, ['run', 'build:taptap']);

    const packTap = planCommand('pack', alpha, { target: 'taptap', root });
    assert.ok(packTap.args.some((a) => a.includes('tap.mjs')));

    const verifyDy = planCommand('verify', alpha, { target: 'douyin', root });
    assert.ok(verifyDy.args.some((a) => a.includes('dy.mjs')));

    const verifyWx = planCommand('verify', alpha, { target: 'wechat', root });
    assert.ok(verifyWx.args.some((a) => a.includes('wx.mjs')));

    const criticPlan = planCommand('critic', alpha, { preset: 'mobile', root });
    assert.ok(criticPlan.args.includes('--scenario'));

    const skipToy = planCommand('build', alpha, { target: 'toy', root });
    assert.equal(skipToy.skipped, true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('game.manifest.schema.json is valid JSON Schema draft 2020-12', () => {
  const schema = JSON.parse(readFileSync(new URL('./game.manifest.schema.json', import.meta.url), 'utf8'));
  assert.equal(schema.$schema, 'https://json-schema.org/draft/2020-12/schema');
  assert.deepEqual(schema.required, ['id', 'title', 'targets']);
  assert.ok(schema.properties.targets.properties.taptap);
  assert.ok(schema.properties.targets.properties.toy);
  assert.ok(schema.properties.targets.properties.wechat);
  assert.ok(schema.properties.targets.properties.douyin);
  assert.equal(schema.properties.targets.properties.crazygames, undefined);
});
