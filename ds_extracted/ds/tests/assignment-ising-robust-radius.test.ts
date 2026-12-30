import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyAssignmentIsingRobustRadius } from '../src/research/assignment-ising-robust-radius.js';
import { certifyAssignmentIsingRobustWitness } from '../src/research/assignment-ising-robust-witness.js';
import {
  toIsing,
  decodeCouplingKey,
  type AssignmentProblem,
} from '../src/core/quantum-optimizer.js';
const p: AssignmentProblem = {
  taskIds: ['t'],
  agentIds: ['a', 'b'],
  weights: [[0, 0]],
  ineligible: [[false, false]],
  couplings: new Map(),
  penaltyOneHot: 4,
  penaltyCapacity: 0,
};
const r = {
  mode: 'hard-optimality' as const,
  additiveTolerance: 0,
  maxStates: 16,
  maxPairWork: 1000,
};
test('strict exact radius ceiling has correct open boundary and matches direct box certificates', () => {
  const result = certifyAssignmentIsingRobustRadius(p, r);
  assert.equal(result.status, 'positive-strict-cover-radius');
  if (result.status === 'positive-strict-cover-radius')
    assert.equal(result.exactIndependentBoxCriterion, true);
  const ceiling = result.strictRadiusCeiling;
  assert.equal(BigInt(ceiling.numerator), BigInt(ceiling.denominator) * (1n << 1074n));
  const m = toIsing(p);
  for (const radius of [0, 0.5, 0.999, 1, 1.1]) {
    const box = {
      linear: m.h.map((v) => ({ min: v - radius, max: v + radius })),
      quadratic: [...m.J].map(([key, v]) => {
        const { q1, q2 } = decodeCouplingKey(key, m.nqubits);
        return { left: q1, right: q2, min: v - radius, max: v + radius };
      }),
    };
    assert.equal(
      certifyAssignmentIsingRobustWitness(p, {
        ...r,
        ...box,
        isingModelDigest: result.nominal.isingModelDigest,
        witnessPolicy: 'per-excluded-state',
      }).status,
      radius < 1 ? 'uniform-cover-certified' : 'no-uniform-cover',
    );
  }
  assert.equal(
    certifyAssignmentIsingRobustRadius(p, { ...r, maxPairWork: 1 }).status,
    'budget-exhausted',
  );
});
test('zero or negative strict margins do not certify even radius zero', () => {
  assert.equal(
    certifyAssignmentIsingRobustRadius({ ...p, penaltyOneHot: 0 }, r).status,
    'no-nonnegative-cover-radius',
  );
  const positive = certifyAssignmentIsingRobustRadius(p, { ...r, additiveTolerance: 4 });
  assert.equal(positive.status, 'no-nonnegative-cover-radius');
});

test('XOR feature-cut cache certifies a 12-bit many-reference problem within a bounded work census', () => {
  const large: AssignmentProblem = {
    taskIds: ['a', 'b', 'c'],
    agentIds: ['0', '1', '2', '3'],
    weights: Array.from({ length: 3 }, () => [0, 0, 0, 0]),
    ineligible: Array.from({ length: 3 }, () => [false, false, false, false]),
    couplings: new Map(),
    penaltyOneHot: 5,
    penaltyCapacity: 5,
  };
  const e = certifyAssignmentIsingRobustRadius(large, {
    mode: 'hard-feasibility',
    additiveTolerance: 0,
    maxStates: 4096,
    maxPairWork: 160000,
  });
  assert.equal(e.status, 'positive-strict-cover-radius');
  if (e.status !== 'positive-strict-cover-radius')
    throw new Error('Expected exact radius certificate');
  assert.equal(e.pairedStateComparisons, 24 * (4096 - 24));
  assert.ok(e.work < 160000);
  assert.equal(e.work, e.precomputedStateWork + e.pairedStateComparisons);
});
