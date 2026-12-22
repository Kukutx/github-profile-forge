/** 8 × 8 Bayer matrix: 0 to 63, each once, neighbours far apart. */
const bayer8 = Uint8Array.from({ length: 64 }, (_, i) => {
  let value = 0;
  for (let bit = 0, x = i & 7, y = i >> 3; bit < 3; bit++, x >>= 1, y >>= 1)
    value = (value << 2) | (((x ^ y) & 1) << 1) | (y & 1);
  return value;
});
/** How many frames at the end of a clip lead back to its start: a quarter of it, for a second at most. */
export function loopFrames(frames: number, fps: number, preRoll: number): number {
  const wanted = Math.min(Math.round(frames / 4), Math.round(fps));
  // The frames before the clip exist only as far back as the scene has run.
  return Math.max(0, Math.min(wanted, Math.floor(preRoll * fps + 1e-9)));
}
/**
 * A frame in which `share` of the pixels (0 to 1) already show `next`, picked in an ordered pattern.
 * Every pixel keeps a color of one of the two frames, so there are no in-between colors, and a pixel
 * that has changed over stays changed as the share grows.
 */
export function dissolve(from: Uint32Array, next: Uint32Array, width: number, share: number): Uint32Array {
  if (from.length !== next.length) throw new Error('Frames differ in size');
  const out = from.slice(),
    changed = share * 64;
  for (let i = 0; i < out.length; i++)
    if (bayer8[((Math.floor(i / width) & 7) << 3) | ((i % width) & 7)] < changed) out[i] = next[i];
  return out;
}
function changedPixels(a: Uint32Array, b: Uint32Array): number {
  let count = 0;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) count++;
  return count;
}
/**
 * The end of a clip, dissolved into the frames `before` its `first` one, so that the clip repeats
 * without a jump. Both lists have the same length: `before[i]` is shown at the time of `tail[i]`.
 */
export function wayBack(
  tail: readonly Uint32Array[],
  before: readonly Uint32Array[],
  first: Uint32Array,
  width: number,
): Uint32Array[] {
  if (tail.length !== before.length) throw new Error('Clip end and lead-in differ in length');
  if (!tail.length) return [];
  // A scene may cut to another moment by itself, such as from a storm to the next morning. A step of the
  // lead-in that is larger than the jump to hide is such a cut: only the frames after it lead to the start.
  const jump = changedPixels(tail[tail.length - 1], first);
  let from = 0;
  before.forEach((frame, i) => {
    if (changedPixels(frame, before[i + 1] ?? first) > jump) from = i + 1;
  });
  return tail.map((frame, i) =>
    i < from ? frame : dissolve(frame, before[i], width, (i - from + 1) / (tail.length - from + 1)),
  );
}
