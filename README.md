# Emberfall

An idle/incremental mobile game: infinite progression (prestige resets,
exponential scaling) wrapped around a data-driven narrative that reacts to how
the run is going.

The world went out. You are holding the last of it.

## Stack

React Native + Expo (managed) · TypeScript strict · Zustand + `persist` ·
`react-native-mmkv` · `break_infinity.js` · Jest + ts-jest

## Running it

```bash
npm install
npm run web        # play in a browser — no native toolchain needed
npx tsc --noEmit   # typecheck
npm test           # 285 Jest tests
```

### Expo Go does not work, by design

The locked stack includes `react-native-mmkv`, which is backed by
`react-native-nitro-modules` — native code that Expo Go does not bundle. No
version of Expo Go can run this app. The options are:

| How | Command | Persistence |
| --- | --- | --- |
| **Browser** (fastest) | `npm run web` | Yes — MMKV uses `localStorage` on web |
| **Dev build** (real device) | `npx expo run:android` / `run:ios` | Yes — native MMKV |

Storage degrades rather than crashes: if the native module is missing, the game
runs on an in-memory store and the debug panel says so plainly instead of
letting saves vanish silently.

## Architecture

```
src/
  engine/     tick loop, offline catch-up, time-drift handling   (pure TS)
  features/
    idle/       resources, generators, automation
    upgrades/   upgrade tree, cost curves, derived modifiers
    prestige/   ascension, persistent meta-currency
    story/      narrative triggers, choices, branching
  math/       Decimal helpers, number formatting, scaling formulas
  data/       every balance value, definition, and story node
  store/      Zustand store, MMKV persistence, save versioning
  components/ presentational UI
  screens/    tab screens and the root screen
  hooks/      useGameLoop — drives the engine, holds no game logic
  types/      shared interfaces
```

## Procedural events

Beyond the authored chapters, each run generates milestone events. Selection is
seeded by `(rebirthCount, milestoneTier)` and nothing else, so a run always
meets the same events in the same order — reproducible in tests and stable
across reloads — while different runs diverge.

Generated events are **not stored**. The node id `proc:{run}:{tier}` *is* the
seed, so the event is re-derived on demand. Saves stay small and retuning the
tables in `src/data/events.ts` retroactively applies to existing saves, exactly
as it does for every other piece of derived data.

`Math.random()` appears nowhere in the codebase; `src/math/rng.ts` is a
mulberry32 generator that takes its seed as an argument.

## Save export/import

Settings offers a pasteable `EMBERFALL-…` string: the ordinary save JSON,
base64 encoded so it survives copy/paste through apps that mangle quotes and
newlines. It is *encoding, not encryption* — anyone can decode and edit it,
which is why import re-validates everything rather than trusting it.

Import is all-or-nothing. Anything short of a clean load returns no state at
all and leaves the current run untouched: silently falling back to "a fresh
game" while overwriting a live save would be the worst possible outcome.

## Performance

Measured on the shipping config, not assumed:

- `computeModifiers` is memoised on the state object (a `WeakMap`, exact
  because state is immutable and replaced each tick): **13.5µs → 0.5µs**. The
  UI reads it many times per render, so this is the hot path.
- `serializeGameState` costs **25µs**. Zustand's `persist` runs it on every
  `set`, i.e. 4x/second — about 0.01% of a core. It was worth measuring before
  optimising; it did not need optimising. Disk writes are throttled separately
  to once per 10s and flushed on backgrounding.

### The rules this codebase actually enforces

**Engine/UI separation is absolute.** `src/engine/`, `src/features/`,
`src/math/`, `src/data/` and `src/types/` import no React, no React Native, no
Zustand. `useGameLoop` decides *when* the engine runs and supplies the clock;
it contains no game logic. This is checked by
`src/engine/__tests__/architecture.test.ts`, not left to discipline.

**Determinism.** Engine functions are pure functions of
`(state, elapsedMs, config)`. No engine or feature file calls `Date.now()` —
time is always a parameter, which is why offline progress is testable at all.
The same test file enforces that too.

**Data-driven.** Balance values, unlock gates, upgrade effects and story
triggers are typed config objects in `src/data/`. Logic files contain no magic
numbers: gates are `ConditionDef` values and bonuses are `EffectDef` values,
both interpreted by a single evaluator.

**Story text is templated.** Node and choice text runs through `interpolate`,
which resolves `{rebirthCount}`, `{resource:id}`, `{lifetime:id}`, `{run:id}`,
`{owned:generatorId}` and `{shards}` against live state — so a beat that
repeats after ascension reads differently each run. Unknown tokens are left
visible rather than blanked, making an authoring typo obvious.

**Every big number is a `Decimal`.** Resources, costs, rates and generator
counts are `break_infinity.js` values. Raw `number` is reserved for UI-only
quantities (durations, upgrade levels, progress fractions).

## Save files

The save is `{ version, savedAt, state }`, with every `Decimal` written as a
string.

`Decimal` does not survive a JSON round-trip. It *stringifies* fine — the class
defines `toJSON` — which is the trap: the value comes back as a plain string
with no methods, and the first `.mul()` on it throws. `deserializeGameState` is
the single place strings become `Decimal` again, and nothing else may spread
persisted data into live state.

Changing the *shape* of persisted state requires bumping
`CURRENT_SAVE_VERSION` and adding a migration keyed by the version it upgrades
from; migrations are walked one step at a time. Adding new content does **not**
need a migration — saves are layered onto a state built from the current
config, so new definitions arrive at their defaults and removed ones are
dropped.

Loading never throws. A missing, malformed, or future-versioned save falls back
to a new run and reports which happened, rather than failing silently.

## Progression

Seven generator tiers across two resources (Embers, then Lumen), an upgrade
tree spanning production, automation, prestige and story-gated unlocks, and
ascension: run totals convert to Ember Shards via
`gain = (runTotal / divisor) ^ exponent`, and shards grant a permanent
production bonus.

Ascension keeps persistent resources, persistent (shard-bought) upgrades,
lifetime totals, story flags and choice history. It clears the run: balances,
generators, non-persistent upgrades and per-run totals.

Unlock gates deliberately use **run-scoped** totals. Lifetime-scoped gates
survive ascension, which would leave every later run instantly unlocked —
`lifetimeResourceAtLeast` still exists for the cases that genuinely want that
(story beats you should not re-read).

### Offline progress

`calculateOfflineProgress(state, elapsedMs, config)` simulates time away in
fixed steps rather than integrating it in one jump, so autobuyers compound
while away exactly as they would online, scaled by the offline efficiency
(default 50%). It is capped at 8 hours, and the UI reports what the cap
discarded instead of quietly rounding it away.

Gaps beyond 5 seconds are routed to the offline path rather than becoming one
giant tick. The drift threshold and the offline minimum are independent config
values, so `advance` falls back to a normal tick when offline declines a gap —
they can be tuned apart without opening a window where elapsed time vanishes.

A backward-moving clock awards nothing and simply resynchronises, so winding
the device clock back and forth cannot be farmed.

## Tests

285 Jest tests, concentrated on the risky parts: Decimal precision and
serialization, number formatting, cost-curve inversion (`bulkCost` and
`maxAffordable` are checked as exact inverses), tick determinism, offline
catch-up, prestige, save migration, seeded-RNG reproducibility, save
export/import, and the architecture rules above.

Engine tests run against a small fixture config in `src/testing/`, not the
shipping balance data — retuning the game cannot turn a determinism regression
into a green test run.
