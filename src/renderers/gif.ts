// GIF89a with a global palette of 256 colors, or 255 where frames or a transparent background need one slot
// for "show what is below", derived from all bounded frames. A frame stores only the rectangle that changed
// since the one before it. No native dependencies.
class Bytes {
  private data = new Uint8Array(1024);
  private length = 0;
  byte(...n: number[]) {
    if (this.length + n.length > this.data.length) {
      const grown = new Uint8Array(Math.max(this.data.length * 2, this.length + n.length));
      grown.set(this.data);
      this.data = grown;
    }
    for (const b of n) this.data[this.length++] = b & 255;
  }
  word(n: number) {
    this.byte(n, n >>> 8);
  }
  text(s: string) {
    for (const c of s) this.byte(c.charCodeAt(0));
  }
  finish() {
    return this.data.slice(0, this.length);
  }
}
type RGB = [number, number, number];
function rgb(c: number): RGB {
  return [c & 255, (c >>> 8) & 255, (c >>> 16) & 255];
}
const MAX_COLORS = 32768;
function quantize(c: number): number {
  const channel = (shift: number) => Math.round((((c >>> shift) & 255) * 31) / 255);
  return (channel(0) | (channel(8) << 5) | (channel(16) << 10)) >>> 0;
}
function expanded(c: number): number {
  const channel = (shift: number) => Math.round((((c >>> shift) & 31) * 255) / 31);
  return (0xff000000 | channel(0) | (channel(5) << 8) | (channel(10) << 16)) >>> 0;
}
/** Palette index of pixels that show what is below them, in a transparent GIF or one of several frames. */
const TRANSPARENT = 255;
function paletteFor(
  frames: readonly Uint32Array[],
  transparent: boolean,
  size: number,
): { palette: RGB[]; quantized: boolean } {
  let counts = new Map<number, number>(),
    quantized = false;
  const count = (pixel: number, times: number) => {
    const alpha = pixel >>> 24;
    if (transparent && alpha === 0) return;
    if (alpha !== 255)
      throw new Error('GIF pixels must be opaque, or fully transparent in a transparent GIF');
    const c = quantized ? quantize(pixel) : pixel;
    counts.set(c, (counts.get(c) ?? 0) + times);
    if (!quantized && counts.size > MAX_COLORS) {
      const bins = new Map<number, number>();
      for (const [color, n] of counts) {
        const key = quantize(color);
        bins.set(key, (bins.get(key) ?? 0) + n);
      }
      counts = bins;
      quantized = true;
    }
  };
  // Most pixels keep their color from frame to frame: count each color once per stretch of frames.
  const last = frames[frames.length - 1],
    since = new Uint8Array(last.length);
  for (let f = 1; f < frames.length; f++)
    for (let i = 0; i < last.length; i++)
      if (frames[f][i] !== frames[f - 1][i]) {
        count(frames[f - 1][i], f - since[i]);
        since[i] = f;
      }
  for (let i = 0; i < last.length; i++) count(last[i], frames.length - since[i]);
  const color = (key: number) => rgb(quantized ? expanded(key) : key);
  if (!counts.size) return { palette: Array.from({ length: 256 }, () => [0, 0, 0] as RGB), quantized };
  const dominant = [...counts].reduce((a, b) => (a[1] >= b[1] ? a : b));
  const items = [...counts].filter(([c]) => c !== dominant[0]).map(([c, n]) => ({ rgb: color(c), n }));
  const boxes = items.length ? [items] : [];
  // One slot holds the dominant color.
  while (boxes.length < size - 1) {
    let best = -1,
      axis = 0,
      score = -1;
    for (let j = 0; j < boxes.length; j++) {
      const box = boxes[j];
      if (box.length < 2) continue;
      for (let k = 0; k < 3; k++) {
        let lo = 255,
          hi = 0;
        for (const p of box) {
          lo = Math.min(lo, p.rgb[k]);
          hi = Math.max(hi, p.rgb[k]);
        }
        if (hi - lo > score) {
          score = hi - lo;
          best = j;
          axis = k;
        }
      }
    }
    if (best < 0) break;
    const box = boxes[best].sort((a, b) => a.rgb[axis] - b.rgb[axis]);
    const total = box.reduce((n, p) => n + p.n, 0);
    let sum = 0,
      i = 0;
    while (i < box.length - 1 && sum < total / 2) {
      sum += box[i++].n;
    }
    i = Math.max(1, Math.min(box.length - 1, i));
    boxes.splice(best, 1, box.slice(0, i), box.slice(i));
  }
  const p: RGB[] = boxes.map((box) => {
    const total = box.reduce((n, e) => n + e.n, 0);
    return [0, 1, 2].map((k) => Math.round(box.reduce((n, e) => n + e.rgb[k] * e.n, 0) / total)) as RGB;
  });
  // Keep the most important flat background exact.
  p.unshift(color(dominant[0]));
  while (p.length < 256) p.push([0, 0, 0]);
  return { palette: p, quantized };
}
/** Hash slots for the at most 3,838 entries of an LZW table. */
const SLOTS = 8192;
/** Write one frame's palette indices as GIF image data: LZW codes of 9 to 12 bits, in blocks of 255 bytes. */
function compress(pixels: Uint8Array, out: Bytes) {
  const codes = new Bytes(),
    keys = new Int32Array(SLOTS),
    values = new Uint16Array(SLOTS);
  let bits = 0,
    acc = 0,
    size = 9,
    next = 258;
  const emit = (code: number) => {
    acc |= code << bits;
    bits += size;
    while (bits >= 8) {
      codes.byte(acc);
      acc >>>= 8;
      bits -= 8;
    }
  };
  // The decoder adds an entry one code later than this side: the width grows when it needs the wider code.
  const widen = () => {
    if (next >= 1 << size && size < 12) size++;
  };
  emit(256);
  let prefix = pixels[0];
  for (let i = 1; i < pixels.length; i++) {
    const key = ((prefix << 8) | pixels[i]) + 1;
    let slot = Math.imul(key, 0x9e3779b1) >>> 19;
    while (keys[slot] && keys[slot] !== key) slot = (slot + 1) & (SLOTS - 1);
    if (keys[slot]) {
      prefix = values[slot];
      continue;
    }
    emit(prefix);
    if (next === 4096) {
      emit(256);
      keys.fill(0);
      size = 9;
      next = 258;
    } else {
      widen();
      keys[slot] = key;
      values[slot] = next++;
    }
    prefix = pixels[i];
  }
  emit(prefix);
  widen();
  emit(257);
  if (bits) codes.byte(acc);
  out.byte(8);
  const data = codes.finish();
  for (let i = 0; i < data.length; i += 255) {
    const block = data.subarray(i, i + 255);
    out.byte(block.length, ...block);
  }
  out.byte(0);
}
export interface GifOptions {
  /** Fully transparent pixels (alpha 0) become transparent. Other pixels must be opaque. */
  transparent?: boolean;
}
export function encodeGif(
  frames: Iterable<Uint32Array>,
  width: number,
  height: number,
  delay: number | readonly number[] = 12,
  options: GifOptions = {},
): Uint8Array<ArrayBuffer> {
  const transparent = options.transparent === true;
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    width > 65535 ||
    height > 65535 ||
    width * height > 262144
  )
    throw new Error('Invalid GIF dimensions or delay');
  const rasters: Uint32Array[] = [];
  for (const frame of frames) {
    if (frame.length !== width * height) throw new Error('Invalid raster');
    if (rasters.length >= 120 || (rasters.length + 1) * width * height > 8000000)
      throw new Error('GIF frame budget exceeded');
    rasters.push(frame.slice());
  }
  if (!rasters.length) throw new Error('No frames');
  const delays = typeof delay === 'number' ? Array<number>(rasters.length).fill(delay) : [...delay];
  if (delays.length !== rasters.length || delays.some((d) => !Number.isInteger(d) || d < 1 || d > 65535))
    throw new Error('Invalid GIF frame delay');
  // Several frames need the last palette slot for the pixels that stay as they are.
  const reserved = transparent || rasters.length > 1,
    { palette, quantized } = paletteFor(rasters, transparent, reserved ? 255 : 256),
    out = new Bytes(),
    memo = new Map<number, number>();
  out.text('GIF89a');
  out.word(width);
  out.word(height);
  out.byte(0xf7, 0, 0);
  for (const p of palette) out.byte(...p);
  out.byte(0x21, 0xff, 11);
  out.text('NETSCAPE2.0');
  out.byte(3, 1, 0, 0, 0);
  function index(c: number): number {
    if (transparent && c >>> 24 === 0) return TRANSPARENT;
    const key = quantized ? quantize(c) : c;
    const hit = memo.get(key);
    if (hit !== undefined) return hit;
    const [r, g, b] = rgb(quantized ? expanded(key) : c);
    let best = 0,
      dist = Infinity;
    for (let i = 0; i < (reserved ? TRANSPARENT : 256); i++) {
      const p = palette[i],
        d = (r - p[0]) ** 2 + (g - p[1]) ** 2 + (b - p[2]) ** 2;
      if (d < dist) {
        best = i;
        dist = d;
        if (!d) break;
      }
    }
    memo.set(key, best);
    return best;
  }
  const area = width * height;
  function indexed(f: number, previous: Uint8Array): Uint8Array {
    const pixels = rasters[f],
      same = f ? rasters[f - 1] : undefined,
      result = new Uint8Array(area);
    for (let i = 0; i < area; i++) result[i] = same && same[i] === pixels[i] ? previous[i] : index(pixels[i]);
    return result;
  }
  const first = indexed(0, new Uint8Array(0)),
    // What is on screen when a frame is drawn; TRANSPARENT where nothing is.
    screen = new Uint8Array(area).fill(TRANSPARENT);
  let current = first;
  for (let f = 0; f < rasters.length; f++) {
    // A pixel cannot be drawn transparent again. A frame followed by one that needs that (the first
    // follows the last) clears its rectangle after it was shown, so the rectangle covers those pixels.
    const following = f + 1 < rasters.length ? indexed(f + 1, current) : first;
    let left = width,
      right = -1,
      top = height,
      bottom = -1,
      clears = false;
    for (let y = 0, i = 0; y < height; y++)
      for (let x = 0; x < width; x++, i++) {
        const cleared = transparent && following[i] === TRANSPARENT && current[i] !== TRANSPARENT;
        if (cleared) clears = true;
        else if (f && current[i] === screen[i]) continue;
        if (x < left) left = x;
        if (x > right) right = x;
        if (y < top) top = y;
        bottom = y;
      }
    // A frame like the one before it still takes its time: one pixel that changes nothing.
    if (right < 0) left = right = top = bottom = 0;
    const w = right - left + 1,
      h = bottom - top + 1,
      pixels = new Uint8Array(w * h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = (top + y) * width + left + x;
        pixels[y * w + x] = f && current[i] === screen[i] ? TRANSPARENT : current[i];
        screen[i] = clears ? TRANSPARENT : current[i];
      }
    // Graphic control: clear the rectangle afterwards (2) or keep it (1), and the transparent index.
    out.byte(0x21, 0xf9, 4, ((clears ? 2 : 1) << 2) | (reserved ? 1 : 0));
    out.word(delays[f]);
    out.byte(reserved ? TRANSPARENT : 0, 0, 0x2c);
    for (const n of [left, top, w, h]) out.word(n);
    out.byte(0);
    compress(pixels, out);
    current = following;
  }
  out.byte(0x3b);
  return out.finish();
}
