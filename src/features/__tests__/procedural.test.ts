import { EVENT_TEMPLATES, EVENT_TIER } from '../../data/events';
import { GAME_CONFIG } from '../../data/config';
import { createInitialState } from '../gameState';
import {
  applyProceduralEvents,
  buildProceduralNode,
  eligibleTemplates,
  isProceduralNodeId,
  milestoneTier,
  parseProceduralNodeId,
  proceduralNodeId,
  selectTemplate,
} from '../story/procedural';
import { resolveNode } from '../story/story';
import { D } from '../../math/decimal';
import type { GameState } from '../../types/state';

const config = GAME_CONFIG;
const NOW = 1_700_000_000_000;

const base = (): GameState => createInitialState(config, NOW);

/** A run state with the given lifetime/run ember total. */
function runWith(amount: string, rebirthCount = 0): GameState {
  const state = base();
  const ember = state.resources.ember;
  if (ember === undefined) throw new Error('ember missing');
  return {
    ...state,
    resources: {
      ...state.resources,
      ember: { ...ember, amount: D(amount), lifetimeEarned: D(amount), runEarned: D(amount) },
    },
    prestige: { ...state.prestige, count: rebirthCount },
  };
}

describe('milestoneTier', () => {
  it('is 0 before anything has been earned', () => {
    expect(milestoneTier(base(), config)).toBe(0);
  });

  it('advances one tier per power of ten', () => {
    // exponentBase 2, step 1: 1e2 -> tier 1, 1e3 -> tier 2, ...
    expect(milestoneTier(runWith('1e2'), config)).toBe(1);
    expect(milestoneTier(runWith('1e3'), config)).toBe(2);
    expect(milestoneTier(runWith('1e6'), config)).toBe(5);
  });

  it('never goes negative for tiny amounts', () => {
    expect(milestoneTier(runWith('1'), config)).toBe(0);
    expect(milestoneTier(runWith('0'), config)).toBe(0);
  });

  it('handles values far past Number range', () => {
    expect(milestoneTier(runWith('1e100'), config)).toBe(99);
  });
});

describe('procedural node ids', () => {
  it('round-trips', () => {
    const id = proceduralNodeId(3, 7);
    expect(parseProceduralNodeId(id)).toEqual({ rebirthCount: 3, tier: 7 });
    expect(isProceduralNodeId(id)).toBe(true);
  });

  it('rejects authored and malformed ids', () => {
    for (const id of ['ch1.ignition', 'proc:1', 'proc:a:b', 'proc:-1:2', 'proc:1:2:3', '']) {
      expect(parseProceduralNodeId(id)).toBeNull();
      expect(isProceduralNodeId(id)).toBe(false);
    }
  });
});

describe('selectTemplate', () => {
  it('is deterministic for a given (run, tier)', () => {
    for (const tier of [3, 5, 8, 12]) {
      const first = selectTemplate(2, tier);
      const second = selectTemplate(2, tier);
      expect(first?.id).toBe(second?.id);
    }
  });

  it('only ever picks a template eligible at that tier', () => {
    for (let tier = EVENT_TIER.minTier; tier < 40; tier += 1) {
      for (let run = 0; run < 12; run += 1) {
        const template = selectTemplate(run, tier);
        if (template === null) continue;
        expect(tier).toBeGreaterThanOrEqual(template.minTier);
        expect(tier).toBeLessThanOrEqual(template.maxTier);
      }
    }
  });

  it('gives different runs different events at the same tier', () => {
    const picks = new Set(
      Array.from({ length: 30 }, (_unused, run) => selectTemplate(run, 6)?.id),
    );
    expect(picks.size).toBeGreaterThan(1);
  });

  it('returns null when no template is eligible', () => {
    expect(selectTemplate(0, 0)).toBeNull();
    expect(eligibleTemplates(0)).toHaveLength(0);
  });

  it('has at least one eligible template at every tier the game can fire', () => {
    for (let tier = EVENT_TIER.minTier; tier < 60; tier += 1) {
      expect(eligibleTemplates(tier).length).toBeGreaterThan(0);
    }
  });
});

describe('buildProceduralNode', () => {
  it('rebuilds the identical node from the id alone', () => {
    const id = proceduralNodeId(4, 6);
    expect(buildProceduralNode(id)).toEqual(buildProceduralNode(id));
  });

  it('produces a usable StoryNode', () => {
    const node = buildProceduralNode(proceduralNodeId(1, 5));
    expect(node).not.toBeNull();
    if (node === null) return;
    expect(node.id).toBe(proceduralNodeId(1, 5));
    expect(node.trigger).toBeNull();
    expect(node.choices.length).toBeGreaterThan(0);
    expect(node.body.length).toBeGreaterThan(0);
  });

  it('returns null for ids that are not procedural', () => {
    expect(buildProceduralNode('ch1.ignition')).toBeNull();
    expect(buildProceduralNode('garbage')).toBeNull();
  });

  it('is resolvable through the shared node resolver', () => {
    const id = proceduralNodeId(2, 5);
    expect(resolveNode(id, config)?.id).toBe(id);
    expect(resolveNode('ch1.ignition', config)?.title).toBe('Ignition');
    expect(resolveNode('nope', config)).toBeNull();
  });
});

describe('applyProceduralEvents', () => {
  it('does nothing below the minimum tier', () => {
    const state = runWith('1e2');
    const result = applyProceduralEvents(state, config);
    expect(result.queued).toBeNull();
    expect(result.state).toBe(state);
  });

  it('queues one event when a new tier is reached', () => {
    const state = runWith('1e5');
    const result = applyProceduralEvents(state, config);
    expect(result.queued).not.toBeNull();
    expect(result.state.story.activeNode).toBe(result.queued);
    expect(result.state.story.lastEventTier).toBe(milestoneTier(state, config));
  });

  it('does not re-fire for the same tier', () => {
    const first = applyProceduralEvents(runWith('1e5'), config);
    const second = applyProceduralEvents(first.state, config);
    expect(second.queued).toBeNull();
    expect(second.state).toBe(first.state);
  });

  it('fires again once the next tier is reached', () => {
    const first = applyProceduralEvents(runWith('1e5'), config);
    const grown = {
      ...first.state,
      resources: {
        ...first.state.resources,
        ember: {
          ...first.state.resources.ember,
          amount: D('1e8'),
          lifetimeEarned: D('1e8'),
          runEarned: D('1e8'),
          unlocked: true,
        },
      },
    } as GameState;
    const second = applyProceduralEvents(grown, config);
    expect(second.queued).not.toBeNull();
    expect(second.queued).not.toBe(first.queued);
  });

  it('skips straight to the current tier after a long absence', () => {
    // Jumping many powers of ten at once must not queue one event per tier.
    const result = applyProceduralEvents(runWith('1e30'), config);
    expect(result.state.story.queue.length + (result.state.story.activeNode === null ? 0 : 1)).toBe(
      1,
    );
    expect(result.state.story.lastEventTier).toBe(29);
  });

  it('is reproducible — the same run reaching the same tier gets the same event', () => {
    const once = applyProceduralEvents(runWith('1e9', 3), config);
    const twice = applyProceduralEvents(runWith('1e9', 3), config);
    expect(once.queued).toBe(twice.queued);
    expect(buildProceduralNode(once.queued ?? '')).toEqual(
      buildProceduralNode(twice.queued ?? ''),
    );
  });

  it('gives different runs different events at the same tier', () => {
    const runZero = applyProceduralEvents(runWith('1e9', 0), config).queued;
    const runFive = applyProceduralEvents(runWith('1e9', 5), config).queued;
    expect(runZero).not.toBe(runFive);
  });
});

describe('event table data', () => {
  it('has positive weights and sane tier bounds', () => {
    for (const template of EVENT_TEMPLATES) {
      expect(template.weight).toBeGreaterThan(0);
      expect(template.minTier).toBeLessThanOrEqual(template.maxTier);
      expect(template.choices.length).toBeGreaterThan(0);
    }
  });

  it('has unique ids', () => {
    const ids = EVENT_TEMPLATES.map((template) => template.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('gives every choice a unique id within its event', () => {
    for (const template of EVENT_TEMPLATES) {
      const ids = template.choices.map((choice) => choice.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });
});
