import { TEST_CONFIG } from '../../testing/testConfig';
import {
  defaultPreferences,
  deserializePreferences,
  formattingFor,
  isNotation,
  serializePreferences,
} from '../preferences';

const config = TEST_CONFIG;

describe('preferences', () => {
  it('defaults to the configured formatting and bulk-buy option', () => {
    const defaults = defaultPreferences(config);
    expect(defaults.notation).toBe(config.formatting.notation);
    expect(defaults.bulkBuy).toBe(config.bulkBuy.defaultOption);
  });

  it('round-trips', () => {
    const preferences = { notation: 'scientific' as const, bulkBuy: 100 };
    expect(deserializePreferences(serializePreferences(preferences), config)).toEqual(preferences);
  });

  it('falls back on missing, empty or malformed storage', () => {
    const defaults = defaultPreferences(config);
    for (const raw of [null, '', '{not json', '"a string"', '[]', 'null']) {
      expect(deserializePreferences(raw, config)).toEqual(defaults);
    }
  });

  it('rejects an unknown notation without discarding the rest', () => {
    const stored = JSON.stringify({ notation: 'hieroglyphics', bulkBuy: 10 });
    const result = deserializePreferences(stored, config);
    expect(result.notation).toBe(config.formatting.notation);
    expect(result.bulkBuy).toBe(10);
  });

  it('rejects a bulk-buy value the config does not offer', () => {
    const stored = JSON.stringify({ notation: 'standard', bulkBuy: 999 });
    expect(deserializePreferences(stored, config).bulkBuy).toBe(config.bulkBuy.defaultOption);
  });

  it('recognises exactly the supported notations', () => {
    expect(isNotation('standard')).toBe(true);
    expect(isNotation('scientific')).toBe(true);
    expect(isNotation('engineering')).toBe(true);
    expect(isNotation('roman')).toBe(false);
    expect(isNotation(42)).toBe(false);
  });
});

describe('formattingFor', () => {
  it('returns the config object unchanged when nothing differs', () => {
    const preferences = defaultPreferences(config);
    expect(formattingFor(config, preferences)).toBe(config.formatting);
  });

  it('overrides only the notation', () => {
    const result = formattingFor(config, { notation: 'scientific', bulkBuy: 1 });
    expect(result.notation).toBe('scientific');
    expect(result.decimalPlaces).toBe(config.formatting.decimalPlaces);
    expect(result.suffixSeparator).toBe(config.formatting.suffixSeparator);
  });

  it('never mutates the shared config', () => {
    formattingFor(config, { notation: 'engineering', bulkBuy: 1 });
    expect(config.formatting.notation).toBe('standard');
  });
});
