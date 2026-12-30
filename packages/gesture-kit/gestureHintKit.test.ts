import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyDeviceFormFactor,
  deriveGestureEnvironment,
  getHintScene,
  resolveForcedHintFromUrl,
  resolveGestureModality,
  type GestureEnvironmentSnapshot,
  type GestureModality,
} from './gestureHintKit.ts';

function env(partial: Partial<GestureEnvironmentSnapshot>): GestureEnvironmentSnapshot {
  return {
    width: 390,
    height: 844,
    pointer: 'coarse',
    touchPoints: 5,
    formFactor: 'phone',
    gyroSupported: true,
    gyroPermission: 'granted',
    gyroEnabled: false,
    ...partial,
  };
}

test('classifies phone, tablet and desktop from device + viewport signals', () => {
  assert.equal(
    classifyDeviceFormFactor({ width: 390, height: 844, pointer: 'coarse', touchPoints: 5, mobileHint: true }),
    'phone'
  );
  assert.equal(
    classifyDeviceFormFactor({ width: 844, height: 390, pointer: 'coarse', touchPoints: 5, mobileHint: true }),
    'phone'
  );
  assert.equal(
    classifyDeviceFormFactor({ width: 768, height: 1024, pointer: 'coarse', touchPoints: 5, mobileHint: true }),
    'tablet'
  );
  assert.equal(
    classifyDeviceFormFactor({ width: 1024, height: 768, pointer: 'coarse', touchPoints: 5, mobileHint: true }),
    'tablet'
  );
  assert.equal(
    classifyDeviceFormFactor({ width: 1440, height: 900, pointer: 'fine', touchPoints: 0, mobileHint: false }),
    'desktop'
  );
  // A narrow desktop window with a mouse is still a desktop, not a phone.
  assert.equal(
    classifyDeviceFormFactor({ width: 390, height: 844, pointer: 'fine', touchPoints: 0, mobileHint: false }),
    'desktop'
  );
  assert.equal(
    classifyDeviceFormFactor({ width: 800, height: 600, pointer: 'fine', touchPoints: 0 }),
    'desktop'
  );
});

test('resolves modality: gyro wins when enabled, touch when off/denied, pointer on desktop', () => {
  assert.equal(
    resolveGestureModality(env({ gyroEnabled: true, gyroSupported: true, gyroPermission: 'granted' })),
    'gyro'
  );
  // Freshly enabled host mode still reports gyro while permission probe is settling.
  assert.equal(
    resolveGestureModality(env({ gyroEnabled: true, gyroSupported: true, gyroPermission: 'prompt' })),
    'gyro'
  );
  assert.equal(resolveGestureModality(env({ gyroEnabled: false })), 'touch');
  assert.equal(
    resolveGestureModality(env({ gyroEnabled: true, gyroSupported: true, gyroPermission: 'denied' })),
    'touch'
  );
  assert.equal(
    resolveGestureModality(
      env({
        gyroEnabled: false,
        gyroSupported: false,
        gyroPermission: 'unsupported',
        pointer: 'fine',
        touchPoints: 0,
        formFactor: 'desktop',
      })
    ),
    'pointer'
  );
  assert.equal(
    resolveGestureModality(
      env({
        gyroEnabled: false,
        gyroSupported: false,
        gyroPermission: 'unsupported',
        pointer: 'coarse',
        touchPoints: 0,
        formFactor: 'desktop',
      })
    ),
    'touch'
  );
});

test('deriveGestureEnvironment normalizes unsupported sensors and disabled gyro', () => {
  const unsupported = deriveGestureEnvironment({
    width: 390,
    height: 844,
    pointer: 'coarse',
    touchPoints: 5,
    mobileHint: true,
    gyroSupported: false,
    gyroPermission: 'granted',
    gyroEnabled: true,
  });
  assert.equal(unsupported.formFactor, 'phone');
  assert.equal(unsupported.gyroSupported, false);
  assert.equal(unsupported.gyroPermission, 'unsupported');
  assert.equal(unsupported.gyroEnabled, false);
  assert.equal(resolveGestureModality(unsupported), 'touch');
});

test('every stage x modality scene is distinct and gyro scenes never show pointer tracks', () => {
  const stages = ['drag', 'flip'] as const;
  const modalities: GestureModality[] = ['gyro', 'touch', 'pointer'];
  const keys = new Set<string>();
  const svgs = new Set<string>();

  for (const stage of stages) {
    for (const modality of modalities) {
      const scene = getHintScene(stage, modality);
      assert.equal(scene.stage, stage);
      assert.equal(scene.modality, modality);
      assert.equal(scene.key, `${stage}:${modality}`);
      assert.ok(!keys.has(scene.key));
      assert.ok(!svgs.has(scene.svg));
      keys.add(scene.key);
      svgs.add(scene.svg);
      assert.ok(scene.svg.includes(`data-scene="${stage}-${modality}"`));
    }
  }

  const dragGyro = getHintScene('drag', 'gyro').svg;
  assert.ok(dragGyro.includes('gesture-actor-rock'));
  assert.ok(!dragGyro.includes('gesture-actor-drag'));
  assert.ok(!dragGyro.includes('gesture-track'));

  const flipGyro = getHintScene('flip', 'gyro').svg;
  assert.ok(flipGyro.includes('gesture-actor-phone-flick'));
  assert.ok(flipGyro.includes('gesture-gyro-shake'));
  assert.ok(!flipGyro.includes('gesture-flip-pointer'));

  const dragTouch = getHintScene('drag', 'touch').svg;
  assert.ok(dragTouch.includes('gesture-actor-drag'));
  assert.ok(dragTouch.includes('gesture-touch-pulse'));

  const dragPointer = getHintScene('drag', 'pointer').svg;
  assert.ok(dragPointer.includes('gesture-actor-drag'));
  assert.ok(!dragPointer.includes('gesture-touch-pulse'));
});

test('forced hint query parsing is strict and forgiving on case', () => {
  assert.equal(resolveForcedHintFromUrl('?hint=drag'), 'drag');
  assert.equal(resolveForcedHintFromUrl('?foo=1&hint=FLIP'), 'flip');
  assert.equal(resolveForcedHintFromUrl('?hint=tap'), null);
  assert.equal(resolveForcedHintFromUrl(''), null);
});
