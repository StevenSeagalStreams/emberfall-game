import type { FormattingConfigDef, GameConfig, NumberNotation } from '../types/defs';

/**
 * Display preferences.
 *
 * Deliberately *not* part of the save file: they describe how the player wants
 * numbers drawn, not what they have achieved. Keeping them out means changing a
 * display option never requires a save migration, and a corrupt preference can
 * never cost someone their run.
 */
export interface Preferences {
  readonly notation: NumberNotation;
  readonly bulkBuy: number;
}

export const PREFERENCES_KEY = 'emberfall.preferences.v1';

export function defaultPreferences(config: GameConfig): Preferences {
  return {
    notation: config.formatting.notation,
    bulkBuy: config.bulkBuy.defaultOption,
  };
}

const NOTATIONS: readonly NumberNotation[] = ['standard', 'scientific', 'engineering'];

export function isNotation(value: unknown): value is NumberNotation {
  return typeof value === 'string' && (NOTATIONS as readonly string[]).includes(value);
}

export const NOTATION_OPTIONS: readonly { readonly value: NumberNotation; readonly label: string }[] =
  [
    { value: 'standard', label: 'Suffixes' },
    { value: 'scientific', label: 'Scientific' },
    { value: 'engineering', label: 'Engineering' },
  ];

export function serializePreferences(preferences: Preferences): string {
  return JSON.stringify(preferences);
}

/** Never throws; anything unreadable falls back to the configured defaults. */
export function deserializePreferences(raw: string | null, config: GameConfig): Preferences {
  const fallback = defaultPreferences(config);
  if (raw === null || raw.length === 0) return fallback;

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return fallback;
  }
  if (typeof parsed !== 'object' || parsed === null) return fallback;

  const candidate = parsed as { notation?: unknown; bulkBuy?: unknown };
  const bulkBuy =
    typeof candidate.bulkBuy === 'number' && config.bulkBuy.options.includes(candidate.bulkBuy)
      ? candidate.bulkBuy
      : fallback.bulkBuy;

  return {
    notation: isNotation(candidate.notation) ? candidate.notation : fallback.notation,
    bulkBuy,
  };
}

/** The formatting config the UI should actually use, given a preference. */
export function formattingFor(
  config: GameConfig,
  preferences: Preferences,
): FormattingConfigDef {
  if (preferences.notation === config.formatting.notation) return config.formatting;
  return { ...config.formatting, notation: preferences.notation };
}
