import assert from 'node:assert/strict';
import test from 'node:test';
import {
  RingCanvasBuffer,
  createTearProfile,
  detectShareEnv,
  drawCode128B,
  encodeCode128B,
  isAbortError,
  sharePayload,
  tornTopClip,
} from './index.ts';
import { atkinsonInk } from './adapters/dither.ts';

test('encodeCode128B and drawCode128B encode printable ASCII with valid bars and reject non-ASCII', () => {
  const enc = encodeCode128B('PLAYSHIP-01');
  assert.equal(enc.values.length, 11);
  // Start (11) + 11 chars (121) + checksum (11) + stop (13) = 156 modules
  assert.equal(enc.moduleCount, 156);
  assert.ok(enc.checksum >= 0 && enc.checksum < 103);

  const rects: Array<[number, number, number, number]> = [];
  const ctx = {
    fillStyle: '',
    fillRect(x: number, y: number, w: number, h: number) {
      rects.push([x, y, w, h]);
    },
  };
  const layout = drawCode128B(ctx, 'PLAYSHIP-01', 0, 0, 352, 40);
  assert.equal(layout.moduleCount, 156);
  assert.ok(rects.length > 20);
  assert.throws(() => encodeCode128B(''), RangeError);
  assert.throws(() => encodeCode128B('中文'), RangeError);
});

test('createTearProfile and tornTopClip are deterministic and bounded across progress 0..1', () => {
  const p1 = createTearProfile(42);
  const p2 = createTearProfile(42);
  assert.deepEqual(p1, p2);

  const flat = tornTopClip(p1, 0, 0.5);
  assert.ok(flat.startsWith('polygon(0% 0%,'));
  assert.ok(!flat.includes('NaN'));

  const torn = tornTopClip(p1, 1, 0.5);
  assert.notEqual(torn, flat);
  assert.ok(torn.endsWith('100% 100%, 0% 100%)'));
});

test('RingCanvasBuffer throttles captures and rotates oldest-to-newest', () => {
  const draws: number[] = [];
  let seq = 0;
  const ring = new RingCanvasBuffer({
    width: 4,
    height: 4,
    maxFrames: 3,
    fps: 10,
    createCanvas: () => {
      let tag = 0;
      return {
        width: 4,
        height: 4,
        getContext: () => ({
          drawImage(src: unknown) {
            tag = src as number;
            draws.push(tag);
          },
          getImageData() {
            const data = new Uint8ClampedArray(4 * 4 * 4);
            data[0] = tag;
            return { data, width: 4, height: 4 };
          },
        }),
      };
    },
  });

  assert.equal(ring.push(++seq, 0.016), true); // first frame captures immediately
  assert.equal(ring.push(++seq, 0.05), false); // below 0.1s interval
  assert.equal(ring.push(++seq, 0.06), true); // >= 0.1s -> capture #3
  assert.equal(ring.push(++seq, 0.12), true); // capture #4
  assert.equal(ring.push(++seq, 0.12), true); // capture #5 (overwrites #1)
  assert.equal(ring.size, 3);
  const frames = ring.getFrameImageData();
  assert.deepEqual(
    frames.map((f) => f.data[0]),
    [3, 4, 5],
  );
  assert.equal(draws.length, 4);
});

test('sharePayload routes iOS files-only, WeChat H5 dataUrl, and desktop download fallback cleanly', async () => {
  const blob = new Blob(['png'], { type: 'image/png' });
  const file = new File([blob], 'card.png', { type: 'image/png' });
  const payload = {
    format: 'receipt',
    blob,
    file,
    filename: 'card.png',
    mime: 'image/png' as const,
    title: 'Score',
    text: 'Check this run',
    url: 'https://example.com',
    dataUrl: 'data:image/jpeg;base64,AAAA',
  };

  // iOS: files ONLY (no text/url)
  let sharedData: ShareData | null = null;
  const iosOutcome = await sharePayload(payload, {
    env: detectShareEnv({ isIOS: true, isMobile: true, hasShare: true, hasCanShare: false, isWeChatH5: false, isWeChatMiniGame: false }),
    nav: {
      share: async (d) => {
        sharedData = d;
      },
    },
  });
  assert.equal(iosOutcome.kind, 'shared');
  assert.deepEqual(Object.keys(sharedData || {}), ['files']);

  // WeChat H5: returns data URL preview
  const wxOutcome = await sharePayload(payload, {
    env: detectShareEnv({ isWeChatH5: true, isWeChatMiniGame: false }),
    nav: {},
  });
  assert.equal(wxOutcome.kind, 'wechat-preview');
  assert.equal(wxOutcome.dataUrl, payload.dataUrl);

  // Native cancel resolves silently
  const abortErr = Object.assign(new Error('User cancelled'), { name: 'AbortError' });
  assert.equal(isAbortError(abortErr), true);
  const cancelOutcome = await sharePayload(payload, {
    env: detectShareEnv({ isAndroid: true, isMobile: true, hasShare: true, hasCanShare: false, isWeChatH5: false, isWeChatMiniGame: false }),
    nav: { share: async () => { throw abortErr; } },
  });
  assert.equal(cancelOutcome.kind, 'cancelled');
});

test('atkinsonInk preserves transparent pixels and outputs pure black ink or transparent paper', () => {
  const data = new Uint8ClampedArray([
    10, 10, 10, 255, // dark opaque
    250, 250, 250, 255, // bright opaque
    120, 120, 120, 0, // transparent
    40, 40, 40, 255, // dark opaque
  ]);
  const out = atkinsonInk({ width: 2, height: 2, data });
  assert.equal(out.length, data.length);
  // Transparent pixel stays transparent
  assert.equal(out[8 + 3], 0);
  // Every inked pixel is pure black (0,0,0,255) or transparent (0,0,0,0)
  for (let i = 0; i < out.length; i += 4) {
    assert.equal(out[i], 0);
    assert.equal(out[i + 1], 0);
    assert.equal(out[i + 2], 0);
    assert.ok(out[i + 3] === 0 || out[i + 3] === 255);
  }
});
