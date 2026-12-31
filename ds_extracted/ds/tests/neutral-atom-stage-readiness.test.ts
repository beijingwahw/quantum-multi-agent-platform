import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { NeutralAtomWorldlineRequest } from '../src/research/neutral-atom-worldline-ledger.js';
import { compileNeutralAtomFixedStages } from '../src/research/neutral-atom-fixed-stage-compiler.js';
import { verifyNeutralAtomFixedStageCompilation } from '../src/research/neutral-atom-fixed-stage-compiler-replay.js';
import { compileNeutralAtomFixedStagePlanningArtifact } from '../src/core/qpu/neutral-atom-fixed-stage-planning-artifact.js';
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

test('declared stage readiness delays transport itself and exact independently replayed deadline loss includes waiting', () => {
  const { steps: _steps, ...model } = r;
  const q = {
    model,
    maxSearchWork: 10000,
    includeSegmentEvidence: true,
    stageReadiness: [{ stageId: 's0', transportNotBeforeTick: 10 }],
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
  };
  const e = compileNeutralAtomFixedStages(q);
  assert.equal(e.minimumTicks, '13');
  assert.deepEqual(e.worldline?.steps[0], { kind: 'wait', startTick: 0, endTick: 10 });
  assert.equal(e.worldline?.steps[1]?.startTick, 10);
  assert.equal(e.proof?.totalLogLossUnits, '109');
  const v = verifyNeutralAtomFixedStageCompilation(q, e, 10000);
  assert.equal(v.valid, true, v.error ?? 'failed');
  assert.equal(
    verifyNeutralAtomFixedStageCompilation(
      { ...q, stageReadiness: [{ stageId: 's0', transportNotBeforeTick: 11 }] },
      e,
      10000,
    ).valid,
    false,
  );
  assert.throws(() => compileNeutralAtomFixedStages({ ...q, stageReadiness: [] }), /readiness/);
  const artifact = compileNeutralAtomFixedStagePlanningArtifact({
    compiler: q,
    maxIndependentWork: 10000,
    maximumExecutionTicks: 12,
    maximumLogLossUnits: '1000',
  });
  assert.equal(artifact.certificate?.admitted, false);
});
