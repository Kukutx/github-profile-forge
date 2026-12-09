// GIF89a with a global 256-color palette derived from all bounded frames.
// Uses legal clear codes at bounded intervals; no native dependencies.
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
/** Palette index reserved for fully transparent pixels when the GIF is transparent. */
const TRANSPARENT = 255;
function paletteFor(
  frames: readonly Uint32Array[],
  transparent: boolean,
): { palette: RGB[]; quantized: boolean } {
  let counts = new Map<number, number>(),
    quantized = false;
  for (const frame of frames)
    for (const pixel of frame) {
      const alpha = pixel >>> 24;
      if (transparent && alpha === 0) continue;
      if (alpha !== 255)
        throw new Error('GIF pixels must be opaque, or fully transparent in a transparent GIF');
      const c = quantized ? quantize(pixel) : pixel;
      counts.set(c, (counts.get(c) ?? 0) + 1);
      if (!quantized && counts.size > MAX_COLORS) {
        const bins = new Map<number, number>();
        for (const [color, n] of counts) {
          const key = quantize(color);
          bins.set(key, (bins.get(key) ?? 0) + n);
        }
        counts = bins;
        quantized = true;
      }
    }
  const color = (key: number) => rgb(quantized ? expanded(key) : key);
  if (!counts.size) return { palette: Array.from({ length: 256 }, () => [0, 0, 0] as RGB), quantized };
  const dominant = [...counts].reduce((a, b) => (a[1] >= b[1] ? a : b));
  const items = [...counts].filter(([c]) => c !== dominant[0]).map(([c, n]) => ({ rgb: color(c), n }));
  const boxes = items.length ? [items] : [];
  // One slot holds the dominant color, and a transparent GIF reserves the last one.
  while (boxes.length < (transparent ? 254 : 255)) {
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
export interface GifOptions {
  /**
   * Fully transparent pixels (alpha 0) become transparent; every frame then replaces the previous one
   * (disposal to background). Other pixels must be opaque.
   */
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
  const { palette, quantized } = paletteFor(rasters, transparent),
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
    for (let i = 0; i < (transparent ? TRANSPARENT : 256); i++) {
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
  function frame(pixels: Uint32Array, delay: number) {
    if (pixels.length !== width * height) throw new Error('Invalid raster');
    // Graphic control: disposal 2 (restore to background) and the transparent index, when transparent.
    out.byte(0x21, 0xf9, 4, transparent ? 0x09 : 0);
    out.word(delay);
    out.byte(transparent ? TRANSPARENT : 0, 0);
    out.byte(0x2c);
    out.word(0);
    out.word(0);
    out.word(width);
    out.word(height);
    out.byte(0, 8);
    const codes = new Bytes();
    let bits = 0,
      acc = 0;
    const emit = (code: number) => {
      acc |= code << bits;
      bits += 9;
      while (bits >= 8) {
        codes.byte(acc);
        acc >>>= 8;
        bits -= 8;
      }
    };
    // Clear every 200 dictionary entries, keeping all codes 9-bit.
    let dict = new Map<number, number>(),
      next = 258,
      prefix = -1;
    emit(256);
    for (const c of pixels) {
      const k = index(c);
      if (prefix < 0) {
        prefix = k;
        continue;
      }
      const key = prefix * 256 + k,
        hit = dict.get(key);
      if (hit !== undefined) {
        prefix = hit;
        continue;
      }
      emit(prefix);
      dict.set(key, next++);
      prefix = k;
      if (next >= 458) {
        emit(256);
        dict = new Map();
        next = 258;
      }
    }
    if (prefix >= 0) emit(prefix);
    emit(257);
    if (bits) codes.byte(acc);
    const data = codes.finish();
    for (let i = 0; i < data.length; i += 255) {
      const block = data.subarray(i, i + 255);
      out.byte(block.length, ...block);
    }
    out.byte(0);
  }
  for (let i = 0; i < rasters.length; i++) frame(rasters[i], delays[i]);
  out.byte(0x3b);
  return out.finish();
}
