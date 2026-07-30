import { create } from 'zustand';
import { type PersistStorage, persist } from 'zustand/middleware';
import { GAME_CONFIG } from '../data/config';
import { advance } from '../engine/advance';
import type { OfflineResult } from '../engine/offline';
import { createInitialState } from '../features/gameState';
import { manualGather } from '../features/idle/gather';
import { BUY_MAX, purchaseGenerator, setAutomationEnabled } from '../features/idle/generators';
import { ascend } from '../features/prestige/prestige';
import { dismissActiveNode, resolveChoice } from '../features/story/story';
import { computeModifiers } from '../features/upgrades/modifiers';
import { purchaseUpgrade } from '../features/upgrades/purchase';
import type { Decimal } from '../math/decimal';
import type { FormattingConfigDef, NumberNotation } from '../types/defs';
import type { GeneratorId, ResourceId, StoryChoiceId, UpgradeId } from '../types/ids';
import type { SerializedGameState } from '../types/save';
import type { GameState } from '../types/state';
import { CURRENT_SAVE_VERSION, migrateSave } from './migrations';
import { createThrottledStorage, mmkvStorage } from './mmkvStorage';
import {
  PREFERENCES_KEY,
  type Preferences,
  defaultPreferences,
  deserializePreferences,
  formattingFor,
  serializePreferences,
} from './preferences';
import { deserializeGameState, serializeGameState } from './serialization';
import { exportSave, type ImportOutcome, importSave } from './transfer';

const config = GAME_CONFIG;

export interface OfflineSummary {
  readonly creditedMs: number;
  readonly discardedMs: number;
  readonly efficiency: number;
  /** The cap actually in force, including shard upgrades that extend it. */
  readonly capMs: number;
  readonly gains: ReadonlyMap<ResourceId, Decimal>;
}

export interface GameStore {
  readonly game: GameState;
  readonly hydrated: boolean;
  /** Set when a returning player has offline gains they have not seen yet. */
  readonly pendingOffline: OfflineSummary | null;
  /**
   * Display preferences. Stored separately from the save, so changing one
   * never needs a save migration.
   */
  readonly preferences: Preferences;
  /** Formatting config derived from the notation preference. */
  readonly formatting: FormattingConfigDef;
  /** Outcome of the most recent import attempt, for the settings screen. */
  readonly lastImport: ImportOutcome | null;
  /** Debug telemetry: milliseconds integrated by the most recent advance. */
  readonly lastTickDeltaMs: number;
  /** Debug telemetry: wall-clock stamp of the last committed save, if any. */
  readonly lastSavedAt: number | null;

  advanceTo(now?: number): void;
  gather(): void;
  buyGenerator(id: GeneratorId, count?: number): void;
  buyUpgrade(id: UpgradeId): void;
  toggleAutomation(id: GeneratorId, enabled: boolean): void;
  chooseStoryOption(choice: StoryChoiceId, now?: number): void;
  dismissStory(): void;
  ascendNow(now?: number): void;
  setBulkBuy(option: number): void;
  setNotation(notation: NumberNotation): void;
  exportSaveString(): string;
  importSaveString(input: string): boolean;
  acknowledgeOffline(): void;
  hardReset(now?: number): void;
  saveNow(): void;
}

const throttled = createThrottledStorage(mmkvStorage, config.persistence.saveIntervalMs);

const loadedPreferences: Preferences = (() => {
  try {
    return deserializePreferences(mmkvStorage.read(PREFERENCES_KEY), config);
  } catch {
    // Storage is unavailable (e.g. before native init); defaults are fine.
    return defaultPreferences(config);
  }
})();

function persistPreferences(preferences: Preferences): void {
  try {
    mmkvStorage.write(PREFERENCES_KEY, serializePreferences(preferences));
  } catch {
    // A preference that fails to save is a cosmetic loss, never a fatal one.
  }
}

function toSummary(offline: OfflineResult, state: GameState): OfflineSummary {
  const bonus = Math.max(computeModifiers(state, config).offlineCapBonusMs, 0);
  return {
    creditedMs: offline.creditedMs,
    discardedMs: offline.discardedMs,
    efficiency: offline.efficiency,
    capMs: config.offline.maxElapsedMs + bonus,
    gains: offline.gains,
  };
}

/**
 * Storage adapter in the game's own save format.
 *
 * zustand's `StorageValue` is `{ state, version }`; writing it out alongside a
 * timestamp produces exactly the `SaveFile` shape, so there is one on-disk
 * format rather than a zustand envelope wrapped around a game envelope.
 * Migration happens on read, before the payload reaches `merge`.
 */
const saveStorage: PersistStorage<SerializedGameState> = {
  getItem: (name) => {
    const raw = throttled.read(name);
    if (raw === null) return null;

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return null;
    }
    if (typeof parsed !== 'object' || parsed === null) return null;

    const candidate = parsed as { version?: unknown; state?: unknown };
    const version = typeof candidate.version === 'number' ? candidate.version : 0;
    const migration = migrateSave(candidate.state, version);
    if (migration.incomplete) return null;

    // `merge` revives the Decimals; the cast only asserts the envelope shape.
    return { state: migration.state as SerializedGameState, version: migration.toVersion };
  },

  setItem: (name, value) => {
    throttled.write(
      name,
      JSON.stringify({
        version: value.version ?? CURRENT_SAVE_VERSION,
        savedAt: Date.now(),
        state: value.state,
      }),
    );
  },

  removeItem: (name) => {
    throttled.clear(name);
  },
};

export const useGameStore = create<GameStore>()(
  persist(
    (set, get) => ({
      game: createInitialState(config, Date.now()),
      hydrated: false,
      pendingOffline: null,
      preferences: loadedPreferences,
      formatting: formattingFor(config, loadedPreferences),
      lastImport: null,
      lastTickDeltaMs: 0,
      lastSavedAt: null,

      advanceTo: (now = Date.now()) => {
        const result = advance(get().game, now, config);
        set({
          game: result.state,
          lastTickDeltaMs: result.tick?.elapsedMs ?? result.offline?.creditedMs ?? 0,
          lastSavedAt: throttled.lastWriteAt(),
          pendingOffline:
            result.offline !== null && result.offline.applied
              ? toSummary(result.offline, result.state)
              : get().pendingOffline,
        });
      },

      gather: () => {
        const { game } = get();
        set({ game: manualGather(game, config, computeModifiers(game, config)).state });
      },

      buyGenerator: (id, count) => {
        const { game } = get();
        const requested = count ?? get().preferences.bulkBuy;
        const modifiers = computeModifiers(game, config);
        const result = purchaseGenerator(game, config, id, requested, modifiers);
        if (result.state !== game) set({ game: result.state });
      },

      buyUpgrade: (id) => {
        const { game } = get();
        const result = purchaseUpgrade(game, config, id, computeModifiers(game, config));
        if (result.purchased) set({ game: result.state });
      },

      toggleAutomation: (id, enabled) => {
        set({ game: setAutomationEnabled(get().game, id, enabled) });
      },

      chooseStoryOption: (choice, now = Date.now()) => {
        set({ game: resolveChoice(get().game, config, choice, now) });
      },

      dismissStory: () => {
        set({ game: dismissActiveNode(get().game) });
      },

      ascendNow: (now = Date.now()) => {
        const { game } = get();
        const result = ascend(game, config, computeModifiers(game, config), now);
        if (result.gained.gt(0)) set({ game: result.state });
      },

      setBulkBuy: (option) => {
        const preferences = { ...get().preferences, bulkBuy: option };
        persistPreferences(preferences);
        set({ preferences });
      },

      setNotation: (notation) => {
        const preferences = { ...get().preferences, notation };
        persistPreferences(preferences);
        set({ preferences, formatting: formattingFor(config, preferences) });
      },

      exportSaveString: () => exportSave(get().game, Date.now()),

      importSaveString: (input) => {
        const result = importSave(input, config, Date.now());
        if (result.state === null) {
          set({ lastImport: result.outcome });
          return false;
        }
        // Replace wholesale and flush immediately: a half-applied import would
        // be worse than a refused one.
        set({ game: result.state, pendingOffline: null, lastImport: result.outcome });
        throttled.flush();
        return true;
      },

      acknowledgeOffline: () => {
        set({ pendingOffline: null });
      },

      hardReset: (now = Date.now()) => {
        set({ game: createInitialState(config, now), pendingOffline: null });
        throttled.clear(config.persistence.storageKey);
      },

      saveNow: () => {
        throttled.flush();
      },
    }),
    {
      name: config.persistence.storageKey,
      version: CURRENT_SAVE_VERSION,
      storage: saveStorage,
      // Only the game state is persisted here; preferences live under their
      // own key and session flags are not persisted at all.
      partialize: (store) => serializeGameState(store.game),
      /**
       * Persisted values are strings, never `Decimal`. Reviving here — instead
       * of letting zustand shallow-merge — is what keeps a raw serialized state
       * from ever reaching the engine.
       */
      merge: (persisted, current) => ({
        ...current,
        game: deserializeGameState(persisted, config, Date.now()),
      }),
      /**
       * The storage adapter is synchronous, so zustand hydrates *during*
       * `create(...)`, when `useGameStore` is still in its temporal dead zone.
       * Touching it here directly throws, zustand swallows the error, and the
       * app sits on its loading state forever. Deferring by one microtask runs
       * after the binding exists, and behaves identically should the storage
       * ever become asynchronous.
       */
      onRehydrateStorage: () => () => {
        queueMicrotask(() => {
          useGameStore.setState({ hydrated: true });
          useGameStore.getState().advanceTo(Date.now());
        });
      },
    },
  ),
);

/** Flushes any pending save. Call before the app loses focus. */
export function flushSave(): void {
  throttled.flush();
}

export { config as gameConfig };
