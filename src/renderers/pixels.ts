/** Packed little-endian RGBA, composited onto an opaque background. */
export function compositeOpaque(pixel: number, background: number): number {
  const a = pixel >>> 24;
  if (a === 255) return pixel >>> 0;
  if (a === 0) return (background | 0xff000000) >>> 0;
  const blend = (shift: number) =>
    Math.round((((pixel >>> shift) & 255) * a + ((background >>> shift) & 255) * (255 - a)) / 255);
  return (0xff000000 | blend(0) | (blend(8) << 8) | (blend(16) << 16)) >>> 0;
}
