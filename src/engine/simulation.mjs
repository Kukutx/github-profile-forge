export function seededMath(seed = 1) {
  let rng = seed >>> 0;
  const math = Object.create(globalThis.Math);
  math.random = () => { rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0; return rng / 4294967296; };
  return math;
}
export function advanceFixed(seconds, step) {
  if (!Number.isFinite(seconds) || seconds < 0 || seconds > 60) throw new RangeError('advance must be between 0 and 60 seconds');
  const steps = Math.ceil(seconds * 60);
  for (let i = 0; i < steps; i++) step(seconds / steps);
}
