import type { GameConfig } from '../types/defs';
import type { GameState } from '../types/state';
import { type LoadResult, encodeSave, loadSave } from './persistence';

/**
 * Save export/import as a single pasteable string.
 *
 * The payload is the ordinary save JSON, base64-encoded so it survives being
 * copied through chat apps, notes and text fields that would otherwise mangle
 * quotes and newlines. It is *encoding, not encryption* — anyone can decode and
 * edit it, which is why `loadSave` re-validates everything on the way back in
 * rather than trusting the contents.
 */
const PREFIX = 'EMBERFALL-';

/** UTF-8 safe base64, avoiding the btoa/atob Latin-1 restriction. */
function toBase64(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function fromBase64(input: string): string {
  const binary = atob(input);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return new TextDecoder().decode(bytes);
}

export function exportSave(state: GameState, savedAt: number): string {
  return `${PREFIX}${toBase64(encodeSave(state, savedAt))}`;
}

export type ImportOutcome = LoadResult['outcome'] | 'malformed';

export interface ImportResult {
  readonly state: GameState | null;
  readonly outcome: ImportOutcome;
}

/**
 * Decodes a pasted save string.
 *
 * Never throws and never partially applies: either a complete, validated state
 * comes back, or `state` is `null` and the caller keeps the run it already had.
 * That matters more here than anywhere else in the save path — importing over a
 * live game is destructive if it half-succeeds.
 */
export function importSave(input: string, config: GameConfig, now: number): ImportResult {
  const trimmed = input.trim();
  if (trimmed.length === 0) return { state: null, outcome: 'malformed' };

  const body = trimmed.startsWith(PREFIX) ? trimmed.slice(PREFIX.length) : trimmed;

  let json: string;
  try {
    json = fromBase64(body);
  } catch {
    return { state: null, outcome: 'malformed' };
  }

  const result = loadSave(json, config, now);
  // `loadSave` falls back to a fresh game on failure; for an import that is the
  // wrong answer, so anything short of a real load is reported as a refusal.
  if (result.outcome === 'loaded' || result.outcome === 'migrated') {
    return { state: result.state, outcome: result.outcome };
  }
  return { state: null, outcome: result.outcome };
}
