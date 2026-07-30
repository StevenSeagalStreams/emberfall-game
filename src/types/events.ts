import type { EffectDef } from './effects';

export interface ProceduralChoiceTemplate {
  readonly id: string;
  readonly text: string;
  readonly flavour: string | null;
  readonly effects: readonly EffectDef[];
}

/**
 * A weighted entry in the procedural event table.
 *
 * `minTier`/`maxTier` bound where the entry is eligible; `weight` is its
 * relative chance among everything else eligible at that tier.
 */
export interface ProceduralEventTemplate {
  readonly id: string;
  readonly weight: number;
  readonly minTier: number;
  readonly maxTier: number;
  readonly title: string;
  readonly speaker: string | null;
  readonly body: string;
  readonly choices: readonly ProceduralChoiceTemplate[];
}

export interface EventTierConfigDef {
  readonly exponentBase: number;
  readonly exponentStep: number;
  readonly minTier: number;
}
