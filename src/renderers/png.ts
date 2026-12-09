// Minimal RGBA PNG writer, shared by Node and Workers.
const signature = Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10);
function concat(parts: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}
function u32(n: number): Uint8Array {
  return Uint8Array.of(n >>> 24, n >>> 16, n >>> 8, n);
}
function crc32(data: Uint8Array): number {
  let crc = -1;
  for (const b of data) {
    crc ^= b;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ -1) >>> 0;
}
function chunk(type: string, data: Uint8Array): Uint8Array {
  const payload = concat([new TextEncoder().encode(type), data]);
  return concat([u32(data.length), payload, u32(crc32(payload))]);
}
export async function encodePng(
  pixels: Uint32Array,
  width: number,
  height: number,
): Promise<Uint8Array<ArrayBuffer>> {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    width * height > 262144 ||
    pixels.length !== width * height
  )
    throw new Error('Invalid raster');
  const raw = new Uint8Array(height * (width * 4 + 1));
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const c = pixels[y * width + x],
        i = y * (width * 4 + 1) + 1 + x * 4;
      raw[i] = c & 255;
      raw[i + 1] = (c >>> 8) & 255;
      raw[i + 2] = (c >>> 16) & 255;
      raw[i + 3] = c >>> 24;
    }
  const stream = new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'));
  const compressed = new Uint8Array(await new Response(stream).arrayBuffer());
  return concat([
    signature,
    chunk('IHDR', concat([u32(width), u32(height), Uint8Array.of(8, 6, 0, 0, 0)])),
    chunk('IDAT', compressed),
    chunk('IEND', new Uint8Array()),
  ]);
}
