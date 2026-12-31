import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  compileNeutralAtomMultiprogramPlanningArtifact,
  type NeutralAtomMultiprogramPlanningArtifactRequest,
} from '../src/core/qpu/neutral-atom-multiprogram-planning-artifact.js';
import { verifyNeutralAtomMultiprogramPlanningArtifact } from '../src/core/qpu/neutral-atom-multiprogram-planning-artifact-replay.js';
test('declared two-job composition enforces late readiness before actual transport and binds independently verified last native pulse', () => {
  const initial = [
    { id: 'a0', position: [0, 0] as const },
    { id: 'a1', position: [0, 2] as const },
    { id: 'b0', position: [0, 8] as const },
    { id: 'b1', position: [0, 10] as const },
  ];
  const r: NeutralAtomMultiprogramPlanningArtifactRequest = {
    composition: {
      contextId: 'two',
      jobs: [
        {
          id: 'a',
          atomIds: ['a0', 'a1'],
          arrivalTick: 0,
          layers: [{ id: 'layer', opcode: 'cz', groups: [['a0', 'a1']], transportReadyTick: 0 }],
        },
        {
          id: 'b',
          atomIds: ['b0', 'b1'],
          arrivalTick: 4,
          layers: [{ id: 'layer', opcode: 'cz', groups: [['b0', 'b1']], transportReadyTick: 2 }],
        },
      ],
      composition: [
        {
          stageId: 'both',
          layers: [
            { jobId: 'a', layerId: 'layer' },
            { jobId: 'b', layerId: 'layer' },
          ],
        },
      ],
      maxWork: 1000,
    },
    model: {
      contextId: 'physical',
      programId: 'two',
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
      initial,
      final: initial,
      costScale: 1000,
      transferLogLossUnits: 1,
      atomTickLogLossUnits: 1,
      czLogLossUnits: 1,
      cczLogLossUnits: 1,
      maxWork: 10000,
    },
    placements: [
      {
        stageId: 'both',
        atoms: initial.map((a) => ({ id: a.id, position: [5, a.position[1]] as const })),
      },
    ],
    maxSearchWork: 100000,
    resources: {
      maxIndependentWork: 100000,
      maximumExecutionTicks: 7,
      maximumLogLossUnits: '1000',
    },
  };
  const e = compileNeutralAtomMultiprogramPlanningArtifact(r);
  assert.equal(e.certificate?.admitted, true);
  assert.deepEqual(e.certificate?.selectedWorldline?.steps[0], {
    kind: 'wait',
    startTick: 0,
    endTick: 4,
  });
  assert.deepEqual(
    e.certificate?.completion?.map((x) => [
      x.lastNativePulseTick,
      x.turnaroundTicksToLastNativePulse,
    ]),
    [
      [6, 6],
      [6, 2],
    ],
  );
  const v = verifyNeutralAtomMultiprogramPlanningArtifact(r, e);
  assert.equal(v.certificate?.admitted, true);
  const cap = { ...r, resources: { ...r.resources, maximumExecutionTicks: 6 } };
  const denied = compileNeutralAtomMultiprogramPlanningArtifact(cap);
  assert.equal(denied.certificate?.selectedWorldline, null);
  assert.equal(denied.certificate?.completion, null);
  assert.equal(verifyNeutralAtomMultiprogramPlanningArtifact(cap, e).status, 'proof-mismatch');
});
