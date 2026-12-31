import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { NeutralAtomWorldlineRequest } from '../src/research/neutral-atom-worldline-ledger.js';
import { optimizeNeutralAtomPlacementBank } from '../src/research/neutral-atom-placement-bank.js';
import { verifyNeutralAtomPlacementBank } from '../src/research/neutral-atom-placement-bank-replay.js';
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

test('actual raw finite-bank candidate evidence independently establishes original ranking and ties', () => {
  const { steps: _steps, ...model } = r;
  const placements = (x: number) => [
    {
      stageId: 's0',
      atoms: [
        { id: 'a', position: [x, 0] as const },
        { id: 'b', position: [x, 2] as const },
        { id: 'idle', position: [0, 8] as const },
      ],
    },
  ];
  const q = {
    bankId: 'fixed',
    model,
    maxSearchWork: 100000,
    maxReplayBudget: 30000,
    includeCandidateEvidence: true,
    candidates: [
      { id: 'far', placements: placements(15) },
      { id: 'near', placements: placements(5) },
      { id: 'tie', placements: placements(6) },
    ],
  };
  const e = optimizeNeutralAtomPlacementBank(q);
  assert.equal(e.bestId, 'near');
  assert.deepEqual(e.ties, ['near', 'tie']);
  const verified = verifyNeutralAtomPlacementBank(q, e, 100000);
  assert.equal(verified.valid, true, verified.error ?? 'failed');
  assert.equal(verifyNeutralAtomPlacementBank(q, e, 1).status, 'independent-work-exhausted');
  assert.equal(verifyNeutralAtomPlacementBank(q, { ...e, bestId: 'far' }, 100000).valid, false);
  const no = { ...q, includeCandidateEvidence: false };
  assert.equal(
    verifyNeutralAtomPlacementBank(no, optimizeNeutralAtomPlacementBank(no), 100000).status,
    'producer-evidence-withheld',
  );
});
