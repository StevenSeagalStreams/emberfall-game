import { type MMKV, createMMKV } from 'react-native-mmkv';

/**
 * MMKV-backed storage for the save file.
 *
 * The instance is created lazily so importing this module — which anything
 * touching the store does — never triggers native initialisation before the
 * platform is ready.
 *
 * MMKV writes are atomic: a crash mid-write leaves the previous value intact
 * rather than a truncated one, which is the property a save file needs most.
 */
export interface RawStorage {
  read(key: string): string | null;
  write(key: string, value: string): void;
  clear(key: string): void;
}

let instance: MMKV | null = null;
let unavailable = false;

/**
 * The MMKV instance, or `null` when this runtime cannot provide one.
 *
 * MMKV is backed by `react-native-nitro-modules`, so it is absent from any host
 * that does not bundle that native code — Expo Go most notably. Rather than
 * crashing on the first save, storage degrades to memory: the game stays fully
 * playable, it just will not survive a restart. The failure is latched so a
 * missing module is not re-thrown on every write.
 */
function storage(): MMKV | null {
  if (unavailable) return null;
  if (instance !== null) return instance;
  try {
    instance = createMMKV({ id: 'emberfall' });
    return instance;
  } catch {
    unavailable = true;
    return null;
  }
}

/** False when saves are being kept in memory only, so the UI can say so. */
export function isPersistenceAvailable(): boolean {
  return storage() !== null;
}

const fallbackStore = new Map<string, string>();

/**
 * MMKV where it exists, an in-memory map where it does not. Both satisfy the
 * same contract, so nothing above this layer needs to know which it got.
 */
export const mmkvStorage: RawStorage = {
  read: (key) => {
    const mmkv = storage();
    if (mmkv === null) return fallbackStore.get(key) ?? null;
    try {
      return mmkv.getString(key) ?? null;
    } catch {
      return fallbackStore.get(key) ?? null;
    }
  },
  write: (key, value) => {
    const mmkv = storage();
    if (mmkv === null) {
      fallbackStore.set(key, value);
      return;
    }
    try {
      mmkv.set(key, value);
    } catch {
      fallbackStore.set(key, value);
    }
  },
  clear: (key) => {
    fallbackStore.delete(key);
    const mmkv = storage();
    if (mmkv === null) return;
    try {
      mmkv.remove(key);
    } catch {
      // Already gone as far as the player is concerned.
    }
  },
};

/**
 * In-memory stand-in used on platforms without MMKV and in tests. Same
 * contract, no persistence.
 */
export function createMemoryStorage(): RawStorage {
  const map = new Map<string, string>();
  return {
    read: (key) => map.get(key) ?? null,
    write: (key, value) => {
      map.set(key, value);
    },
    clear: (key) => {
      map.delete(key);
    },
  };
}

export interface ThrottledStorage extends RawStorage {
  /** Writes any pending value immediately (call before backgrounding). */
  flush(): void;
  /** Drops a pending write without persisting it. */
  cancel(): void;
  /** Timestamp of the last committed write, or `null` if nothing is saved yet. */
  lastWriteAt(): number | null;
}

/**
 * Rate-limits writes.
 *
 * The engine ticks ~10x a second; serialising and persisting the whole save
 * that often is pure waste. Writes coalesce to at most one per interval, with
 * the newest pending value always winning, and `flush` forces the write when
 * the app is about to lose focus.
 */
export function createThrottledStorage(
  inner: RawStorage,
  intervalMs: number,
  now: () => number = Date.now,
): ThrottledStorage {
  let lastWriteAt = Number.NEGATIVE_INFINITY;
  let pending: { key: string; value: string } | null = null;

  const commit = (key: string, value: string): void => {
    inner.write(key, value);
    lastWriteAt = now();
    pending = null;
  };

  return {
    read: (key) => (pending?.key === key ? pending.value : inner.read(key)),
    write: (key, value) => {
      if (now() - lastWriteAt >= intervalMs) {
        commit(key, value);
      } else {
        pending = { key, value };
      }
    },
    clear: (key) => {
      pending = null;
      inner.clear(key);
    },
    flush: () => {
      if (pending !== null) commit(pending.key, pending.value);
    },
    cancel: () => {
      pending = null;
    },
    lastWriteAt: () => (Number.isFinite(lastWriteAt) ? lastWriteAt : null),
  };
}
