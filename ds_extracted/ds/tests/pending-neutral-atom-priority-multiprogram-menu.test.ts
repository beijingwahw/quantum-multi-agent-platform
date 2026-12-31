import assert from 'node:assert/strict';
import { test } from 'node:test';
import { QuantumScheduler } from '../src/core/quantum-scheduler.js';
import { makeTask } from './helpers/fixtures.js';
import type { NeutralAtomMultiprogramPlanningArtifactRequest } from '../src/core/qpu/neutral-atom-multiprogram-planning-artifact.js';
import type { NeutralAtomMultiprogramMenuRequest } from '../src/core/qpu/neutral-atom-multiprogram-menu.js';
test('actual scheduler derives strict lexicographic neutral-atom priority tiers from live task state', () => {
  const s = new QuantumScheduler({ scheduling: { autoSchedule: false, maxConcurrentTasks: 2 } });
  try {
    const a = s.submitTask(makeTask('a', 'quantum', 'critical')),
      b = s.submitTask(makeTask('b', 'quantum', 'low'));
    const blocked = s.submitTask({ ...makeTask('blocked', 'quantum'), dependencies: [a.id] });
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

    const taskId = (id: string) => (id === 'a' ? a.id : b.id);
    const actual = {
      ...q,
      common: {
        ...q.common,
        composition: {
          ...q.common.composition,
          jobs: q.common.composition.jobs.map((j) => ({ ...j, id: taskId(j.id) })),
        },
      },
      candidates: q.candidates.map((c) => ({
        ...c,
        sequence: c.sequence.map((stage) => ({
          ...stage,
          layers: stage.layers.map((ref) => ({ ...ref, jobId: taskId(ref.jobId) })),
        })),
      })),
    };
    const { objective: _objective, ...priorityMenu } = actual;
    const report = s.inspectPendingNeutralAtomPriorityMultiprogramMenu(priorityMenu);
    assert.deepEqual(report.taskIds, [a.id, b.id]);
    assert.equal(report.spareConcurrency, 2);
    assert.equal(report.replay.certificate?.selectedId, 'separate');
    assert.deepEqual(report.jobPriorities, [
      { jobId: a.id, priority: 'critical' },
      { jobId: b.id, priority: 'low' },
    ]);
    assert.ok(s.getTasks().every((t) => t.status === 'pending'));
    assert.deepEqual(s.checkInvariants(), []);
    const invalid = {
      ...actual,
      common: {
        ...actual.common,
        composition: {
          ...actual.common.composition,
          jobs: actual.common.composition.jobs.map((j, i) =>
            i === 1 ? { ...j, id: blocked.id } : j,
          ),
        },
      },
    };
    assert.throws(
      () => s.inspectPendingNeutralAtomPriorityMultiprogramMenu(invalid),
      /dependency-ready/,
    );
    const c = s.submitTask(makeTask('c', 'quantum'));
    const tooMany = {
      ...actual,
      common: {
        ...actual.common,
        composition: {
          ...actual.common.composition,
          jobs: [
            ...actual.common.composition.jobs,
            { ...actual.common.composition.jobs[0]!, id: c.id },
          ],
        },
      },
    };
    assert.throws(
      () => s.inspectPendingNeutralAtomPriorityMultiprogramMenu(tooMany),
      /spare concurrency/,
    );
    assert.deepEqual(s.checkInvariants(), []);
  } finally {
    s.shutdown();
  }
});
