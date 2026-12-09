export function seededMath(seed = 1) {
  let rng = seed >>> 0;
  const math = Object.create(globalThis.Math);
  math.random = () => {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
    return rng / 4294967296;
  };
  return math;
}
// Per-scene fractional step accumulation; sampling frames never changes simulation physics.
export function createFixedStepper(hz = 60) {
  if (!Number.isInteger(hz) || hz < 1 || hz > 240) throw new RangeError('Invalid simulation frequency');
  let pending = 0;
  return function advance(seconds, step) {
    if (!Number.isFinite(seconds) || seconds < 0 || seconds > 60)
      throw new RangeError('advance must be between 0 and 60 seconds');
    pending += seconds * hz;
    const steps = Math.floor(pending + 1e-9);
    pending = Math.max(0, pending - steps);
    for (let i = 0; i < steps; i++) step(1 / hz);
  };
}
