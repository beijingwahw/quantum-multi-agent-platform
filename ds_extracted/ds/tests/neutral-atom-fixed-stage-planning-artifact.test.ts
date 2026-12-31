import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { NeutralAtomWorldlineRequest } from '../src/research/neutral-atom-worldline-ledger.js';
import { compileNeutralAtomFixedStagePlanningArtifact } from '../src/core/qpu/neutral-atom-fixed-stage-planning-artifact.js';
import { verifyNeutralAtomFixedStagePlanningArtifact } from '../src/core/qpu/neutral-atom-fixed-stage-planning-artifact-replay.js';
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

test('independent verified fixed-stage artifact admits scoped schedule and withholds on actual resource caps', () => {
  const { steps: _steps, ...model } = r;
  const q = {
    compiler: {
      model,
      maxSearchWork: 10000,
      placements: [
        {
          stageId: 's0',
          atoms: [
            { id: 'a', position: [5, 0] as const },
            { id: 'b', position: [5, 2] as const },
            { id: 'idle', position: [0, 8] as const },
          ],
        },
      ],
    },
    maxIndependentWork: 10000,
    maximumExecutionTicks: 3,
    maximumLogLossUnits: '49',
  };
  const e = compileNeutralAtomFixedStagePlanningArtifact(q);
  assert.equal(e.certificate?.admitted, true);
  assert.equal(verifyNeutralAtomFixedStagePlanningArtifact(q, e).certificate?.admitted, true);
  const cap = { ...q, maximumLogLossUnits: '48' };
  const denied = compileNeutralAtomFixedStagePlanningArtifact(cap);
  assert.equal(denied.certificate?.selectedWorldline, null);
  assert.equal(
    verifyNeutralAtomFixedStagePlanningArtifact(cap, denied).certificate?.admitted,
    false,
  );
  assert.equal(verifyNeutralAtomFixedStagePlanningArtifact(cap, e).status, 'proof-mismatch');
  assert.equal(
    compileNeutralAtomFixedStagePlanningArtifact({ ...q, maxIndependentWork: 1 }).certificate,
    null,
  );
});
