import { EVENT_TEMPLATES, EVENT_TIER } from '../../data/events';
import { type Weighted, createRng, seedFrom, weightedPick } from '../../math/rng';
import type { GameConfig, StoryNode } from '../../types/defs';
import type { ProceduralEventTemplate } from '../../types/events';
import type { StoryNodeId } from '../../types/ids';
import type { GameState } from '../../types/state';

const PREFIX = 'proc';

/**
 * Procedural nodes are identified by `proc:{run}:{tier}` and are *not* stored.
 * The id is the whole seed: re-deriving from it reproduces the identical node
 * forever, so saves stay small and rebalancing the tables is retroactive — the
 * same rule the rest of the game follows for derived data.
 */
export function proceduralNodeId(rebirthCount: number, tier: number): StoryNodeId {
  return `${PREFIX}:${rebirthCount}:${tier}`;
}

export interface ProceduralNodeKey {
  readonly rebirthCount: number;
  readonly tier: number;
}

export function parseProceduralNodeId(id: StoryNodeId): ProceduralNodeKey | null {
  const parts = id.split(':');
  if (parts.length !== 3 || parts[0] !== PREFIX) return null;
  const rebirthCount = Number(parts[1]);
  const tier = Number(parts[2]);
  if (!Number.isInteger(rebirthCount) || !Number.isInteger(tier)) return null;
  if (rebirthCount < 0 || tier < 0) return null;
  return { rebirthCount, tier };
}

export function isProceduralNodeId(id: StoryNodeId): boolean {
  return parseProceduralNodeId(id) !== null;
}

/**
 * Milestone tier of the current run: how many powers of ten of the prestige
 * source resource it has produced, offset by the configured base.
 *
 * Returns 0 before the first tier is reached, so "no tier yet" and "tier zero"
 * are the same thing and callers need no special case.
 */
export function milestoneTier(state: GameState, config: GameConfig): number {
  const runTotal = state.resources[config.prestige.sourceResource]?.runEarned;
  if (runTotal === undefined || runTotal.lte(0)) return 0;

  const exponent = runTotal.log10();
  if (!Number.isFinite(exponent)) return 0;

  const tier = Math.floor((exponent - EVENT_TIER.exponentBase) / EVENT_TIER.exponentStep) + 1;
  return Math.max(0, tier);
}

/** Templates eligible at a tier. */
export function eligibleTemplates(tier: number): readonly ProceduralEventTemplate[] {
  return EVENT_TEMPLATES.filter(
    (template) => tier >= template.minTier && tier <= template.maxTier,
  );
}

/**
 * Picks the template for `(rebirthCount, tier)`.
 *
 * The seed comes only from those two numbers, so the choice is stable no matter
 * when it is evaluated — during a tick, during offline catch-up, or in a test.
 */
export function selectTemplate(
  rebirthCount: number,
  tier: number,
): ProceduralEventTemplate | null {
  const eligible = eligibleTemplates(tier);
  if (eligible.length === 0) return null;

  const weighted: readonly Weighted<ProceduralEventTemplate>[] = eligible.map((template) => ({
    value: template,
    weight: template.weight,
  }));
  return weightedPick(weighted, createRng(seedFrom(rebirthCount, tier)));
}

/**
 * Builds the `StoryNode` for a procedural id, or `null` if the id names no
 * eligible event. Text stays templated — `interpolate` resolves it at render
 * time against live state, exactly like authored nodes.
 */
export function buildProceduralNode(id: StoryNodeId): StoryNode | null {
  const key = parseProceduralNodeId(id);
  if (key === null) return null;

  const template = selectTemplate(key.rebirthCount, key.tier);
  if (template === null) return null;

  return {
    id,
    chapter: key.tier,
    title: template.title,
    speaker: template.speaker,
    body: template.body,
    // Procedural nodes are queued explicitly by the tier check, never by the
    // authored-trigger sweep.
    trigger: null,
    repeatAfterPrestige: false,
    choices: template.choices.map((choice) => ({
      id: choice.id,
      text: choice.text,
      flavour: choice.flavour,
      requires: null,
      effects: choice.effects,
      nextNode: null,
    })),
  };
}

export interface ProceduralResult {
  readonly state: GameState;
  readonly queued: StoryNodeId | null;
}

/**
 * Queues a procedural event when the run crosses into a new milestone tier.
 *
 * Only the newest tier fires, and `lastEventTier` jumps straight to the current
 * tier: returning from a long absence should not dump one event per skipped
 * power of ten into the queue.
 */
export function applyProceduralEvents(
  state: GameState,
  config: GameConfig,
): ProceduralResult {
  const tier = milestoneTier(state, config);
  if (tier < EVENT_TIER.minTier || tier <= state.story.lastEventTier) {
    return { state, queued: null };
  }

  const id = proceduralNodeId(state.prestige.count, tier);
  if (buildProceduralNode(id) === null) {
    // No eligible template: still advance the marker so the tier is not
    // retried every tick for the rest of the run.
    return { state: { ...state, story: { ...state.story, lastEventTier: tier } }, queued: null };
  }

  const queue = [...state.story.queue, id];
  const activeNode = state.story.activeNode ?? queue.shift() ?? null;

  return {
    state: {
      ...state,
      story: { ...state.story, queue, activeNode, lastEventTier: tier },
    },
    queued: id,
  };
}
