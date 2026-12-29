import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  estimateIqpAutoregressiveFreeEnergy,
  iqpAutoregressiveLogProbability,
  fitIqpAutoregressiveReference,
} from '../src/research/iqp-autoregressive-free-energy.js';
const zero = { rx: 0, ry: 0, rz: 0 },
  circuit = {
    qubits: 2,
    before: [zero, zero],
    after: [zero, zero],
    iqp: [],
    zz: [{ left: 0, right: 1, coefficient: 1 }],
    xCoefficients: [0, 0],
  };
const base = {
  circuit,
  network: { biases: [0, 0], lowerWeights: [[], [0]] },
  beta: 1,
  seed: 79,
  shots: 512,
  failureProbability: 0.05,
  maxTermsPerShot: 100,
  maxOperationsPerShot: 1000,
  maxTotalOperations: 1_000_000,
};
test('triangular log probabilities normalize over explicit small bitstrings', () => {
  const network = { biases: [0.2, -0.4, 0.5], lowerWeights: [[], [1], [-0.8, 0.3]] };
  const probabilities = Array.from({ length: 8 }, (_, w) =>
    Math.exp(iqpAutoregressiveLogProbability(network, w.toString(2).padStart(3, '0'))),
  );
  assert.ok(Math.abs(probabilities.reduce((a, b) => a + b, 0) - 1) < 1e-12);
  assert.throws(
    () => iqpAutoregressiveLogProbability({ biases: [0, 0], lowerWeights: [[], []] }, '01'),
    /triangular/,
  );
});
test('seeded uniform ensemble free-energy estimate is reproducible and covers its exact fixed-model mean', () => {
  const r = estimateIqpAutoregressiveFreeEnergy(base);
  assert.equal(r.status, 'complete');
  assert.equal(r.completedShots, 512);
  assert.deepEqual(r, estimateIqpAutoregressiveFreeEnergy(base));
  assert.ok(Math.abs(r.entropyEstimate - Math.log(4)) < 1e-12);
  assert.ok(
    r.conditionalHoeffding.lower <= -Math.log(4) && r.conditionalHoeffding.upper >= -Math.log(4),
  );
});
test('partial sampling budget cannot attach a completed fixed-shot confidence interval', () => {
  const r = estimateIqpAutoregressiveFreeEnergy({ ...base, maxTotalOperations: 10 });
  assert.equal(r.status, 'budget-exceeded');
  assert.equal(r.conditionalHoeffding, null);
  assert.equal(r.freeEnergyEstimate, null);
});
test('nonuniform finite network samples are compared to exact dense orthogonal ensemble free energy', async () => {
  const { optimizeIqpOrthogonalGibbs } = await import('../src/research/iqp-orthogonal-gibbs.js');
  const network = { biases: [0.4, -0.7], lowerWeights: [[], [0.8]] },
    c = {
      ...circuit,
      before: [
        { ...zero, ry: 0.2 },
        { ...zero, rx: 0.4 },
      ],
      after: [zero, { ...zero, rx: 0.3 }],
      iqp: [{ left: 0, right: 1, angle: 0.5 }],
    };
  const p = Array.from({ length: 4 }, (_, w) =>
    Math.exp(
      iqpAutoregressiveLogProbability(
        network,
        Array.from({ length: 2 }, (_, j) => String((w >> j) & 1)).join(''),
      ),
    ),
  );
  const exact = optimizeIqpOrthogonalGibbs({ ...c, beta: 1, candidateProbabilities: p }).candidate!
    .freeEnergy;
  const sampled = estimateIqpAutoregressiveFreeEnergy({
    ...base,
    circuit: c,
    network,
    shots: 1024,
    maxTotalOperations: 5_000_000,
  });
  assert.equal(sampled.status, 'complete');
  assert.ok(
    sampled.conditionalHoeffding.lower <= exact && sampled.conditionalHoeffding.upper >= exact,
  );
});
test('exact frozen-basis gradient matches centered finite differences and reaches two-bit Gibbs reference', () => {
  const params = [0.4, -0.7, 0.8],
    make = (p: number[]) => ({ biases: [p[0]!, p[1]!], lowerWeights: [[], [p[2]!]] });
  const request = { circuit, network: make(params), beta: 1, initialStep: 4, maxEvaluations: 1 };
  const first = fitIqpAutoregressiveReference(request);
  for (let j = 0; j < params.length; j++) {
    const plus = params.slice(),
      minus = params.slice();
    plus[j]! += 1e-5;
    minus[j]! -= 1e-5;
    const difference =
      (fitIqpAutoregressiveReference({ ...request, network: make(plus) }).freeEnergy -
        fitIqpAutoregressiveReference({ ...request, network: make(minus) }).freeEnergy) /
      2e-5;
    assert.ok(Math.abs(difference - first.initialGradient[j]!) < 1e-8);
  }
  const result = fitIqpAutoregressiveReference({ ...request, maxEvaluations: 256 });
  assert.ok(result.evaluations <= 256);
  assert.equal(first.evaluations, 1);
  assert.ok(result.acceptedHistory.every((f, i, a) => i === 0 || f < a[i - 1]!));
  assert.ok(Math.abs(result.freeEnergy - result.unconstrainedFixedBasisFreeEnergy) < 1e-9);
  assert.ok(result.freeEnergy < result.initialFreeEnergy);
});
test('work cap is never overcharged and sample seed is an explicit uint32', () => {
  for (let cap = 1; cap <= 50; cap++) {
    const r = estimateIqpAutoregressiveFreeEnergy({ ...base, maxTotalOperations: cap });
    assert.ok(r.operations <= cap);
    assert.equal(r.status, 'budget-exceeded');
  }
  assert.throws(() => estimateIqpAutoregressiveFreeEnergy({ ...base, seed: 0.1 }), /bounded/);
});
