import { type Weighted, createRng, hashSeed, seedFrom, weightedPick, weightedSample } from '../rng';

const draw = (seed: number, count: number): number[] => {
  const rng = createRng(seed);
  return Array.from({ length: count }, () => rng.next());
};

describe('createRng', () => {
  it('is deterministic — the same seed replays the same sequence', () => {
    expect(draw(12345, 20)).toEqual(draw(12345, 20));
  });

  it('gives different sequences for different seeds', () => {
    expect(draw(1, 10)).not.toEqual(draw(2, 10));
  });

  it('stays inside [0, 1)', () => {
    const rng = createRng(seedFrom(7, 99));
    for (let index = 0; index < 5_000; index += 1) {
      const value = rng.next();
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });

  it('survives a seed of 0 without collapsing', () => {
    const values = draw(0, 10);
    expect(new Set(values).size).toBeGreaterThan(1);
  });

  it('can be resumed exactly from a persisted state', () => {
    const original = createRng(4242);
    original.next();
    original.next();
    const checkpoint = original.getState();
    const rest = [original.next(), original.next(), original.next()];

    // The saved state is the generator's cursor, so resuming from it must
    // reproduce the *remainder* of the sequence, not restart from the seed.
    const resumed = createRng(checkpoint);
    expect([resumed.next(), resumed.next(), resumed.next()]).toEqual(rest);
    expect(rest).not.toEqual(draw(4242, 3));
  });

  it('is roughly uniform', () => {
    const rng = createRng(2024);
    const buckets = new Array<number>(10).fill(0);
    const samples = 100_000;
    for (let index = 0; index < samples; index += 1) {
      const bucket = Math.min(Math.floor(rng.next() * 10), 9);
      buckets[bucket] = (buckets[bucket] ?? 0) + 1;
    }
    for (const count of buckets) {
      // Each bucket should hold ~10%; allow a generous ±2 points.
      expect(count / samples).toBeGreaterThan(0.08);
      expect(count / samples).toBeLessThan(0.12);
    }
  });
});

describe('nextInt', () => {
  it('stays within the inclusive range', () => {
    const rng = createRng(9);
    for (let index = 0; index < 1_000; index += 1) {
      const value = rng.nextInt(3, 7);
      expect(value).toBeGreaterThanOrEqual(3);
      expect(value).toBeLessThanOrEqual(7);
      expect(Number.isInteger(value)).toBe(true);
    }
  });

  it('hits both endpoints', () => {
    const rng = createRng(11);
    const seen = new Set<number>();
    for (let index = 0; index < 500; index += 1) seen.add(rng.nextInt(0, 3));
    expect(seen).toEqual(new Set([0, 1, 2, 3]));
  });

  it('handles a single-value range and reversed arguments', () => {
    const rng = createRng(5);
    expect(rng.nextInt(4, 4)).toBe(4);
    expect(rng.nextInt(9, 2)).toBeGreaterThanOrEqual(2);
  });
});

describe('seedFrom / hashSeed', () => {
  it('is order sensitive', () => {
    expect(seedFrom(1, 2)).not.toBe(seedFrom(2, 1));
  });

  it('is stable for the same inputs', () => {
    expect(seedFrom(3, 14, 15)).toBe(seedFrom(3, 14, 15));
    expect(hashSeed('ch1.ignition')).toBe(hashSeed('ch1.ignition'));
  });

  it('separates neighbouring inputs', () => {
    expect(seedFrom(1, 0)).not.toBe(seedFrom(1, 1));
    expect(hashSeed('a')).not.toBe(hashSeed('b'));
  });

  it('always produces a usable unsigned 32-bit seed', () => {
    for (const seed of [seedFrom(0), seedFrom(-5, 3), hashSeed('')]) {
      expect(Number.isInteger(seed)).toBe(true);
      expect(seed).toBeGreaterThanOrEqual(0);
      expect(seed).toBeLessThanOrEqual(0xffffffff);
    }
  });
});

describe('weightedPick', () => {
  const table: readonly Weighted<string>[] = [
    { value: 'common', weight: 90 },
    { value: 'rare', weight: 9 },
    { value: 'legendary', weight: 1 },
  ];

  it('returns null for an empty or fully zeroed table', () => {
    expect(weightedPick([], createRng(1))).toBeNull();
    expect(weightedPick([{ value: 'x', weight: 0 }], createRng(1))).toBeNull();
  });

  it('never returns a zero- or negative-weight entry', () => {
    const disabled: readonly Weighted<string>[] = [
      { value: 'off', weight: 0 },
      { value: 'negative', weight: -5 },
      { value: 'on', weight: 1 },
    ];
    const rng = createRng(3);
    for (let index = 0; index < 200; index += 1) {
      expect(weightedPick(disabled, rng)).toBe('on');
    }
  });

  it('respects the weights', () => {
    const rng = createRng(777);
    const counts = new Map<string, number>();
    const samples = 50_000;
    for (let index = 0; index < samples; index += 1) {
      const pick = weightedPick(table, rng);
      if (pick !== null) counts.set(pick, (counts.get(pick) ?? 0) + 1);
    }
    expect((counts.get('common') ?? 0) / samples).toBeCloseTo(0.9, 1);
    expect((counts.get('rare') ?? 0) / samples).toBeCloseTo(0.09, 1);
    expect(counts.get('legendary') ?? 0).toBeGreaterThan(0);
  });

  it('is reproducible for a given seed', () => {
    const runOnce = (): (string | null)[] => {
      const rng = createRng(31337);
      return Array.from({ length: 25 }, () => weightedPick(table, rng));
    };
    expect(runOnce()).toEqual(runOnce());
  });
});

describe('weightedSample', () => {
  const table: readonly Weighted<string>[] = [
    { value: 'a', weight: 5 },
    { value: 'b', weight: 5 },
    { value: 'c', weight: 5 },
  ];

  it('draws without replacement', () => {
    const picked = weightedSample(table, 3, createRng(8));
    expect(new Set(picked).size).toBe(3);
  });

  it('returns fewer than requested when the table is too small', () => {
    expect(weightedSample(table, 10, createRng(8))).toHaveLength(3);
    expect(weightedSample([], 3, createRng(8))).toHaveLength(0);
  });

  it('is reproducible for a given seed', () => {
    expect(weightedSample(table, 2, createRng(99))).toEqual(
      weightedSample(table, 2, createRng(99)),
    );
  });
});
