import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { NeutralAtomWorldlineRequest } from '../src/research/neutral-atom-worldline-ledger.js';
import { compileNeutralAtomPlacementBankPlanningArtifact } from '../src/core/qpu/neutral-atom-placement-bank-planning-artifact.js';
import { verifyNeutralAtomPlacementBankPlanningArtifact } from '../src/core/qpu/neutral-atom-placement-bank-planning-artifact-replay.js';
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

test('cap-constrained bank chooses independently proven deadline-feasible alternative to unconstrained cheapest placement', () => {
  const { steps: _steps, ...base } = r;
  const model = {
    ...base,
    maximumSpeedUnitsPerTick: 1,
    transferLogLossUnits: 100,
    atomTickLogLossUnits: 1,
    stages: [r.stages[0]!, { ...r.stages[0]!, id: 's1' }],
  };
  const placements = (x: number, y: number) =>
    [x, y].map((p, i) => ({
      stageId: 's' + i,
      atoms: [
        { id: 'a', position: [p, 0] as const },
        { id: 'b', position: [p, 2] as const },
        { id: 'idle', position: [0, 8] as const },
      ],
    }));
  const q = {
    bank: {
      bankId: 'tradeoff',
      model,
      maxSearchWork: 100000,
      maxReplayBudget: 20000,
      candidates: [
        { id: 'cheap-slow', placements: placements(20, 20) },
        { id: 'fast', placements: placements(5, 6) },
      ],
    },
    maxIndependentWork: 100000,
    maximumExecutionTicks: 20,
    maximumLogLossUnits: '2000',
  };
  const e = compileNeutralAtomPlacementBankPlanningArtifact(q);
  assert.equal(e.certificate?.proof.bestId, 'cheap-slow');
  assert.equal(e.certificate?.selectedId, 'fast');
  assert.equal(
    verifyNeutralAtomPlacementBankPlanningArtifact(q, e).certificate?.selectedId,
    'fast',
  );
  const other = { ...q, maximumExecutionTicks: 10 };
  assert.equal(compileNeutralAtomPlacementBankPlanningArtifact(other).certificate?.admitted, false);
  assert.equal(verifyNeutralAtomPlacementBankPlanningArtifact(other, e).status, 'proof-mismatch');
});
