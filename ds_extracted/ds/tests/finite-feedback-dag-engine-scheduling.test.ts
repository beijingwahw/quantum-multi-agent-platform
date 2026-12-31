import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  optimizeFiniteFeedbackDagEngineScheduling,
  type FiniteFeedbackDagEngineSchedulingRequest,
} from '../src/research/finite-feedback-dag-engine-scheduling.js';
import { verifyFiniteFeedbackDagEngineScheduling } from '../src/research/finite-feedback-dag-engine-scheduling-replay.js';
test('declared cross-engine predecessor completion blocks impossible early feedback job', () => {
  const r: FiniteFeedbackDagEngineSchedulingRequest = {
    engines: [
      { id: 'e0', availableTick: 0 },
      { id: 'e1', availableTick: 0 },
    ],
    jobs: [
      {
        id: 'A',
        recordReadyTick: 0,
        worstCaseServiceTicks: 3,
        deadlineTick: 10,
        eligibleEngineIds: ['e0'],
        predecessorJobIds: [],
      },
      {
        id: 'B',
        recordReadyTick: 0,
        worstCaseServiceTicks: 1,
        deadlineTick: 3,
        eligibleEngineIds: ['e1'],
        predecessorJobIds: ['A'],
      },
      {
        id: 'C',
        recordReadyTick: 0,
        worstCaseServiceTicks: 1,
        deadlineTick: 1,
        eligibleEngineIds: ['e1'],
        predecessorJobIds: [],
      },
    ],
    maximumStates: 10000,
    maximumTransitions: 100000,
  };
  const p = optimizeFiniteFeedbackDagEngineScheduling(r);
  assert.ok(p.certificate);
  assert.deepEqual(p.certificate.admissionVector, [true, false, true]);
  assert.equal(
    verifyFiniteFeedbackDagEngineScheduling(r, p, 100000).status,
    'verified-finite-declared-feedback-DAG-engine-schedule',
  );
  const loose = { ...r, jobs: r.jobs.map((x) => (x.id === 'B' ? { ...x, deadlineTick: 4 } : x)) },
    q = optimizeFiniteFeedbackDagEngineScheduling(loose);
  assert.ok(q.certificate);
  assert.equal(q.certificate.admittedCount, 3);
  assert.equal(q.certificate.selected.find((x) => x.jobId === 'B')!.startTick, '3');
  assert.equal(
    verifyFiniteFeedbackDagEngineScheduling(loose, q, 100000).status,
    'verified-finite-declared-feedback-DAG-engine-schedule',
  );
  const cycle = {
    ...r,
    jobs: r.jobs.map((x) => (x.id === 'A' ? { ...x, predecessorJobIds: ['B'] } : x)),
  };
  assert.throws(() => optimizeFiniteFeedbackDagEngineScheduling(cycle), /cycle/);
});
test('seeded precedence engine DP agrees with independent combined DAG earliest schedules', () => {
  let seed = 9923;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed;
  };
  for (let trial = 0; trial < 32; trial++) {
    const engines = Array.from({ length: 1 + (rand() % 2) }, (_, i) => ({
      id: 'e' + i,
      availableTick: rand() % 3,
    }));
    const jobs = Array.from({ length: 1 + (rand() % 5) }, (_, i) => ({
      id: 'j' + i,
      recordReadyTick: rand() % 4,
      worstCaseServiceTicks: 1 + (rand() % 3),
      deadlineTick: 2 + (rand() % 12),
      eligibleEngineIds: engines.map((e) => e.id),
      predecessorJobIds: Array.from({ length: i }, (_, j) => 'j' + j).filter(
        () => rand() % 3 === 0,
      ),
    }));
    const r: FiniteFeedbackDagEngineSchedulingRequest = {
        engines,
        jobs,
        maximumStates: 100000,
        maximumTransitions: 1000000,
      },
      p = optimizeFiniteFeedbackDagEngineScheduling(r);
    assert.ok(p.certificate);
    assert.equal(
      verifyFiniteFeedbackDagEngineScheduling(r, p, 1000000).status,
      'verified-finite-declared-feedback-DAG-engine-schedule',
    );
  }
});
