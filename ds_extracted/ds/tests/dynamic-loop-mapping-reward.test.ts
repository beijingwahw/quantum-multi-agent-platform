import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  evaluateDynamicLoopMappingReward,
  type DynamicLoopMappingRewardRequest,
} from '../src/research/dynamic-loop-mapping-reward.js';
const f = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
const base: DynamicLoopMappingRewardRequest = {
  qubits: 2,
  edges: [[0, 1]],
  exitLayout: [0, 1],
  initial: [{ representativeId: 'A', probability: f(1) }],
  maxRationalBits: 256,
  representatives: [
    {
      id: 'A',
      layout: [0, 1],
      bodySwaps: 2,
      outcomes: [
        {
          id: 'stay',
          probability: f(1, 2),
          bodyOutputLayout: [1, 0],
          nextRepresentativeId: 'A',
          repair: [[0, 1]],
        },
        {
          id: 'toB',
          probability: f(1, 2),
          bodyOutputLayout: [1, 0],
          nextRepresentativeId: 'B',
          repair: [],
        },
      ],
    },
    {
      id: 'B',
      layout: [1, 0],
      bodySwaps: 3,
      outcomes: [
        {
          id: 'stay',
          probability: f(1, 4),
          bodyOutputLayout: [0, 1],
          nextRepresentativeId: 'B',
          repair: [[0, 1]],
        },
        {
          id: 'exit',
          probability: f(3, 4),
          bodyOutputLayout: [0, 1],
          nextRepresentativeId: null,
          repair: [],
        },
      ],
    },
  ],
};
test('exact expected visits and swap costs differ from one-per-body accounting', () => {
  const e = evaluateDynamicLoopMappingReward(base);
  assert.equal(e.status, 'exact-absorbing-reward');
  assert.deepEqual(e.expected?.iterations, f(10, 3));
  assert.deepEqual(e.expected?.swaps, f(28, 3));
  assert.deepEqual(e.expected?.visits, [
    { representativeId: 'A', expectedVisits: f(2) },
    { representativeId: 'B', expectedVisits: f(4, 3) },
  ]);
  assert.deepEqual(e.expected?.exitMass, f(1));
});
test('reachable closed classes fail closed, unreachable closed classes excluded but all zero-probability repairs replayed', () => {
  const trap = {
    ...base.representatives[1]!,
    outcomes: [
      { ...base.representatives[1]!.outcomes[0]!, probability: f(1) },
      { ...base.representatives[1]!.outcomes[1]!, probability: f(0) },
    ],
  };
  assert.equal(
    evaluateDynamicLoopMappingReward({ ...base, representatives: [base.representatives[0]!, trap] })
      .status,
    'positive-probability-nontermination',
  );
  const safe = {
    ...base.representatives[0]!,
    outcomes: [
      { ...base.representatives[0]!.outcomes[0]!, probability: f(0) },
      { ...base.representatives[0]!.outcomes[1]!, probability: f(0) },
      {
        id: 'exit',
        probability: f(1),
        bodyOutputLayout: [0, 1],
        nextRepresentativeId: null,
        repair: [],
      },
    ],
  };
  const e = evaluateDynamicLoopMappingReward({ ...base, representatives: [safe, trap] });
  assert.deepEqual(e.expected?.iterations, f(1));
  assert.equal(e.witnessedOutcomes, 5);
  assert.throws(
    () =>
      evaluateDynamicLoopMappingReward({
        ...base,
        representatives: [
          { ...safe, outcomes: [{ ...safe.outcomes[0]!, repair: [] }, ...safe.outcomes.slice(1)] },
          trap,
        ],
      }),
    /Repair does not reach/,
  );
});
