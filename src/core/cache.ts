export interface CacheOptions {
  ttl?: number;
  max?: number;
  maxPending?: number;
  /** Milliseconds after which a pending load's slot is freed even if it never settled. */
  pendingTtl?: number;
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
    pendingTtl = 60000,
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
    maxPending < 1 ||
    !Number.isFinite(pendingTtl) ||
    pendingTtl <= 0
  )
    throw new Error('Invalid cache configuration');
  const values = new Map<string, { expires: number; value: T }>(),
    pending = new Map<string, Promise<T>>();
  let sequence = 0;
  type Generation = { latest: number; active: number };
  const generations = new Map<string, Generation>();
  // One slot per load in progress. A load whose request the runtime cancelled may never reach its
  // finally, so a full table first frees slots older than any load can run; freeing is idempotent,
  // so a finally that comes late does not free a slot twice.
  const slots = new Map<
    number,
    { started: number; key: string; generation: Generation; task?: Promise<T> }
  >();
  const release = (ticket: number) => {
    const slot = slots.get(ticket);
    if (!slot) return;
    slots.delete(ticket);
    slot.generation.active--;
    if (!slot.generation.active && generations.get(slot.key) === slot.generation)
      generations.delete(slot.key);
    if (coalesce && slot.task && pending.get(slot.key) === slot.task) pending.delete(slot.key);
  };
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
    if (slots.size >= maxPending) {
      const stale = now() - pendingTtl;
      for (const [ticket, slot] of slots) if (slot.started <= stale) release(ticket);
    }
    if (slots.size >= maxPending) throw busy();
    const generation = generations.get(key) ?? { latest: 0, active: 0 };
    const ticket = ++sequence;
    generation.latest = ticket;
    generation.active++;
    generations.set(key, generation);
    const slot: { started: number; key: string; generation: Generation; task?: Promise<T> } = {
      started: now(),
      key,
      generation,
    };
    slots.set(ticket, slot);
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
    slot.task = task;
    if (coalesce) pending.set(key, task);
    try {
      return copy(await task);
    } finally {
      release(ticket);
    }
  };
  /** Whether a fresh value is held, without loading or reordering anything. */
  const has = (key: string) => {
    const hit = values.get(key);
    return hit !== undefined && hit.expires > now();
  };
  return Object.assign(get, { has });
}
