import assert from 'node:assert/strict';
import { test } from 'node:test';
import { QuantumScheduler } from '../src/core/quantum-scheduler.js';
import { makeAgent, makeTask } from './helpers/fixtures.js';
test('live scheduler evaluates complete matched robust orders on one frozen eligibility snapshot', () => {
  const s = new QuantumScheduler({ scheduling: { autoSchedule: false, maxConcurrentTasks: 1 } });
  try {
    s.registerAgent(makeAgent('a', ['x']));
    const a = s.submitTask(makeTask('A', 'x')),
      b = s.submitTask(makeTask('B', 'x'));
    const supply = {
      firstAttemptTick: 0,
      periodTicks: 1,
      acceptanceNumerator: 1,
      acceptanceDenominator: 1,
      bufferCapacity: 10,
      initialStored: 0,
      maxIntegerBits: 1024,
      maxDpStates: 10000,
      maxTransitions: 100000,
      maxFactories: 2,
      physicalQubitsPerFactory: 100,
    };
    const r = {
      agentIds: ['a'],
      windows: [
        { taskId: a.id, start: 0, end: 3 },
        { taskId: b.id, start: 1, end: 3 },
      ],
      offers: [
        { taskId: a.id, agentId: 'a', value: 4 },
        { taskId: b.id, agentId: 'a', value: 7 },
      ],
      order: [1, 0],
      maxStates: 1000,
      maxTransitions: 1000,
      maxPairChecks: 100,
      maxConflicts: 100,
      maxReplayWork: 100,
      maxStateWork: 1000,
      compile: {
        maxLogicalGates: 1000,
        maxCleanAncillas: 0,
        maxGateReplayWork: 1000,
        maxCliffordTGates: 1000,
        maxScheduledGates: 1000,
        maxTimelineTicks: 1000,
        durations: { h: 1, x: 1, s: 1, sdg: 1, cx: 2, t: 3, tdg: 3 },
      },
      factory: {
        maxScheduleReplayGates: 1000,
        tSupply: supply,
        tdgSupply: supply,
        maximumJointFailure: { numerator: '0', denominator: '1' },
        maxFactoryPhysicalQubits: 1000,
        maxCohortEvaluations: 4,
        maxPairWork: 4,
        maxJointIntegerBits: 2048,
      },
      error: {
        consumedTFailureUpper: { numerator: '1', denominator: '100' },
        consumedTdgFailureUpper: { numerator: '1', denominator: '100' },
        otherCircuitFailureUpper: { numerator: '1', denominator: '100' },
        shotPolicy: {
          desiredAtLeastOneSuccess: { numerator: '19', denominator: '20' },
          maximumShots: 100,
          maxIntegerBits: 1024,
          maxWork: 10000,
        },
        maxErrorIntegerBits: 2048,
        independentPreparations: true,
      },
    };
    const p = s.inspectPendingFixedIntervalRobustOrderMenu({
      ...r,
      orders: [
        [0, 1],
        [1, 0],
      ],
      maxOrderEvaluations: 2,
      maxTotalDeclaredCohortEvaluations: 8,
    });
    assert.equal(p.certificate.status, 'selected-complete-menu');
    assert.deepEqual(p.certificate.certificate?.selectedOrder, [1, 0]);
    assert.deepEqual(
      p.certificate.certificate?.rows.map((x) => x.sufficientPreparationCount),
      [14, 6],
    );
    assert.ok(s.getTasks().every((t) => t.status === 'pending'));
    assert.deepEqual(s.checkInvariants(), []);
  } finally {
    s.shutdown();
  }
});
