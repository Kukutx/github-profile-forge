import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { inflateSync } from 'node:zlib';
import { createLaundry } from '../src/engine/pixel-plays-laundry.mjs';
import { createBalote } from '../src/engine/pixel-plays-balote.mjs';
import { encodePng } from '../src/renderers/png.ts';
import { encodeGif } from '../src/renderers/gif.ts';
import { pixelSvg } from '../src/renderers/svg.ts';
import { registry, optionsFrom } from '../src/index.ts';
test('PNG RGBA scanlines preserve exact pixel color', async () => {
  const p = await encodePng(Uint32Array.of(0xff332211, 0xff665544), 2, 1);
  assert.deepEqual([...p.slice(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  const view = new DataView(p.buffer, p.byteOffset, p.byteLength);
  let offset = 8;
  const idat: Buffer[] = [];
  while (offset < p.length) {
    const size = view.getUint32(offset),
      type = Buffer.from(p.subarray(offset + 4, offset + 8)).toString();
    if (type === 'IDAT') idat.push(Buffer.from(p.subarray(offset + 8, offset + 8 + size)));
    offset += size + 12;
  }
  assert.deepEqual([...inflateSync(Buffer.concat(idat))], [0, 17, 34, 51, 255, 68, 85, 102, 255]);
});
function decodeGif(gif: Uint8Array): { width: number; height: number; frames: Uint8Array[] } {
  const v = new DataView(gif.buffer, gif.byteOffset, gif.byteLength);
  const width = v.getUint16(6, true),
    height = v.getUint16(8, true);
  let i = 13 + 3 * (1 << ((gif[10] & 7) + 1));
  const frames: Uint8Array[] = [];
  function blocks() {
    const a: number[] = [];
    while (gif[i]) {
      const n = gif[i++];
      for (let j = 0; j < n; j++) a.push(gif[i++]);
    }
    i++;
    return a;
  }
  while (i < gif.length) {
    const tag = gif[i++];
    if (tag === 0x3b) break;
    if (tag === 0x21) {
      i++;
      blocks();
      continue;
    }
    assert.equal(tag, 0x2c);
    const w = v.getUint16(i + 4, true),
      h = v.getUint16(i + 6, true);
    assert.equal(w, width);
    assert.equal(h, height);
    const flags = gif[i + 8];
    i += 9;
    if (flags & 128) i += 3 * (1 << ((flags & 7) + 1));
    assert.equal(gif[i++], 8);
    const data = blocks();
    let bits = 0,
      acc = 0,
      offset = 0,
      prev: number[] | undefined,
      dict: number[][] = [],
      next = 258;
    const out: number[] = [];
    const reset = () => {
      dict = Array.from({ length: 256 }, (_, k) => [k]);
      next = 258;
      prev = undefined;
    };
    reset();
    while (offset < data.length || bits >= 9) {
      while (bits < 9 && offset < data.length) {
        acc |= data[offset++] << bits;
        bits += 8;
      }
      if (bits < 9) break;
      const code = acc & 511;
      acc >>>= 9;
      bits -= 9;
      if (code === 256) {
        reset();
        continue;
      }
      if (code === 257) break;
      const value = code < next ? dict[code] : code === next && prev ? [...prev, prev[0]] : undefined;
      assert.ok(value, `Invalid LZW code ${code}`);
      out.push(...value);
      if (prev) dict[next++] = [...prev, value[0]];
      prev = value;
    }
    assert.equal(out.length, width * height);
    frames.push(Uint8Array.from(out));
  }
  return { width, height, frames };
}
test('GIF round trip handles dictionary clear codes and multiple frames', () => {
  const a = Uint32Array.from(
    { length: 4096 },
    (_, i) => 0xff000000 | ((i * 29) & 255) | (((i * 17) & 255) << 8) | (((i * 5) & 255) << 16),
  );
  const b = a.slice().reverse();
  const gif = encodeGif([a, b], 64, 64);
  assert.equal(Buffer.from(gif.subarray(0, 6)).toString(), 'GIF89a');
  const decoded = decodeGif(gif);
  assert.equal(decoded.frames.length, 2);
  assert.notDeepEqual(decoded.frames[0], decoded.frames[1]);
});
test('upstream scene is deterministic, nonblank, isolated, and animated', () => {
  const a = createBalote(1),
    b = createBalote(1);
  assert.equal(a.width, 360);
  assert.equal(a.height, 280);
  a.advance(1.5);
  b.advance(1.5);
  const first = a.render();
  assert.equal(first.length, 100800);
  assert.deepEqual(first, b.render());
  assert.ok(new Set(first).size > 50);
  a.advance(0.5);
  assert.notDeepEqual(first, a.render());
  assert.deepEqual(first, b.render());
  assert.match(pixelSvg(first, a.width, a.height, 'Balote'), /shape-rendering="crispEdges"/);
});
test('Balote registry produces decodable PNG and GIF', async () => {
  const png = await registry.render('balote', { options: optionsFrom(new URLSearchParams('format=png')) });
  assert.equal(png.contentType, 'image/png');
  assert.ok(png.body instanceof Uint8Array);
  assert.equal(png.body[0], 137);
  const gif = await registry.render('balote', {
    options: optionsFrom(new URLSearchParams('format=gif&frames=2')),
  });
  assert.equal(gif.contentType, 'image/gif');
  assert.ok(gif.body instanceof Uint8Array);
  assert.equal(decodeGif(gif.body).frames.length, 2);
});
test('Laundry shares the headless renderer, remains deterministic and advances the original weather', () => {
  const a = createLaundry(2),
    b = createLaundry(2);
  a.advance(1.5);
  b.advance(1.5);
  const initial = a.render();
  assert.equal(initial.length, 100800);
  assert.deepEqual(initial, b.render());
  a.advance(30);
  const storm = a.render();
  assert.notDeepEqual(initial, storm);
  assert.ok(new Set(storm).size > 50);
  assert.deepEqual(initial, b.render());
});
test('GIF palette preserves all colors if 256 or fewer across every frame', () => {
  const a = Uint32Array.of(0xffffffff, 0xff0000ff),
    b = Uint32Array.of(0xff00ff00, 0xffff0000);
  const encoded = encodeGif([a, b], 2, 1),
    decoded = decodeGif(encoded);
  const colors = decoded.frames.map((frame) =>
    [...frame].map((i) => [...encoded.subarray(13 + i * 3, 16 + i * 3)]),
  );
  assert.deepEqual(colors, [
    [
      [255, 255, 255],
      [255, 0, 0],
    ],
    [
      [0, 255, 0],
      [0, 0, 255],
    ],
  ]);
});
test('dark SVG preserves real white scene pixels and omits the dark background', () => {
  const result = pixelSvg(Uint32Array.of(0xff17110d, 0xffffffff), 2, 1, 'test', true);
  assert.match(result, /<path fill="#ffffff"/);
  assert.doesNotMatch(result, /<path fill="#0d1117"/);
});
test('Balote light default raster is pixel-identical to the v0.1.0 built preview', () => {
  const scene = createBalote(1);
  scene.advance(1.5);
  const p = scene.render(),
    rgba = Buffer.alloc(p.length * 4);
  for (let i = 0; i < p.length; i++) rgba.writeUInt32LE(p[i], i * 4);
  assert.equal(
    createHash('sha256').update(rgba).digest('hex'),
    '18c156bf9b04840dd0ea6602fae2b3afdc2a08aae226cbf5afca895cc1c0d265',
  );
});

test('fixed simulation time is invariant to sampling frequency and fractional chunking', () => {
  for (const factory of [createBalote, createLaundry]) {
    const a = factory(42),
      b = factory(42);
    a.advance(4.5);
    for (let i = 0; i < 36; i++) {
      b.advance(0.125);
      if (i % 3 === 0) b.render();
    }
    assert.deepEqual(a.render(), b.render());
    const prior = b.render();
    b.advance(0);
    assert.deepEqual(prior, b.render());
  }
});
test('GIF supports cumulative timing, bounded high-color histograms, and explicit opacity', () => {
  const noisy = Uint32Array.from({ length: 65536 }, (_, i) => (0xff000000 | ((i * 2654435761) >>> 8)) >>> 0);
  const bytes = encodeGif([noisy, noisy], 256, 256, [12, 13]);
  assert.equal(decodeGif(bytes).frames.length, 2);
  assert.throws(() => encodeGif([Uint32Array.of(0x00112233)], 1, 1), /opaque background/);
  assert.throws(() => encodeGif([Uint32Array.of(0xffffffff)], 1, 1, [1, 2]), /frame delay/);
});
test('raster adapter composites partial alpha consistently and SVG preserves direct alpha', async () => {
  const { compositeOpaque } = await import('../src/renderers/pixels.ts');
  assert.equal(compositeOpaque(0x800000ff, 0xffffffff), 0xff7f7fff);
  assert.equal(compositeOpaque(0, 0xff17110d), 0xff17110d);
  const svg = pixelSvg(Uint32Array.of(0x800000ff, 0), 2, 1, 'alpha');
  assert.match(svg, /fill-opacity="0\.501961"/);
  assert.doesNotMatch(svg, /<path fill="#000000"/);
});

test('new theme is consumed by pixel SVG through the common palette', () => {
  const svg = pixelSvg(Uint32Array.of(0xff40342e, 0xffffffff), 2, 1, 'nord', 'nord');
  assert.match(svg, /fill="#2e3440"/);
  assert.match(svg, /<path fill="#ffffff"/);
});
