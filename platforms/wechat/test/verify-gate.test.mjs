import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const testDir = dirname(fileURLToPath(import.meta.url));
const kitDir = join(testDir, '..');
const verifyScript = join(kitDir, 'scripts', 'verify-wechat-studio.mjs');
const tmpRoot = join(testDir, '.tmp-verify-gate');

function png(width, height) {
  const buf = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
  buf.writeUInt32BE(13, 8);
  buf.write('IHDR', 12, 'ascii');
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  buf[24] = 8; buf[25] = 2;
  return buf;
}

function createFixture(name) {
  const appRoot = join(tmpRoot, name);
  const dist = join(appRoot, 'dist');
  const src = join(appRoot, 'src');
  mkdirSync(join(dist, 'assets'), { recursive: true });
  mkdirSync(src, { recursive: true });
  writeFileSync(join(dist, 'game.js'), 'var game = 1;\nvar copy = "This is a document.";\nvar theme = { window: 1 };\n');
  writeFileSync(join(dist, 'game.json'), JSON.stringify({ deviceOrientation: 'portrait' }, null, 2));
  writeFileSync(join(dist, 'project.config.json'), JSON.stringify({
    description: '测试小游戏', compileType: 'game', libVersion: '3.7.0', appid: 'touristappid', projectname: 'fixture-wechat-minigame', setting: {}, packOptions: { ignore: [], include: [] }, condition: {},
  }, null, 2));
  writeFileSync(join(dist, 'assets', 'share-5x4.png'), png(500, 400));
  writeFileSync(join(src, 'main.ts'), 'export const main = 1;\n');
  return { appRoot, dist, src };
}

function runVerify(target, extra = []) {
  const result = spawnSync(process.execPath, [verifyScript, target, '--json', ...extra], { encoding: 'utf8' });
  let report = null;
  try { report = JSON.parse(result.stdout); } catch { }
  return { code: result.status, stdout: result.stdout, stderr: result.stderr, report };
}

function codes(report) {
  return (report ? report.issues : []).map((issue) => issue.code);
}

before(() => rmSync(tmpRoot, { recursive: true, force: true }));
after(() => rmSync(tmpRoot, { recursive: true, force: true }));

test('verify passes a clean minimal fixture', () => {
  const fixture = createFixture('clean');
  const result = runVerify(fixture.dist);
  assert.equal(result.code, 0, result.stderr + result.stdout);
  assert.equal(result.report.ok, true);
  assert.equal(result.report.issues.length, 0);
  assert.equal(result.report.stats.share.width, 500);
});

test('verify catches forbidden .webp assets', () => {
  const fixture = createFixture('webp');
  writeFileSync(join(fixture.dist, 'assets', 'image.webp'), Buffer.from('RIFF'));
  const result = runVerify(fixture.dist);
  assert.equal(result.code, 1);
  assert.ok(codes(result.report).includes('asset-format'));
  assert.ok(result.report.issues.some((issue) => issue.message.includes('.webp')));
});

test('verify catches new Function in dist bundle with file and line', () => {
  const fixture = createFixture('new-function');
  writeFileSync(join(fixture.dist, 'game.js'), 'var a = 1;\nvar f = new Function("return 1");\n');
  const result = runVerify(fixture.dist);
  assert.equal(result.code, 1);
  const issue = result.report.issues.find((item) => item.code === 'purity' && item.message.includes('new Function'));
  assert.ok(issue);
  assert.equal(issue.file, 'dist/game.js');
  assert.equal(issue.line, 2);
});

test('verify catches wx.getSystemInfoSync in game source', () => {
  const fixture = createFixture('deprecated');
  writeFileSync(join(fixture.src, 'main.ts'), 'export function read(){ return wx.getSystemInfoSync(); }\n');
  const result = runVerify(fixture.dist);
  assert.equal(result.code, 1);
  const issue = result.report.issues.find((item) => item.code === 'deprecated-wx-api');
  assert.ok(issue);
  assert.equal(issue.file, 'src/main.ts');
  assert.equal(issue.line, 1);
});

test('verify catches bad 5:4 share card aspect ratio', () => {
  const fixture = createFixture('bad-share');
  writeFileSync(join(fixture.dist, 'assets', 'share-5x4.png'), png(400, 400));
  const result = runVerify(fixture.dist);
  assert.equal(result.code, 1);
  const issue = result.report.issues.find((item) => item.code === 'share-card');
  assert.ok(issue);
  assert.ok(issue.message.includes('ratio 1.0000'));
});

test('verify catches main package meeting the hard 4 MiB WeChat cap', () => {
  const fixture = createFixture('oversize');
  writeFileSync(join(fixture.dist, 'blob.bin'), Buffer.alloc(4 * 1024 * 1024, 1));
  const result = runVerify(fixture.dist);
  assert.equal(result.code, 1);
  const issue = result.report.issues.find((item) => item.code === 'size' && item.message.includes('4 MiB'));
  assert.ok(issue);
});

test('verify catches bad project.config.json compileType and schema problems', () => {
  const fixture = createFixture('bad-project-config');
  writeFileSync(join(fixture.dist, 'project.config.json'), JSON.stringify({ compileType: 'minigame', appid: '', libVersion: '3.7.0' }, null, 2));
  const result = runVerify(fixture.dist);
  assert.equal(result.code, 1);
  assert.ok(result.report.issues.some((issue) => issue.message.includes('compileType must be "game"')));
  assert.ok(result.report.issues.some((issue) => issue.message.includes('appid must be')));
  assert.ok(result.report.issues.some((issue) => issue.message.includes('projectname must be')));
});

test('verify catches configurable CN forbidden string leaks', () => {
  const fixture = createFixture('cn-leak');
  writeFileSync(join(fixture.appRoot, 'wechat.config.json'), JSON.stringify({ title: '测试小游戏', cnRequiredTitle: '测试小游戏', cnForbiddenStrings: ['Brain Rush'] }));
  writeFileSync(join(fixture.dist, 'game.js'), 'var title = "Brain Rush";\n');
  const result = runVerify(fixture.dist);
  assert.equal(result.code, 1);
  const issue = result.report.issues.find((item) => item.code === 'cn-string-leak');
  assert.ok(issue);
  assert.ok(issue.message.includes('Brain Rush'));
});

test('verify catches navigator after minified regex literals containing quotes', () => {
  const fixture = createFixture('regex-quote-navigator');
  writeFileSync(join(fixture.dist, 'game.js'), 'var r=/["\']\\/foo/;var ua=navigator.userAgent;\n');
  const result = runVerify(fixture.dist);
  assert.equal(result.code, 1);
  const issue = result.report.issues.find((item) => item.code === 'purity' && item.message.includes('navigator'));
  assert.ok(issue);
});
