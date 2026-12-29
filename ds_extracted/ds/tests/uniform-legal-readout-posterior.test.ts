import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  inferUniformLegalReadoutPosterior as infer,
  type UniformLegalReadoutOptions,
} from '../src/core/qpu/uniform-legal-readout-posterior.js';
import { mitigateReadout } from '../src/core/qpu/readout-mitigation.js';
import type { AssignmentProblem } from '../src/core/quantum-optimizer.js';
import type { QpuSampleSet } from '../src/core/qpu/quantum-backend.js';
const problem: AssignmentProblem = {
  taskIds: ['x', 'y'],
  agentIds: ['a', 'b'],
  weights: [
    [1, 0],
    [0, 1],
  ],
  ineligible: [
    [false, false],
    [false, false],
  ],
  couplings: new Map(),
  penaltyOneHot: 4,
  penaltyCapacity: 4,
};
const samples = (spins: number[][], occurrences: number[]): QpuSampleSet => ({
  spins,
  occurrences,
  energies: spins.map(() => 0),
  solver: 'fixture',
  realHardware: false,
  executionOrigin: 'local-simulated',
});
const options: UniformLegalReadoutOptions = {
  contextId: 'fixture',
  flipNumerator: 1,
  flipDenominator: 2,
  candidates: [
    [0, 1],
    [1, 0],
  ],
  maxIntegerBits: 4096,
  maxStates: 1000,
  maxTransitions: 10000,
};
const p = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
test('complete candidate support has normalized legal posterior, not reverse-likelihood recovery', () => {
  const row = samples([[-1, 1, -1, 1]], [7]);
  const legacy = mitigateReadout(problem, row, 0.5, {
    candidates: [
      [0, 1],
      [1, 0],
    ],
  });
  const result = infer(problem, row, options);
  assert.equal(legacy.recoveredMass, 0.125);
  assert.deepEqual(result.allShotCandidatePosteriorMass, p(1));
  assert.deepEqual(
    result.candidates.map((c) => c.allShotWeightedPosterior),
    [p(1, 2), p(1, 2)],
  );
  const partial = infer(problem, row, { ...options, candidates: [[0, 1]] });
  assert.deepEqual(partial.allShotCandidatePosteriorMass, p(1, 2));
});
test('zero-likelihood reads stay in raw denominator and never become inferred outcomes', () => {
  const row = samples(
    [
      [-1, 1, 1, -1],
      [-1, 1, -1, 1],
    ],
    [2, 3],
  );
  const r = infer(problem, row, { ...options, flipNumerator: 0 });
  assert.equal(r.status, 'model-contradicted');
  assert.equal(r.zeroLikelihoodReads, 3);
  assert.deepEqual(r.allShotCandidatePosteriorMass, p(2, 5));
  assert.deepEqual(r.candidates[0]?.compatibleShotWeightedPosterior, p(1));
});
test('independent exhaustive likelihood census across 48 observed masks', () => {
  for (let seed = 0; seed < 48; seed++) {
    const n = 3,
      m = 2,
      mask = seed % 64;
    const probs: AssignmentProblem = {
      ...problem,
      agentIds: ['a', 'b', 'c'],
      weights: [
        [0, 0, 0],
        [0, 0, 0],
      ],
      ineligible: [
        [false, seed % 3 === 0, false],
        [false, false, seed % 2 === 0],
      ],
    };
    const valid: number[][] = [];
    for (let a = 0; a < n; a++)
      for (let b = 0; b < n; b++)
        if (a !== b && !probs.ineligible[0]![a] && !probs.ineligible[1]![b]) valid.push([a, b]);
    const spins = Array.from({ length: m * n }, (_, q) => (mask & (1 << q) ? -1 : 1));
    const F = 1n,
      G = 4n;
    const likelihood = (c: number[]) => {
      let d = 0;
      for (let t = 0; t < m; t++)
        for (let a = 0; a < n; a++) if (spins[t * n + a] !== (a === c[t] ? -1 : 1)) d++;
      return F ** BigInt(d) * G ** BigInt(m * n - d);
    };
    const norm = valid.reduce((s, c) => s + likelihood(c), 0n);
    const r = infer(probs, samples([spins], [1]), {
      ...options,
      flipDenominator: 5,
      candidates: valid,
    });
    assert.deepEqual(r.allShotCandidatePosteriorMass, p(1));
    for (const v of r.candidates) {
      const x = v.allShotWeightedPosterior;
      assert.equal(BigInt(x.numerator) * norm, BigInt(x.denominator) * likelihood(v.assignment));
    }
  }
});
test('budget exhaustion and duplicate or illegal candidates refuse incomplete posterior', () => {
  const r = samples([[1, 1, 1, 1]], [1]);
  assert.throws(() => infer(problem, r, { ...options, maxTransitions: 1 }), /transition budget/);
  assert.throws(() => infer(problem, r, { ...options, maxStates: 1 }), /state budget/);
  assert.throws(
    () =>
      infer(problem, r, {
        ...options,
        candidates: [
          [0, 1],
          [0, 1],
        ],
      }),
    /Duplicate/,
  );
  assert.throws(() => infer(problem, r, { ...options, candidates: [[0, 0]] }), /Invalid legal/);
});
