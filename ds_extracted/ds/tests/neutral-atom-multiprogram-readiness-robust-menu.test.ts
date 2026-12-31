import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { NeutralAtomMultiprogramPlanningArtifactRequest } from '../src/core/qpu/neutral-atom-multiprogram-planning-artifact.js';
import type { NeutralAtomMultiprogramMenuRequest } from '../src/core/qpu/neutral-atom-multiprogram-menu.js';
import {
  selectNeutralAtomMultiprogramReadinessRobustMenu,
  type NeutralAtomMultiprogramReadinessRobustMenuRequest,
} from '../src/core/qpu/neutral-atom-multiprogram-readiness-robust-menu.js';
import { verifyNeutralAtomMultiprogramReadinessRobustMenu } from '../src/core/qpu/neutral-atom-multiprogram-readiness-robust-menu-replay.js';
test('same fixed composition candidate is independently ranked across all declared early and late readiness scenarios', () => {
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
  const { composition, placements, ...commonBase } = r;
  const { composition: sharedSequence, ...compositionCommon } = composition;
  const separateSequence = [
    { stageId: 'a-only', layers: [{ jobId: 'a', layerId: 'layer' }] },
    { stageId: 'b-only', layers: [{ jobId: 'b', layerId: 'layer' }] },
  ];
  const separatePlacements = separateSequence.map((s, i) => ({
    stageId: s.stageId,
    atoms: initial.map((a) => ({
      id: a.id,
      position: [a.id.startsWith(i === 0 ? 'a' : 'b') ? 5 : 0, a.position[1]] as const,
    })),
  }));
  const q: NeutralAtomMultiprogramMenuRequest = {
    common: {
      ...commonBase,
      resources: { ...r.resources, maximumExecutionTicks: 20 },
      composition: compositionCommon,
    },
    candidates: [
      { id: 'shared', sequence: sharedSequence, placements },
      { id: 'separate', sequence: separateSequence, placements: separatePlacements },
    ],
    objective: 'makespan-then-turnaround',
    maximumAggregateSearchWork: 200000,
    maximumAggregateIndependentWork: 200000,
    maximumAggregateCompositionWork: 2000,
  };

  const scenarios = [
    {
      id: 'early',
      jobs: [
        { jobId: 'a', arrivalTick: 0, layers: [{ layerId: 'layer', transportReadyTick: 0 }] },
        { jobId: 'b', arrivalTick: 0, layers: [{ layerId: 'layer', transportReadyTick: 0 }] },
      ],
    },
    {
      id: 'late',
      jobs: [
        { jobId: 'a', arrivalTick: 0, layers: [{ layerId: 'layer', transportReadyTick: 0 }] },
        { jobId: 'b', arrivalTick: 4, layers: [{ layerId: 'layer', transportReadyTick: 2 }] },
      ],
    },
  ];
  const request: NeutralAtomMultiprogramReadinessRobustMenuRequest = {
    menu: q,
    scenarios,
    maximumTotalSearchWork: 400000,
    maximumTotalIndependentWork: 400000,
    maximumTotalCompositionWork: 4000,
  };
  const a = selectNeutralAtomMultiprogramReadinessRobustMenu(request);
  assert.equal(a.certificate?.selectedId, 'shared');
  assert.equal(
    verifyNeutralAtomMultiprogramReadinessRobustMenu(request, a).certificate?.selectedId,
    'shared',
  );
  const t = { ...request, menu: { ...q, objective: 'turnaround-then-makespan' as const } },
    b = selectNeutralAtomMultiprogramReadinessRobustMenu(t);
  assert.equal(b.certificate?.selectedId, 'separate');
  assert.equal(
    verifyNeutralAtomMultiprogramReadinessRobustMenu(t, b).certificate?.selectedId,
    'separate',
  );
  assert.equal(verifyNeutralAtomMultiprogramReadinessRobustMenu(t, a).status, 'proof-mismatch');
  assert.throws(
    () =>
      selectNeutralAtomMultiprogramReadinessRobustMenu({
        ...request,
        maximumTotalSearchWork: 399999,
      }),
    /total work/,
  );
});
