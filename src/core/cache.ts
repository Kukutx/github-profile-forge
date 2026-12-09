export interface CacheOptions {
  ttl?: number;
  max?: number;
  maxPending?: number;
  coalesce?: boolean;
  clone?: boolean;
  now?: () => number;
  busy?: () => Error;
}
/** Cache completed data separately from pending operations. Workers use coalesce=false. */
export function memoizeValue<T>(
  load: (key: string) => Promise<T>,
  options: CacheOptions = {},
): ((key: string) => Promise<T>) & { has(key: string): boolean } {
  const {
    ttl = 900000,
    max = 128,
    maxPending = 16,
    coalesce = true,
    clone = false,
    now = Date.now,
    busy = () => new Error('Concurrent load limit exceeded'),
  } = options;
  if (
    !Number.isFinite(ttl) ||
    ttl <= 0 ||
    !Number.isSafeInteger(max) ||
    max < 1 ||
    !Number.isSafeInteger(maxPending) ||
    maxPending < 1
  )
    throw new Error('Invalid cache configuration');
  const values = new Map<string, { expires: number; value: T }>(),
    pending = new Map<string, Promise<T>>();
  let active = 0,
    sequence = 0;
  const generations = new Map<string, { latest: number; active: number }>();
  const copy = (value: T): T => (clone ? structuredClone(value) : value);
  const get = async (key: string): Promise<T> => {
    const hit = values.get(key);
    if (hit && hit.expires > now()) {
      values.delete(key);
      values.set(key, hit);
      return copy(hit.value);
    }
    if (hit) values.delete(key);
    const existing = coalesce ? pending.get(key) : undefined;
    if (existing) return copy(await existing);
    if (active >= maxPending) throw busy();
    active++;
    const generation = generations.get(key) ?? { latest: 0, active: 0 };
    const ticket = ++sequence;
    generation.latest = ticket;
    generation.active++;
    generations.set(key, generation);
    const task = Promise.resolve()
      .then(() => load(key))
      .then((value) => {
        const snapshot = copy(value);
        if (generation.latest === ticket) {
          values.delete(key);
          values.set(key, { expires: now() + ttl, value: snapshot });
          while (values.size > max) values.delete(values.keys().next().value!);
        }
        return snapshot;
      });
    if (coalesce) pending.set(key, task);
    try {
      return copy(await task);
    } finally {
      active--;
      generation.active--;
      if (!generation.active) generations.delete(key);
      if (coalesce && pending.get(key) === task) pending.delete(key);
    }
  };
  /** Whether a fresh value is held, without loading or reordering anything. */
  const has = (key: string) => {
    const hit = values.get(key);
    return hit !== undefined && hit.expires > now();
  };
  return Object.assign(get, { has });
}
