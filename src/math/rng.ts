/**
 * Deterministic pseudo-random numbers.
 *
 * Procedural events must be reproducible: the same run, on the same device,
 * after a reload, must produce the same events — and a test must be able to
 * assert an exact sequence. `Math.random()` can do none of that, so it is never
 * used. Every draw comes from a seed the caller supplies.
 *
 * The generator is mulberry32: 32-bit state, one multiply-xor-shift round per
 * draw. It is not cryptographically secure and is not meant to be — it is fast,
 * has a long-enough period for narrative event selection, and is trivial to
 * reimplement identically if the save format ever needs to outlive this code.
 */

/** Mixes an arbitrary string into a 32-bit seed (FNV-1a). */
export function hashSeed(input: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    // 16777619, via shifts to stay inside 32-bit integer math.
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

/**
 * Combines several integers into one seed. Order matters, so
 * `seedFrom(1, 2) !== seedFrom(2, 1)`.
 */
export function seedFrom(...parts: readonly number[]): number {
  let seed = 0x9e3779b9;
  for (const part of parts) {
    seed ^= Math.imul(Math.trunc(part) >>> 0 || 0, 0x85ebca6b) >>> 0;
    seed = (seed << 13) | (seed >>> 19);
    seed = Math.imul(seed, 0xc2b2ae35) >>> 0;
  }
  return seed >>> 0;
}

export interface Rng {
  /** Next float in [0, 1). */
  next(): number;
  /** Next integer in [min, max] inclusive. */
  nextInt(min: number, max: number): number;
  /** Current internal state — persist this to resume a sequence exactly. */
  getState(): number;
}

/**
 * Creates a generator from a seed. Two generators with the same seed produce
 * identical sequences, forever.
 */
export function createRng(seed: number): Rng {
  let state = (Math.trunc(seed) >>> 0) || 1;

  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };

  return {
    next,
    nextInt: (min, max) => {
      const low = Math.ceil(Math.min(min, max));
      const high = Math.floor(Math.max(min, max));
      if (high < low) return low;
      return low + Math.floor(next() * (high - low + 1));
    },
    getState: () => state,
  };
}

export interface Weighted<T> {
  readonly value: T;
  readonly weight: number;
}

/**
 * Picks one entry with probability proportional to its weight.
 *
 * Non-positive weights are skipped rather than treated as errors, so a data
 * file can disable an entry by zeroing it. Returns `null` only when nothing is
 * eligible, which the caller must handle — silently substituting an arbitrary
 * entry would hide an empty table.
 */
export function weightedPick<T>(entries: readonly Weighted<T>[], rng: Rng): T | null {
  let total = 0;
  for (const entry of entries) {
    if (entry.weight > 0) total += entry.weight;
  }
  if (total <= 0) return null;

  let roll = rng.next() * total;
  for (const entry of entries) {
    if (entry.weight <= 0) continue;
    roll -= entry.weight;
    if (roll < 0) return entry.value;
  }

  // Only reachable through floating-point drift on the final entry.
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    const entry = entries[index];
    if (entry !== undefined && entry.weight > 0) return entry.value;
  }
  return null;
}

/**
 * Picks `count` distinct entries, highest-weight-first sampling without
 * replacement. Returns fewer than `count` if the table is too small.
 */
export function weightedSample<T>(
  entries: readonly Weighted<T>[],
  count: number,
  rng: Rng,
): readonly T[] {
  const pool = entries.filter((entry) => entry.weight > 0);
  const picked: T[] = [];

  while (picked.length < count && pool.length > 0) {
    const choice = weightedPick(pool, rng);
    if (choice === null) break;
    picked.push(choice);
    const index = pool.findIndex((entry) => entry.value === choice);
    if (index >= 0) pool.splice(index, 1);
  }

  return picked;
}
