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
import { definePixelComponent } from '../src/engine/pixel-component.ts';
import { componentOptions } from '../src/core/options.ts';
import { dissolve, loopFrames, wayBack } from '../src/renderers/loop.ts';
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
/**
 * Decode a GIF the way a browser shows it: each of `frames` is the whole screen as palette indices, -1
 * where nothing is drawn, and `left` is what the last one leaves behind. `stored` holds the size of each
 * frame's own rectangle.
 */
function decodeGif(gif: Uint8Array): {
  width: number;
  height: number;
  frames: Int16Array[];
  left: Int16Array;
  stored: number[];
  palette: Uint8Array;
} {
  const v = new DataView(gif.buffer, gif.byteOffset, gif.byteLength);
  const width = v.getUint16(6, true),
    height = v.getUint16(8, true),
    start = 13 + 3 * (1 << ((gif[10] & 7) + 1)),
    palette = gif.subarray(13, start);
  let i = start,
    control = 0,
    transparentIndex = 0;
  const frames: Int16Array[] = [],
    stored: number[] = [],
    screen = new Int16Array(width * height).fill(-1);
  function blocks() {
    const a: number[] = [];
    while (gif[i]) {
      const n = gif[i++];
      for (let j = 0; j < n; j++) a.push(gif[i++]);
    }
    i++;
    return a;
  }
  while (true) {
    const tag = gif[i++];
    if (tag === 0x3b) break;
    if (tag === 0x21) {
      const label = gif[i++],
        data = blocks();
      if (label === 0xf9) {
        control = data[0];
        transparentIndex = data[3];
      }
      continue;
    }
    assert.equal(tag, 0x2c);
    const [left, top, w, h] = [0, 2, 4, 6].map((offset) => v.getUint16(i + offset, true));
    assert.ok(w > 0 && h > 0 && left + w <= width && top + h <= height, 'Frame outside the screen');
    assert.equal(gif[i + 8], 0);
    i += 9;
    assert.equal(gif[i++], 8);
    const data = blocks();
    let bits = 0,
      acc = 0,
      offset = 0,
      size = 9,
      ended = false,
      prev: number[] | undefined,
      dict: number[][] = [];
    const out: number[] = [];
    const reset = () => {
      dict = Array.from({ length: 258 }, (_, k) => [k]);
      size = 9;
      prev = undefined;
    };
    reset();
    while (!ended) {
      while (bits < size) {
        assert.ok(offset < data.length, 'Image data ends without an end code');
        acc |= data[offset++] << bits;
        bits += 8;
      }
      const code = acc & ((1 << size) - 1);
      acc >>>= size;
      bits -= size;
      if (code === 256) {
        reset();
        continue;
      }
      if (code === 257) {
        ended = true;
        continue;
      }
      const value =
        code < dict.length ? dict[code] : code === dict.length && prev ? [...prev, prev[0]] : undefined;
      assert.ok(value, `Invalid LZW code ${code}`);
      for (const k of value) out.push(k);
      if (prev && dict.length < 4096) dict.push([...prev, value[0]]);
      if (dict.length === 1 << size && size < 12) size++;
      prev = value;
    }
    assert.equal(offset, data.length);
    assert.equal(out.length, w * h);
    const place = (k: number) => (top + Math.floor(k / w)) * width + left + (k % w);
    out.forEach((value, k) => {
      if (!(control & 1) || value !== transparentIndex) screen[place(k)] = value;
    });
    frames.push(screen.slice());
    stored.push(w * h);
    if (control >> 2 === 2) for (let k = 0; k < out.length; k++) screen[place(k)] = -1;
  }
  assert.equal(i, gif.length);
  return { width, height, frames, left: screen, stored, palette };
}
/** The colors a decoded frame shows, in the form `encodeGif` takes. */
function shown({ frames, palette }: ReturnType<typeof decodeGif>, frame: number): Uint32Array {
  return Uint32Array.from(frames[frame], (k) =>
    k < 0 ? 0 : (0xff000000 | palette[k * 3] | (palette[k * 3 + 1] << 8) | (palette[k * 3 + 2] << 16)) >>> 0,
  );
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
test('GIF frames decode to exactly the pixels they were made from', () => {
  const colors = Array.from({ length: 254 }, (_, i) => (0xff000000 | (i * 0x010203)) >>> 0);
  let seed = 7;
  const random = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed / 2 ** 32) * n);
  };
  for (const transparent of [false, true])
    for (const [width, height, used, changes] of [
      [1, 1, 1, 1],
      [1, 9, 3, 2],
      [7, 5, 2, 0],
      [16, 16, 254, 40],
      // Noise fills the table of 4,096 codes several times; one color and few colors give long codes.
      [160, 120, 254, 19200],
      [200, 150, 1, 0],
      [200, 150, 3, 500],
    ]) {
      const pick = () => (transparent && !random(4) ? 0 : colors[random(used)]);
      const frames = [Uint32Array.from({ length: width * height }, pick)];
      while (frames.length < 6) {
        const frame = frames[frames.length - 1].slice();
        for (let k = 0; k < changes; k++) frame[random(frame.length)] = pick();
        frames.push(frame);
      }
      const decoded = decodeGif(encodeGif(frames, width, height, 10, { transparent }));
      assert.equal(decoded.frames.length, frames.length);
      frames.forEach((frame, k) => {
        assert.deepEqual(
          shown(decoded, k),
          frame,
          `${width}x${height}, transparent ${transparent}, frame ${k}`,
        );
      });
    }
});
test('LZW codes widen in step with the decoder at every image length', () => {
  // No two neighbors occur twice (a de Bruijn sequence), so every pixel is one code and one table entry.
  const sequence: number[] = [];
  for (let a = 0; a < 128; a++) {
    sequence.push(a);
    for (let b = a + 1; b < 128; b++) sequence.push(a, b);
  }
  const color = (k: number) => (0xff000000 | (k * 0x010101)) >>> 0;
  // The codes reach 10, 11 and 12 bits after 255, 767 and 1,791 pixels; the table is full after 3,839.
  // In the third table no padding follows the end code at 767, which would hide a wrong width.
  for (const around of [255, 767, 1791, 3839, 2 * 3839 + 767])
    for (let length = around - 3; length <= around + 3; length++) {
      const frame = Uint32Array.from(sequence.slice(0, length), color);
      assert.deepEqual(shown(decodeGif(encodeGif([frame], length, 1)), 0), frame, `${length} pixels`);
    }
});
test('an opaque GIF stays opaque and exact up to its color limit, and close beyond it', () => {
  const picture = (colors: number) =>
    Uint32Array.from({ length: 512 }, (_, i) => (0xff000000 | (i % colors) | ((i % colors) << 16)) >>> 0);
  // A single frame can use all 256 colors; several frames keep one slot for "unchanged".
  for (const [colors, frames, exact] of [
    [256, 1, true],
    [255, 3, true],
    [256, 3, false],
    [400, 3, false],
  ] as const) {
    const source = Array.from({ length: frames }, (_, f) => {
      const p = picture(colors);
      return Uint32Array.from(p, (_, i) => p[(i + f * 7) % p.length]);
    });
    const decoded = decodeGif(encodeGif(source, 32, 16));
    source.forEach((frame, k) => {
      const seen = shown(decoded, k);
      if (exact) assert.deepEqual(seen, frame, `${colors} colors, frame ${k}`);
      seen.forEach((pixel, i) => {
        assert.equal(pixel >>> 24, 255, `${colors} colors, frame ${k}: a hole at ${i}`);
        assert.ok(
          Math.abs((pixel & 255) - (frame[i] & 255)) <= 4,
          `${colors} colors, frame ${k}, pixel ${i}`,
        );
      });
    });
  }
});
test('a pixel that is not opaque is refused in whichever frame it is', () => {
  for (const at of [0, 1, 2])
    for (const transparent of [false, true]) {
      const frames = [0, 1, 2].map((k) => Uint32Array.of(0xff000000, k === at ? 0x80ffffff : 0xffffffff));
      assert.throws(() => encodeGif(frames, 2, 1, 10, { transparent }), /must be opaque/, `frame ${at}`);
    }
});
test('the color on screen for the longest stays exact in a GIF of many colors', () => {
  // 400 colors share 254 slots, so most are averaged with a neighbor; only the most frequent is kept as it is.
  const crowd = (k: number) =>
    (0xff000000 | (40 + (k % 20) * 8) | ((40 + Math.floor(k / 20) * 8) << 8)) >>> 0;
  for (const main of [
    0xff000000 | 123 | (125 << 8),
    0xff000000 | 85 | (91 << 8),
    0xff000000 | 187 | (61 << 8),
  ]) {
    const frame = (color: number) =>
      Uint32Array.from({ length: 430 }, (_, i) => (i < 30 ? color : crowd(i - 30)));
    // `main` is there for nine frames of twelve; others then fill the same pixels, one frame each.
    const frames = [
      ...Array.from({ length: 9 }, () => frame(main >>> 0)),
      ...[0, 1, 0].map((k) => frame(crowd(k))),
    ];
    assert.equal(shown(decodeGif(encodeGif(frames, 430, 1)), 0)[0], main >>> 0);
  }
});
test('a GIF frame stores only what changed, and a still frame next to nothing', () => {
  const base = new Uint32Array(100 * 80).fill(0xff336699),
    moved = base.slice();
  moved[20 * 100 + 30] = moved[24 * 100 + 33] = 0xffffffff;
  const { stored } = decodeGif(encodeGif([base, base, moved, base], 100, 80));
  assert.deepEqual(stored, [8000, 1, 20, 20]);
});
test('a transparent GIF erases what moved away, also when it starts again', () => {
  const at = (x: number) => Uint32Array.from({ length: 40 }, (_, i) => (i === x || i === 0 ? 0xff0000ff : 0));
  const frames = [at(5), at(9), at(9), at(30)],
    gif = encodeGif(frames, 40, 1, 10, { transparent: true }),
    decoded = decodeGif(gif);
  for (const [k, frame] of frames.entries()) assert.deepEqual(shown(decoded, k), frame);
  // A viewer may draw the first frame of the next round over what the last one leaves behind.
  frames[0].forEach((pixel, i) => {
    if (!pixel) assert.equal(decoded.left[i], -1, `pixel ${i}`);
  });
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
test('GIF palette keeps few colors exactly as they are across every frame', () => {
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
  assert.throws(() => encodeGif([Uint32Array.of(0x00112233)], 1, 1), /must be opaque/);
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

const changedPixels = (a: ArrayLike<number>, b: ArrayLike<number>) => {
  let n = 0;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) n++;
  return n;
};
test('a dissolve moves from one frame to the next in even steps, without new colors', () => {
  const from = new Uint32Array(16 * 16).fill(1),
    next = new Uint32Array(16 * 16).fill(2);
  let before: Uint32Array = from;
  for (const share of [0, 1 / 64, 0.25, 0.5, 0.75, 1]) {
    const mixed = dissolve(from, next, 16, share);
    assert.equal(changedPixels(from, mixed), share * 256, `share ${share}`);
    // A pixel that has changed over stays changed.
    assert.ok(mixed.every((c, i) => (c === 1 || c === 2) && c >= before[i]));
    before = mixed;
  }
  // Half of the pixels are a checkerboard, not a block.
  assert.deepEqual([...dissolve(from, next, 16, 0.5).slice(0, 4)], [2, 1, 2, 1]);
  assert.ok(from.every((c) => c === 1));
  assert.throws(() => dissolve(from, new Uint32Array(1), 16, 0.5), /differ in size/);
});
test('the way back to the start takes a quarter of the clip, a second at most, and no more than has run', () => {
  assert.equal(loopFrames(32, 8, 1.5), 8);
  assert.equal(loopFrames(48, 4, 9), 4);
  assert.equal(loopFrames(48, 12, 0.5), 6);
  assert.equal(loopFrames(2, 8, 1.5), 1);
  assert.equal(loopFrames(32, 8, 0), 0);
});
test('the way back changes over in even steps and starts after a cut in the scene itself', () => {
  const frame = (value: number) => new Uint32Array(64).fill(value);
  const share = (f: Uint32Array, value: number) => f.filter((c) => c === value).length / 64;
  // The end shows 1; the frames before the start show 2, like the start.
  const even = wayBack([1, 1, 1].map(frame), [2, 2, 2].map(frame), frame(2), 8);
  assert.deepEqual(
    even.map((f) => share(f, 2)),
    [0.25, 0.5, 0.75],
  );
  // The first two frames before the start belong to another moment, 9, which is never shown: every
  // pixel changes at that cut, and only half of them between the end and the start.
  const half = Uint32Array.from({ length: 64 }, (_, i) => (i < 32 ? 1 : 2));
  const cut = wayBack([half, half, half, half], [9, 9, 2, 2].map(frame), frame(2), 8);
  assert.ok(cut.every((f) => share(f, 9) === 0));
  assert.deepEqual(cut.slice(0, 2), [half, half]);
  assert.ok(share(cut[2], 2) > 0.5 && share(cut[3], 2) > share(cut[2], 2) && share(cut[3], 2) < 1);
  assert.deepEqual(wayBack([], [], frame(1), 8), []);
  assert.throws(() => wayBack([frame(1)], [], frame(1), 8), /differ in length/);
});
test('the default GIF of every pixel scene loops without a jump', async () => {
  const scenes = registry.list().filter((c) => c.category === 'pixel');
  assert.ok(scenes.length >= 2);
  for (const { id } of scenes) {
    const clip = async (query: string) => {
      const { body } = await registry.render(id, {
        options: registry.options(id, new URLSearchParams(`format=gif&${query}`)),
      });
      assert.ok(body.length < 150_000, `${id}: a README image of ${body.length} bytes is too heavy`);
      const { frames } = decodeGif(body as Uint8Array);
      const steps = frames.slice(1).map((f, i) => changedPixels(frames[i], f));
      return { seam: changedPixels(frames.at(-1)!, frames[0]), largest: Math.max(...steps) };
    };
    const cut = await clip('loop=false'),
      loop = await clip('');
    assert.ok(cut.seam > cut.largest, `${id}: the plain clip jumps, so this test can tell`);
    assert.ok(loop.seam <= loop.largest, `${id}: ${loop.seam} pixels change at the seam`);
    assert.ok(loop.largest < cut.seam / 1.5, `${id}: the dissolve itself does not jump`);
  }
});
test('a loop survives a transparent dark background and a scene that cuts just before the clip', async () => {
  const clip = async (query: string) => {
    const options = registry.options('laundry', new URLSearchParams(`format=gif&${query}`));
    const { frames } = decodeGif((await registry.render('laundry', { options })).body as Uint8Array);
    const steps = frames.map((f, i) => changedPixels(f, frames[(i + 1) % frames.length]));
    return Math.max(...steps);
  };
  // At 30 seconds the storm has just given way to the next morning.
  for (const query of ['theme=dark&bg=transparent&frames=12', 'start=30&frames=24']) {
    const cut = await clip(`${query}&loop=false`),
      loop = await clip(query);
    assert.ok(loop < cut, `${query}: ${loop} pixels change at once, ${cut} without the loop`);
  }
});
test('a looping GIF keeps its first frame, length and colors, and a scene with no time before it still renders', async () => {
  // One pixel per step of time: the frame says which moment it shows.
  const scene = (initialTime: number) =>
    definePixelComponent({
      id: 'clock',
      title: 'Clock',
      description: 'One lit pixel per eighth of a second.',
      initialTime,
      create: () => {
        let time = 0;
        return {
          width: 64,
          height: 8,
          advance(seconds) {
            assert.ok(seconds >= 0, 'time never runs backwards');
            time += seconds;
          },
          render: () =>
            Uint32Array.from({ length: 512 }, (_, i) =>
              i === Math.round(time * 8) ? 0xff0000ff : 0xff000000,
            ),
        };
      },
    });
  const render = async (initialTime: number, query: string) => {
    const component = scene(initialTime);
    const options = componentOptions(component, new URLSearchParams(`format=gif&${query}`));
    return decodeGif((await component.render({ options } as never)).body as Uint8Array).frames;
  };
  const lit = (frame: Int16Array) => [...frame.keys()].filter((i) => frame[i] !== frame[511]);
  const plain = await render(1.5, 'loop=false'),
    looped = await render(1.5, '');
  assert.equal(looped.length, 32);
  assert.deepEqual(
    plain.map(lit),
    Array.from({ length: 32 }, (_, i) => [12 + i]),
  );
  // Up to the last quarter both clips are the same; the end only shows its own moment or one before the start.
  assert.deepEqual(looped.slice(0, 24).map(lit), plain.slice(0, 24).map(lit));
  looped.slice(24).forEach((frame, k) => {
    for (const i of lit(frame)) assert.ok(i === 36 + k || i === 4 + k, `frame ${24 + k} lights ${i}`);
  });
  // The lead-in keeps the pace of the clip: at 4 fps each frame is two eighths of a second on.
  const slow = await render(1.5, 'fps=4&frames=32');
  slow.slice(28).forEach((frame, k) => {
    for (const i of lit(frame)) assert.ok(i === 68 + 2 * k || i === 4 + 2 * k, `frame ${28 + k} lights ${i}`);
  });
  assert.deepEqual((await render(0, '')).map(lit), (await render(0, 'loop=false')).map(lit));
  // A start time that is not a whole number of frames in floating point still renders.
  assert.equal((await render(5 * (1 / 6), 'fps=6')).length, 32);
  // Stills show the start time itself.
  const component = scene(1.5),
    options = componentOptions(component, new URLSearchParams('format=png')),
    still = Uint32Array.from({ length: 512 }, (_, i) => (i === 12 ? 0xff0000ff : 0xff000000));
  assert.deepEqual((await component.render({ options } as never)).body, await encodePng(still, 64, 8));
});
