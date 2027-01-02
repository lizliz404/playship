import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  DEFAULT_SETTINGS_STATE,
  SETTINGS_LABELS,
  buildIntroHeroSpec,
  createBootCurtainModel,
  createSettingsModel,
  mountBootCurtain,
  mountIntroHero,
  mountSettingsSheet,
} from './index.ts';

function createMemStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    setItem: (k: string, v: string) => { map.set(k, v); },
  };
}

test('bootCurtain model is monotonic, enforces minDisplayMs, and transitions cleanly', () => {
  let t = 1000;
  const model = createBootCurtainModel({
    title: 'STAR DRIFT',
    minDisplayMs: 200,
    now: () => t,
  });

  assert.equal(model.getState().phase, 'loading');
  assert.ok(model.getState().progress > 0);

  model.setProgress(0.6);
  assert.equal(model.getState().progress, 0.6);
  // Regression attempt is ignored while loading
  model.setProgress(0.2);
  assert.equal(model.getState().progress, 0.6);
  // Over-range clamped
  model.setProgress(5);
  assert.equal(model.getState().progress, 1);

  t = 1080;
  const req = model.requestReveal();
  assert.equal(req.waitMs, 120);
  assert.equal(req.snapshot.readyRequested, true);

  model.markRevealing();
  assert.equal(model.getState().phase, 'revealing');
  model.markDismissed();
  assert.equal(model.getState().phase, 'dismissed');
});

test('buildIntroHeroSpec enforces crisp zero-wall-of-text intro bar', () => {
  const clean = buildIntroHeroSpec({
    title: 'STAR DRIFT',
    eyebrow: 'ARCADE RUNNER',
    hook: 'Weave through solar debris. Beat your best run.',
    ctaLabel: 'PLAY',
    microHint: 'TAP TO JUMP',
  });
  assert.deepEqual(clean.warnings, []);
  assert.ok(clean.minCtaHeightPx >= 48);

  const wordy = buildIntroHeroSpec({
    title: 'Sample',
    eyebrow: 'one two three four five six',
    hook: 'This intro paragraph is way too long and violates the zero wall of text bar',
    ctaLabel: 'Click here right now to begin game',
    minCtaHeightPx: 30,
  });
  assert.equal(wordy.minCtaHeightPx, 48);
  assert.ok(wordy.warnings.some((w) => w.includes('eyebrow')));
  assert.ok(wordy.warnings.some((w) => w.includes('hook')));
  assert.ok(wordy.warnings.some((w) => w.includes('ctaLabel')));
});

test('createSettingsModel persists toggles, notifies subscribers, and sanitizes corrupt storage', () => {
  const storage = createMemStorage();
  const seen: string[] = [];
  const model = createSettingsModel({ lang: 'en' }, { storage, storageKey: 'test_settings' });

  const unsub = model.subscribe((s) => seen.push(`${s.lang}:${s.musicEnabled}:${s.sfxEnabled}:${s.speed}:${s.quality}`));
  assert.equal(model.getState().lang, 'en');
  assert.equal(model.getState().musicEnabled, DEFAULT_SETTINGS_STATE.musicEnabled);

  model.toggleMusic();
  model.toggleSfx();
  model.setLang('zh-CN');
  model.setSpeed('fast');
  model.setQuality('low');
  unsub();
  model.toggleMusic(); // After unsub — should not notify

  assert.equal(seen.length, 5);
  assert.equal(seen[4], 'zh-CN:false:false:fast:low');

  // Rehydrate from storage
  const rehydrated = createSettingsModel({}, { storage, storageKey: 'test_settings' });
  assert.equal(rehydrated.getState().lang, 'zh-CN');
  assert.equal(rehydrated.getState().musicEnabled, true);
  assert.equal(rehydrated.getState().sfxEnabled, false);
  assert.equal(rehydrated.getState().speed, 'fast');
  assert.equal(rehydrated.getState().quality, 'low');

  // Corrupt storage falls back safely
  storage.setItem('broken', '{not-json');
  const safe = createSettingsModel({ lang: 'en' }, { storage, storageKey: 'broken' });
  assert.equal(safe.getState().lang, 'en');

  assert.ok(SETTINGS_LABELS['zh-CN'].restart);
  assert.ok(SETTINGS_LABELS.en.returnTitle);
});

test('DOM mount helpers are SSR-safe no-ops in Node and shell.css includes key primitives', async () => {
  const curtain = mountBootCurtain({ title: 'ARCADE DASH' });
  curtain.setProgress(0.5);
  await curtain.reveal();
  assert.equal(curtain.getState().phase, 'dismissed');
  curtain.destroy();

  const hero = mountIntroHero({ title: 'ARCADE DASH', ctaLabel: 'PLAY' });
  hero.setVisible(false);
  hero.destroy();

  const sheet = mountSettingsSheet({ model: createSettingsModel() });
  sheet.open();
  assert.equal(sheet.isOpen(), true);
  sheet.toggle();
  assert.equal(sheet.isOpen(), false);
  sheet.destroy();

  const css = readFileSync(new URL('./shell.css', import.meta.url), 'utf8');
  assert.match(css, /\.sk-curtain/);
  assert.match(css, /\.sk-hero/);
  assert.match(css, /\.sk-cta/);
  assert.match(css, /\.sk-sheet/);
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /safe-area-inset-top/);
});
