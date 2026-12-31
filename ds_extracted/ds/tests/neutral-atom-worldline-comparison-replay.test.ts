import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { NeutralAtomWorldlineRequest } from '../src/research/neutral-atom-worldline-ledger.js';
import { compareNeutralAtomWorldlines } from '../src/research/neutral-atom-worldline-comparison.js';
import { verifyNeutralAtomWorldlineComparison } from '../src/research/neutral-atom-worldline-comparison-replay.js';
const r: NeutralAtomWorldlineRequest = {
  contextId: 'world',
  programId: 'cz',
  modelId: 'declared',
  coordinateUnit: 'grid',
  tickUnit: 'tick',
  minimumSeparation: 1,
  maximumSpeedUnitsPerTick: 10,
  entanglingZoneMinimumX: 5,
  interactionRadius: 2,
  czPulseTicks: 1,
  cczPulseTicks: 2,
  transferOverheadTicksPerStroke: 0,
  initial: [
    { id: 'a', position: [0, 0] },
    { id: 'b', position: [0, 2] },
    { id: 'idle', position: [0, 8] },
  ],
  final: [
    { id: 'a', position: [0, 0] },
    { id: 'b', position: [0, 2] },
    { id: 'idle', position: [0, 8] },
  ],
  stages: [{ id: 's0', opcode: 'cz', groups: [['a', 'b']] }],
  steps: [
    {
      kind: 'stroke',
      startTick: 0,
      endTick: 1,
      moves: [
        { id: 'a', to: [5, 0] },
        { id: 'b', to: [5, 2] },
      ],
    },
    { kind: 'pulse', startTick: 1, endTick: 2, stageId: 's0' },
    {
      kind: 'stroke',
      startTick: 2,
      endTick: 3,
      moves: [
        { id: 'a', to: [0, 0] },
        { id: 'b', to: [0, 2] },
      ],
    },
  ],
  costScale: 1000,
  transferLogLossUnits: 3,
  atomTickLogLossUnits: 2,
  czLogLossUnits: 7,
  cczLogLossUnits: 10,
  maxWork: 10000,
};

test('matched complete worldlines independently replay robust cost bounds and reject forged extrema', () => {
  const baseline = {
    ...r,
    steps: [
      { ...r.steps[0]!, startTick: 0, endTick: 4 },
      { ...r.steps[1]!, startTick: 4, endTick: 5 },
      { ...r.steps[2]!, startTick: 5, endTick: 10 },
    ],
  };
  const q = {
    baseline,
    candidate: r,
    transferLossRange: [2, 4] as const,
    atomTickLossRange: [1, 3] as const,
  };
  const e = compareNeutralAtomWorldlines(q);
  assert.equal(e.decision, 'candidate-robustly-better');
  assert.equal(verifyNeutralAtomWorldlineComparison(q, e).valid, true);
  assert.equal(
    verifyNeutralAtomWorldlineComparison(q, { ...e, calibrationGainLowerUnits: '1000' }).valid,
    false,
  );
  const reverse = { ...q, baseline: q.candidate, candidate: q.baseline };
  assert.equal(
    verifyNeutralAtomWorldlineComparison(reverse, compareNeutralAtomWorldlines(reverse)).valid,
    true,
  );
  assert.equal(
    verifyNeutralAtomWorldlineComparison({ ...q, candidate: { ...r, programId: 'unmatched' } }, e)
      .valid,
    false,
  );
});
