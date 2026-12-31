import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  fitBackendCalibrationPosterior as fit,
  calibrationObservationsFromConsensus as extract,
  type BackendCalibrationPosteriorRequest,
} from '../src/research/backend-calibration-posterior.js';
import { selectBackendRetryPortfolio as select } from '../src/research/backend-retry-portfolio.js';
import { crossBackendConsensus } from '../src/core/qpu/cross-backend-consensus.js';
import {
  assignmentObjectiveDigest,
  type AssignmentProblem,
} from '../src/core/quantum-optimizer.js';
const r: BackendCalibrationPosteriorRequest = {
  maxPosteriorWork: 100000,
  portfolio: {
    contextId: 'cal',
    targetDigest: 'd'.repeat(64),
    evidenceOrigin: 'synthetic',
    arms: [{ id: 'a', timeTicks: 1, shots: 2, maxAttempts: 2 }],
    perShotScenarios: [
      {
        id: 'low',
        weightNumerator: 1,
        weightDenominator: 2,
        perShotProbabilities: [{ armId: 'a', successNumerator: 1, successDenominator: 10 }],
      },
      {
        id: 'high',
        weightNumerator: 1,
        weightDenominator: 2,
        perShotProbabilities: [{ armId: 'a', successNumerator: 9, successDenominator: 10 }],
      },
    ],
    maxTimeTicks: 2,
    maxShots: 4,
    targetSuccessNumerator: 0,
    targetSuccessDenominator: 1,
    maxWork: 100000,
    maxIntegerBits: 4096,
  },
  observations: [
    {
      artifactId: 'e',
      targetDigest: 'd'.repeat(64),
      contextId: 'cal',
      evidenceOrigin: 'synthetic',
      armId: 'a',
      trials: 3,
      successes: 3,
    },
  ],
};
test('exact retained scenario weights and batch probabilities feed the retry selector without rounding', () => {
  const a = fit(r);
  assert.deepEqual(
    a.posterior.map((x) => x.probability),
    [
      { numerator: '1', denominator: '730' },
      { numerator: '729', denominator: '730' },
    ],
  );
  assert.deepEqual(a.portfolio.scenarios[0]?.probabilities, [
    { armId: 'a', successNumerator: '19', successDenominator: '100' },
  ]);
  assert.deepEqual(a.portfolio.scenarios[1]?.probabilities, [
    { armId: 'a', successNumerator: '99', successDenominator: '100' },
  ]);
  assert.equal(select(a.portfolio).selected[0]?.attempts, 2);
  assert.throws(
    () => fit({ ...r, observations: [...r.observations, ...r.observations] }),
    /observation/,
  );
});
test('matched consensus extraction refuses ambiguous targets and unsupported hardware attribution', () => {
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
  const reports = [
    {
      backend: 'a',
      objectiveDigest: assignmentObjectiveDigest(p, 'hardware-qubo'),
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
  ];
  const exact = crossBackendConsensus(p, reports, {
      hardQuality: { maxNodes: 100, maxWork: 10000, maximumWelfareGap: 0 },
    }),
    meta = { artifactId: 'run', contextId: 'cal', evidenceOrigin: 'synthetic' as const };
  const evidence = extract(exact, meta);
  assert.equal(evidence[0]?.successes, 3);
  assert.equal(evidence[0]?.trials, 5);
  assert.equal(evidence[0]?.targetDigest, exact.hardQuality?.targetDigest);
  assert.throws(() => extract(exact, { ...meta, evidenceOrigin: 'measured' }), /hardware/);
  const bounded = crossBackendConsensus(p, reports, {
    hardQuality: { maxNodes: 1, maxWork: 1, maximumWelfareGap: 0 },
  });
  assert.throws(() => extract(bounded, meta), /proven/);
});
