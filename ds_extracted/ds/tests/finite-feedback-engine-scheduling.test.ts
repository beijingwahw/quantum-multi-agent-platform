import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  optimizeFiniteFeedbackEngineScheduling,
  type FiniteFeedbackEngineSchedulingRequest,
} from '../src/research/finite-feedback-engine-scheduling.js';
import { verifyFiniteFeedbackEngineScheduling } from '../src/research/finite-feedback-engine-scheduling-replay.js';
test('exact declared shared feedback engine schedule respects release, deadlines, affinity and ordered admission', () => {
  const r: FiniteFeedbackEngineSchedulingRequest = {
    engines: [
      { id: 'fast', availableTick: 0 },
      { id: 'slow', availableTick: 2 },
    ],
    jobs: [
      {
        id: 'A',
        recordReadyTick: 0,
        worstCaseServiceTicks: 3,
        deadlineTick: 3,
        eligibleEngineIds: ['fast'],
      },
      {
        id: 'B',
        recordReadyTick: 0,
        worstCaseServiceTicks: 2,
        deadlineTick: 4,
        eligibleEngineIds: ['fast', 'slow'],
      },
      {
        id: 'C',
        recordReadyTick: 1,
        worstCaseServiceTicks: 2,
        deadlineTick: 3,
        eligibleEngineIds: ['fast'],
      },
    ],
    maximumStates: 1000,
    maximumTransitions: 10000,
  };
  const p = optimizeFiniteFeedbackEngineScheduling(r);
  assert.ok(p.certificate);
  assert.deepEqual(p.certificate.admissionVector, [true, true, false]);
  assert.deepEqual(p.certificate.selected, [
    { jobId: 'A', engineId: 'fast', startTick: '0', completeTick: '3' },
    { jobId: 'B', engineId: 'slow', startTick: '2', completeTick: '4' },
  ]);
  assert.equal(
    verifyFiniteFeedbackEngineScheduling(r, p, 10000).status,
    'verified-finite-declared-feedback-engine-schedule',
  );
  const limited = { ...r, maximumAdmittedJobs: 1 },
    q = optimizeFiniteFeedbackEngineScheduling(limited);
  assert.deepEqual(q.certificate?.admissionVector, [true, false, false]);
  assert.equal(
    verifyFiniteFeedbackEngineScheduling(limited, q, 10000).status,
    'verified-finite-declared-feedback-engine-schedule',
  );
  const empty = { ...r, maximumAdmittedJobs: 0 },
    z = optimizeFiniteFeedbackEngineScheduling(empty);
  assert.equal(z.certificate?.admittedCount, 0);
  assert.equal(
    verifyFiniteFeedbackEngineScheduling(empty, z, 10000).status,
    'verified-finite-declared-feedback-engine-schedule',
  );
  const bad = structuredClone(p);
  bad.certificate.selected[0]!.completeTick = '2';
  assert.equal(verifyFiniteFeedbackEngineScheduling(r, bad, 10000).status, 'proof-mismatch');
});
test('seeded exact feedback engine DP agrees with independent assignment and ordering census', () => {
  let seed = 82715;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed;
  };
  for (let trial = 0; trial < 48; trial++) {
    const engines = Array.from({ length: 1 + (rand() % 3) }, (_, i) => ({
      id: 'e' + i,
      availableTick: rand() % 3,
    }));
    const jobs = Array.from({ length: 1 + (rand() % 5) }, (_, i) => {
      const allowed = engines.filter(() => rand() % 3 !== 0).map((e) => e.id);
      return {
        id: 'j' + i,
        recordReadyTick: rand() % 6,
        worstCaseServiceTicks: 1 + (rand() % 5),
        deadlineTick: 1 + (rand() % 14),
        eligibleEngineIds: allowed.length ? allowed : [engines[0]!.id],
      };
    });
    const r: FiniteFeedbackEngineSchedulingRequest = {
        engines,
        jobs,
        maximumStates: 100000,
        maximumTransitions: 1000000,
      },
      p = optimizeFiniteFeedbackEngineScheduling(r);
    assert.ok(p.certificate);
    assert.equal(
      verifyFiniteFeedbackEngineScheduling(r, p, 1000000).status,
      'verified-finite-declared-feedback-engine-schedule',
    );
  }
});
