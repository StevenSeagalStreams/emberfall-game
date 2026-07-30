import type { ProceduralEventTemplate } from '../types/events';
import { GENERATOR_IDS } from './generators';
import { RESOURCE_IDS } from './resources';

/**
 * Milestone tiers are powers of ten of run-total embers. Tier 1 is the first
 * `1e{TIER_STEP}` embers earned in a run, tier 2 the next power, and so on.
 */
export const EVENT_TIER = {
  /** Run total for tier `n` is `10 ^ (base + step * n)`. */
  exponentBase: 2,
  exponentStep: 1,
  /** Below this tier nothing fires — the opening chapters cover early play. */
  minTier: 3,
} as const;

/**
 * Weighted event tables.
 *
 * Selection is seeded by `(rebirthCount, tier)`, so a given run always meets
 * the same events in the same order — reproducible in tests, and stable across
 * a reload — while different runs diverge.
 *
 * `minTier`/`maxTier` bound where an entry is eligible, which is how the tone
 * shifts as a run gets larger without needing separate tables.
 */
export const EVENT_TEMPLATES: readonly ProceduralEventTemplate[] = [
  {
    id: 'scavenger',
    weight: 30,
    minTier: 3,
    maxTier: 6,
    title: 'A Scavenger',
    speaker: null,
    body:
      'Someone has been following the warmth. They stop at the edge of the '
      + 'light with their hands open and empty. "I counted {owned:wickling} of '
      + 'those," they say. "I did not know there could be that many."',
    choices: [
      {
        id: 'share',
        text: 'Share the fire.',
        flavour: 'They stay. They are better at this than you are.',
        effects: [
          { kind: 'generatorProductionMultiplier', generator: GENERATOR_IDS.wickling, factor: '1.4' },
        ],
      },
      {
        id: 'trade',
        text: 'Trade for what they are carrying.',
        flavour: 'Ash, mostly. But some of it is still warm.',
        effects: [{ kind: 'grantResource', resource: RESOURCE_IDS.ember, amount: '5e3' }],
      },
    ],
  },
  {
    id: 'coldSnap',
    weight: 22,
    minTier: 3,
    maxTier: 8,
    title: 'Cold Snap',
    speaker: null,
    body:
      'The temperature drops the way a held breath does. Everything you have '
      + 'built — {run:ember} embers of it — pulls in tight and waits.',
    choices: [
      {
        id: 'bank',
        text: 'Bank the heat and wait it out.',
        flavour: 'It passes. Things that are banked properly usually survive.',
        effects: [{ kind: 'globalProductionMultiplier', factor: '1.12' }],
      },
      {
        id: 'burn',
        text: 'Burn harder against it.',
        flavour: 'Defiance is expensive and occasionally correct.',
        effects: [{ kind: 'resourceProductionAdditive', resource: RESOURCE_IDS.ember, amount: '2e3' }],
      },
    ],
  },
  {
    id: 'oldRoad',
    weight: 18,
    minTier: 4,
    maxTier: 9,
    title: 'The Old Road',
    speaker: 'Sella, ashwright',
    body:
      '"There was a road here," she says, scuffing grey. "It went somewhere. '
      + 'On run {rebirthCount} you might even find out where."',
    choices: [
      {
        id: 'follow',
        text: 'Follow it as far as the light reaches.',
        flavour: 'Not far. Farther than last time.',
        effects: [{ kind: 'globalCostMultiplier', factor: '0.93' }],
      },
      {
        id: 'stay',
        text: 'Stay and keep the fire fed.',
        flavour: 'The road will still be there. It has been patient so far.',
        effects: [{ kind: 'globalProductionMultiplier', factor: '1.15' }],
      },
    ],
  },
  {
    id: 'theHum',
    weight: 14,
    minTier: 6,
    maxTier: Number.POSITIVE_INFINITY,
    title: 'The Hum',
    speaker: 'A voice in the ash',
    body:
      '"You are loud now," it says. "{lifetime:ember} embers, all told. I can '
      + 'hear you from wherever it is I am. That is new."',
    choices: [
      {
        id: 'louder',
        text: 'Get louder.',
        flavour: 'Something enormous turns over in its sleep.',
        effects: [{ kind: 'globalProductionMultiplier', factor: '1.3' }],
      },
      {
        id: 'quieter',
        text: 'Go quiet for a while.',
        flavour: '"Sensible. Sensible is also a choice."',
        effects: [{ kind: 'prestigeGainMultiplier', factor: '1.08' }],
      },
    ],
  },
  {
    id: 'theOthers',
    weight: 10,
    minTier: 8,
    maxTier: Number.POSITIVE_INFINITY,
    title: 'The Others',
    speaker: 'A voice in the ash',
    body:
      '"You are not the first to get this far," it says. "You are the first to '
      + 'get this far {rebirthCount} times. I want to be clear that those are '
      + 'different achievements."',
    choices: [
      {
        id: 'ask',
        text: 'Ask what happened to them.',
        flavour: '"The same thing that happens to you. Just once."',
        effects: [{ kind: 'prestigeGainMultiplier', factor: '1.15' }],
      },
      {
        id: 'work',
        text: 'Do not ask.',
        flavour: 'The valley gets warmer. You do not look up.',
        effects: [{ kind: 'globalProductionMultiplier', factor: '1.4' }],
      },
    ],
  },
  {
    id: 'emberTide',
    weight: 8,
    minTier: 5,
    maxTier: Number.POSITIVE_INFINITY,
    title: 'Ember Tide',
    speaker: null,
    body:
      'For no reason anyone can name, the ash gives back. It comes up through '
      + 'the ground like a tide coming in, and it is warm, and it is yours.',
    choices: [
      {
        id: 'gather',
        text: 'Gather all of it.',
        flavour: 'You do not sleep. It is worth it.',
        effects: [{ kind: 'grantResource', resource: RESOURCE_IDS.ember, amount: '1e7' }],
      },
    ],
  },
  {
    id: 'quietRun',
    weight: 6,
    minTier: 3,
    maxTier: Number.POSITIVE_INFINITY,
    title: 'Nothing Happens',
    speaker: null,
    body:
      'Nothing happens for a long time. The fire burns. You watch it. This is '
      + 'the part nobody writes down, and it is most of it.',
    choices: [
      {
        id: 'rest',
        text: 'Let it be quiet.',
        flavour: 'Something in you unclenches slightly.',
        effects: [{ kind: 'offlineEfficiencyBonus', amount: 0.02 }],
      },
    ],
  },
];
