import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyViewport,
  computeAdaptiveFrame,
  hitTargetFloorPx,
  MIN_COARSE_HIT_TARGET_PX,
  MIN_FINE_HIT_TARGET_PX,
  type AdaptiveFrame,
  type PointerKind,
  type SubjectBounds,
  type ViewportClass,
} from './adaptiveViewport.ts';

function viewport(width: number, height: number, pointer?: PointerKind) {
  return { width, height, pointer: pointer || 'unknown' } as const;
}

function projectedBounds(frame: AdaptiveFrame, subject: SubjectBounds) {
  const x = typeof subject.x === 'number' ? subject.x : 0;
  const y = typeof subject.y === 'number' ? subject.y : 0;
  return {
    x0: x * frame.scale + frame.offsetX,
    y0: y * frame.scale + frame.offsetY,
    x1: (x + subject.width) * frame.scale + frame.offsetX,
    y1: (y + subject.height) * frame.scale + frame.offsetY,
  };
}

function assertInsideSafeRect(frame: AdaptiveFrame, subject: SubjectBounds): void {
  const p = projectedBounds(frame, subject);
  const epsilon = 0.011;
  assert.equal(frame.clipped, false);
  assert.ok(p.x0 >= frame.safeRect.x - epsilon, `left clip: ${p.x0} < ${frame.safeRect.x}`);
  assert.ok(p.y0 >= frame.safeRect.y - epsilon, `top clip: ${p.y0} < ${frame.safeRect.y}`);
  assert.ok(p.x1 <= frame.safeRect.x + frame.safeRect.width + epsilon, `right clip: ${p.x1}`);
  assert.ok(p.y1 <= frame.safeRect.y + frame.safeRect.height + epsilon, `bottom clip: ${p.y1}`);
}

test('classifyViewport identifies all seven canonical viewport classes', () => {
  const cases: Array<[ViewportClass, number, number, PointerKind]> = [
    ['phone-compact', 375, 667, 'coarse'],
    ['phone-tall', 390, 844, 'coarse'],
    ['tablet-portrait', 768, 1024, 'coarse'],
    ['small-window', 768, 560, 'fine'],
    ['laptop', 1440, 900, 'fine'],
    ['desktop-wide', 1920, 1080, 'fine'],
    ['mobile-landscape', 844, 390, 'coarse'],
  ];
  for (const [expected, width, height, pointer] of cases) {
    assert.equal(classifyViewport({ width, height, pointer }), expected);
  }
});

test('classifyViewport accepts the documented canonical boundary examples', () => {
  const cases: Array<[ViewportClass, number, number]> = [
    ['phone-compact', 360, 640],
    ['phone-compact', 390, 700],
    ['phone-tall', 375, 780],
    ['phone-tall', 430, 932],
    ['tablet-portrait', 744, 1024],
    ['tablet-portrait', 834, 1194],
    ['small-window', 480, 450],
    ['small-window', 820, 680],
    ['laptop', 1280, 700],
    ['laptop', 1440, 900],
    ['desktop-wide', 1600, 900],
    ['desktop-wide', 2560, 1440],
    ['mobile-landscape', 667, 360],
    ['mobile-landscape', 932, 430],
  ];
  for (const [expected, width, height] of cases) {
    assert.equal(classifyViewport(viewport(width, height)), expected, `${width}x${height}`);
  }
});

test('classifyViewport is dimension-led when pointer coarseness is absent or misleading', () => {
  assert.equal(classifyViewport(viewport(390, 844)), 'phone-tall');
  assert.equal(classifyViewport(viewport(1440, 900)), 'laptop');
  assert.equal(classifyViewport({ width: 390, height: 844, pointer: 'fine' }), 'phone-tall');
});

test('computeAdaptiveFrame frames all seven canonical classes without clipping', () => {
  const cases: Array<[ViewportClass, number, number, PointerKind]> = [
    ['phone-compact', 375, 667, 'coarse'],
    ['phone-tall', 390, 844, 'coarse'],
    ['tablet-portrait', 768, 1024, 'coarse'],
    ['small-window', 768, 560, 'fine'],
    ['laptop', 1440, 900, 'fine'],
    ['desktop-wide', 1920, 1080, 'fine'],
    ['mobile-landscape', 844, 390, 'coarse'],
  ];
  const subject = { width: 16, height: 9 };
  for (const [expected, width, height, pointer] of cases) {
    const frame = computeAdaptiveFrame({ width, height, pointer }, subject);
    assert.equal(frame.deviceClass, expected);
    assertInsideSafeRect(frame, subject);
    assert.ok(Math.max(frame.occupancyW, frame.occupancyH) >= 0.7, `${expected} became a postage stamp`);
    assert.ok(frame.occupancyW <= 0.945 && frame.occupancyH <= 0.945, `${expected} lost breathing room`);
  }
});

test('mandatory QA matrix viewports have zero clipping and healthy dominant fill', () => {
  const cases: Array<[ViewportClass, number, number, PointerKind]> = [
    ['phone-compact', 375, 667, 'coarse'],
    ['phone-tall', 390, 844, 'coarse'],
    ['small-window', 768, 560, 'fine'],
    ['laptop', 1440, 900, 'fine'],
  ];
  const subject = { width: 120, height: 70 };
  for (const [expected, width, height, pointer] of cases) {
    const frame = computeAdaptiveFrame({ width, height, pointer }, subject);
    assert.equal(frame.deviceClass, expected);
    assertInsideSafeRect(frame, subject);
    assert.ok(Math.max(frame.occupancyW, frame.occupancyH) >= 0.75, `${width}x${height} under-filled`);
  }
});

test('safeRect reserves safe-area insets and the measured WeChat capsule plus 8px', () => {
  const frame = computeAdaptiveFrame(
    {
      width: 390,
      height: 844,
      pointer: 'coarse',
      safeTop: 44,
      safeBottom: 34,
      safeLeft: 10,
      safeRight: 12,
      capsuleBottom: 80,
      capsuleLeft: 293,
    },
    { width: 100, height: 50 },
  );
  assert.deepEqual(frame.safeRect, { x: 10, y: 88, width: 368, height: 722 });
  const p = projectedBounds(frame, { width: 100, height: 50 });
  assert.ok(p.y0 >= 88);
});

test('capsule clearance is explicit and tunable without changing outer safe insets', () => {
  const metrics = { width: 390, height: 844, safeTop: 44, safeBottom: 34, capsuleBottom: 80 };
  const zero = computeAdaptiveFrame(metrics, { width: 10, height: 10 }, { capsuleClearance: 0 });
  const twelve = computeAdaptiveFrame(metrics, { width: 10, height: 10 }, { capsuleClearance: 12 });
  assert.equal(zero.safeRect.y, 80);
  assert.equal(twelve.safeRect.y, 92);
  assert.equal(zero.safeRect.height, 730);
  assert.equal(twelve.safeRect.height, 718);
});

test('portrait phone wide subjects use high width occupancy without edge-to-edge contact', () => {
  const subject = { width: 100, height: 50 };
  const frame = computeAdaptiveFrame(viewport(390, 844, 'coarse'), subject);
  assertInsideSafeRect(frame, subject);
  assert.ok(frame.occupancyW >= 0.88 && frame.occupancyW <= 0.94, `occupancyW=${frame.occupancyW}`);
  const p = projectedBounds(frame, subject);
  assert.ok(p.x0 > 10 && p.x1 < 379);
});

test('portrait phone tall subjects keep calm vertical occupancy in the 68–78% band', () => {
  const subject = { width: 50, height: 100 };
  const frame = computeAdaptiveFrame(viewport(390, 844, 'coarse'), subject);
  assertInsideSafeRect(frame, subject);
  assert.ok(frame.occupancyH >= 0.68 && frame.occupancyH <= 0.78, `occupancyH=${frame.occupancyH}`);
  assert.ok(frame.occupancyW < 0.9, `occupancyW=${frame.occupancyW}`);
});

test('small windows use height efficiently so controls do not clip', () => {
  const subject = { width: 4, height: 3 };
  const frame = computeAdaptiveFrame(viewport(768, 560, 'fine'), subject);
  assertInsideSafeRect(frame, subject);
  assert.ok(frame.occupancyH >= 0.86 && frame.occupancyH <= 0.94, `occupancyH=${frame.occupancyH}`);
  assert.ok(frame.occupancyW >= 0.84, `occupancyW=${frame.occupancyW}`);
});

test('wide desktops keep the dominant fitted dimension inside the 78–86% height band', () => {
  const subject = { width: 16, height: 9 };
  const frame = computeAdaptiveFrame(viewport(1920, 1080, 'fine'), subject);
  assertInsideSafeRect(frame, subject);
  assert.ok(frame.occupancyH >= 0.78 && frame.occupancyH <= 0.86, `occupancyH=${frame.occupancyH}`);
  assert.ok(frame.occupancyW <= 0.8, `occupancyW=${frame.occupancyW}`);
});

test('ultrawide viewports cap horizontal visual spread instead of inflating wall-to-wall', () => {
  const subject = { width: 16, height: 9 };
  const frame = computeAdaptiveFrame(viewport(2560, 1080, 'fine'), subject);
  assertInsideSafeRect(frame, subject);
  assert.ok(frame.occupancyH >= 0.78 && frame.occupancyH <= 0.86, `occupancyH=${frame.occupancyH}`);
  assert.ok(frame.occupancyW >= 0.56 && frame.occupancyW <= 0.72, `occupancyW=${frame.occupancyW}`);
});

test('mobile landscape preserves short-height usability with high vertical occupancy', () => {
  const subject = { width: 16, height: 9 };
  const frame = computeAdaptiveFrame(viewport(844, 390, 'coarse'), subject);
  assert.equal(frame.deviceClass, 'mobile-landscape');
  assertInsideSafeRect(frame, subject);
  assert.ok(frame.occupancyH >= 0.86 && frame.occupancyH <= 0.94, `occupancyH=${frame.occupancyH}`);
});

test('padding shrinks the usable frame while preserving the outer safeRect contract', () => {
  const subject = { width: 100, height: 50 };
  const plain = computeAdaptiveFrame(viewport(400, 400, 'fine'), subject);
  const padded = computeAdaptiveFrame(viewport(400, 400, 'fine'), subject, { paddingX: 20, paddingY: 10 });
  assert.deepEqual(padded.safeRect, plain.safeRect);
  assert.ok(padded.scale < plain.scale);
  const p = projectedBounds(padded, subject);
  assert.ok(p.x0 >= 20 && p.x1 <= 380);
  assert.ok(p.y0 >= 10 && p.y1 <= 390);
});

test('alignment factors map start and end edges exactly', () => {
  const subject = { width: 100, height: 50 };
  const frame = computeAdaptiveFrame(viewport(500, 500, 'fine'), subject, { alignX: 'start', alignY: 'end' });
  const p = projectedBounds(frame, subject);
  assert.ok(Math.abs(p.x0 - 0) < 0.011);
  assert.ok(Math.abs(p.y1 - 500) < 0.011);
});

test('nonzero subject origins use the documented world-to-screen affine mapping', () => {
  const subject = { x: 20, y: 30, width: 100, height: 50 };
  const frame = computeAdaptiveFrame(viewport(500, 500, 'fine'), subject);
  const p = projectedBounds(frame, subject);
  assert.ok(Math.abs((p.x0 + p.x1) / 2 - 250) < 0.011);
  assert.ok(Math.abs((p.y0 + p.y1) / 2 - 250) < 0.011);
  assert.ok(Math.abs(p.x0 - 15) < 0.011);
  assert.ok(Math.abs(p.y0 - 132.5) < 0.011);
});

test('maxScale caps visual scale on large desktops without causing clipping', () => {
  const subject = { width: 16, height: 9 };
  const frame = computeAdaptiveFrame(viewport(1920, 1080, 'fine'), subject, { maxScale: 50 });
  assert.equal(frame.scale, 50);
  assertInsideSafeRect(frame, subject);
  assert.ok(frame.occupancyW < 0.5);
});

test('target occupancy overrides are honored for game-specific composition', () => {
  const subject = { width: 100, height: 50 };
  const frame = computeAdaptiveFrame(viewport(400, 400, 'fine'), subject, {
    targetOccupancyW: 0.5,
    targetOccupancyH: 0.5,
  });
  assert.equal(frame.scale, 2);
  assert.equal(frame.occupancyW, 0.5);
  assertInsideSafeRect(frame, subject);
});

test('live viewport resize is monotonic and never reintroduces clipping', () => {
  const subject = { width: 16, height: 9 };
  let previous = 0;
  for (let width = 320; width <= 2600; width += 20) {
    const frame = computeAdaptiveFrame(viewport(width, 800, 'fine'), subject);
    assertInsideSafeRect(frame, subject);
    assert.ok(frame.scale + 1e-9 >= previous, `scale shrank at width ${width}: ${previous} -> ${frame.scale}`);
    previous = Math.max(previous, frame.scale);
  }
  previous = 0;
  for (let height = 360; height <= 1440; height += 20) {
    const frame = computeAdaptiveFrame(viewport(900, height, 'fine'), subject);
    assertInsideSafeRect(frame, subject);
    assert.ok(frame.scale + 1e-9 >= previous, `scale shrank at height ${height}: ${previous} -> ${frame.scale}`);
    previous = Math.max(previous, frame.scale);
  }
});

test('orientation and window-shape transitions stay inside the safe frame', () => {
  const subject = { width: 16, height: 9 };
  const sequence: Array<[number, number, PointerKind]> = [
    [390, 844, 'coarse'],
    [844, 390, 'coarse'],
    [768, 560, 'fine'],
    [1440, 900, 'fine'],
  ];
  for (const [width, height, pointer] of sequence) {
    assertInsideSafeRect(computeAdaptiveFrame({ width, height, pointer }, subject), subject);
  }
});

test('degenerate subjects or consumed safe areas report clipped instead of throwing', () => {
  const badSubject = computeAdaptiveFrame(viewport(390, 844, 'coarse'), { width: 0, height: 50 });
  assert.equal(badSubject.scale, 0);
  assert.equal(badSubject.clipped, true);
  const consumed = computeAdaptiveFrame(
    { width: 390, height: 844, safeTop: 800, safeBottom: 100, pointer: 'coarse' },
    { width: 10, height: 10 },
  );
  assert.equal(consumed.scale, 0);
  assert.equal(consumed.clipped, true);
});

test('hit target floors are 48px on coarse input and 36px on fine input', () => {
  assert.equal(MIN_COARSE_HIT_TARGET_PX, 48);
  assert.equal(MIN_FINE_HIT_TARGET_PX, 36);
  assert.equal(hitTargetFloorPx('coarse'), 48);
  assert.equal(hitTargetFloorPx('fine'), 36);
  assert.equal(hitTargetFloorPx('unknown'), 48);
});
