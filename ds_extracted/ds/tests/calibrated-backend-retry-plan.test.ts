import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  planCalibratedBackendRetries as plan,
  type CalibratedBackendRetryPlanRequest,
} from '../src/research/calibrated-backend-retry-plan.js';
import { crossBackendConsensus } from '../src/core/qpu/cross-backend-consensus.js';
import {
  assignmentObjectiveDigest,
  type AssignmentProblem,
} from '../src/core/quantum-optimizer.js';
const p: AssignmentProblem = {
  taskIds: ['t', 'u'],
  agentIds: ['a', 'b'],
  weights: [
    [10, 1],
    [10, 0],
  ],
  ineligible: [
    [false, false],
    [false, false],
  ],
  couplings: new Map(),
  penaltyOneHot: 20,
  penaltyCapacity: 20,
};
const objective = assignmentObjectiveDigest(p, 'hardware-qubo');
const report = crossBackendConsensus(
  p,
  [
    {
      backend: 'a',
      objectiveDigest: objective,
      samples: {
        spins: [
          [1, -1, -1, 1],
          [-1, 1, 1, -1],
        ],
        energies: [],
        occurrences: [3, 2],
        solver: 'synthetic',
        realHardware: false,
      },
    },
  ],
  { hardQuality: { maxNodes: 100, maxWork: 10000, maximumWelfareGap: 0 } },
);
const r: CalibratedBackendRetryPlanRequest = {
  expectedObjectiveDigest: objective,
  history: [{ artifactId: 'cal-1', report }],
  maxPosteriorWork: 100000,
  maxDpStates: 1000,
  maxOrderingWork: 100000,
  prior: {
    contextId: 'profile',
    targetDigest: report.hardQuality!.targetDigest,
    evidenceOrigin: 'synthetic',
    arms: [{ id: 'a', timeTicks: 1, shots: 2, maxAttempts: 2 }],
    perShotScenarios: [
      {
        id: 'low',
        weightNumerator: 1,
        weightDenominator: 2,
        perShotProbabilities: [{ armId: 'a', successNumerator: 1, successDenominator: 5 }],
      },
      {
        id: 'high',
        weightNumerator: 1,
        weightDenominator: 2,
        perShotProbabilities: [{ armId: 'a', successNumerator: 4, successDenominator: 5 }],
      },
    ],
    maxTimeTicks: 2,
    maxShots: 4,
    targetSuccessNumerator: 0,
    targetSuccessDenominator: 1,
    maxWork: 100000,
    maxIntegerBits: 4096,
  },
};
test('actual matched hard-quality population yields exact calibration and retry plan without backend IO', () => {
  const a = plan(r);
  assert.deepEqual(
    a.posterior.posterior.map((x) => x.probability),
    [
      { numerator: '1', denominator: '5' },
      { numerator: '4', denominator: '5' },
    ],
  );
  assert.equal(a.plan.trace.length, 2);
  assert.equal(a.backendExecuted, false);
  assert.deepEqual(a.sourceArtifactIds, ['cal-1']);
});
test('same hard target but a different compiled objective is not a matched calibration history', () => {
  const q = { ...p, penaltyOneHot: 40 },
    d = assignmentObjectiveDigest(q, 'hardware-qubo');
  const other = crossBackendConsensus(
    q,
    [
      {
        backend: 'a',
        objectiveDigest: d,
        samples: {
          spins: [[1, -1, -1, 1]],
          energies: [],
          occurrences: [3],
          solver: 'synthetic',
          realHardware: false,
        },
      },
    ],
    { hardQuality: { maxNodes: 100, maxWork: 10000, maximumWelfareGap: 0 } },
  );
  assert.equal(report.hardQuality?.targetDigest, other.hardQuality?.targetDigest);
  assert.throws(
    () => plan({ ...r, history: [...r.history, { artifactId: 'cal-2', report: other }] }),
    /Mismatched/,
  );
  assert.throws(() => plan({ ...r, history: [...r.history, ...r.history] }), /reused/);
});
