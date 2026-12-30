import test from 'node:test';
import assert from 'node:assert/strict';
import { certifyAssignmentIsingRobustWitness as certify } from '../src/research/assignment-ising-robust-witness.js';
import { certifyAssignmentIsingSeparation } from '../src/research/assignment-ising-separation.js';
import {
  toIsing,
  decodeCouplingKey,
  type AssignmentProblem,
} from '../src/core/quantum-optimizer.js';
const p: AssignmentProblem = {
  taskIds: ['t'],
  agentIds: ['a', 'b'],
  weights: [[2, 3]],
  ineligible: [[false, false]],
  couplings: new Map(),
  penaltyOneHot: 3,
  penaltyCapacity: 0,
};
const req = { additiveTolerance: 0.2, maxStates: 16, maxPairWork: 10000 };
const nominal = certifyAssignmentIsingSeparation(p, req),
  model = toIsing(p);
function box(delta: number) {
  return {
    linear: model.h.map((v) => ({ min: v - delta, max: v + delta })),
    quadratic: [...model.J].map(([key, v]) => {
      const { q1, q2 } = decodeCouplingKey(key, model.nqubits);
      return { left: q1, right: q2, min: v - delta, max: v + delta };
    }),
  };
}
test('exact nominal and narrow coefficient box certify the same hard-optimal feasible reference', () => {
  const base = {
    ...req,
    isingModelDigest: nominal.isingModelDigest!,
    mode: 'hard-optimality' as const,
  };
  const exact = certify(p, { ...base, ...box(0) });
  assert.equal(exact.status, 'uniform-witness-certified');
  assert.equal(exact.witness?.bits, '01');
  assert.equal(exact.witness?.lowerMarginNumerator, (1n << 1074n).toString());
  const narrow = certify(p, { ...base, ...box(0.01) });
  assert.equal(narrow.status, 'uniform-witness-certified');
  assert.equal(narrow.witness?.bits, '01');
  const wide = certify(p, { ...base, ...box(10) });
  assert.equal(wide.status, 'no-uniform-witness');
  assert.equal(certify(p, { ...base, ...box(0), maxPairWork: 1 }).status, 'budget-exhausted');
  assert.throws(
    () => certify(p, { ...base, ...box(0), isingModelDigest: 'wrong' }),
    /does not bind/,
  );
});
test('all independent coefficient-box corners directly reproduce the worst robust margin for the selected witness', () => {
  const b = box(0.125),
    r = certify(p, {
      ...req,
      isingModelDigest: nominal.isingModelDigest!,
      mode: 'hard-optimality',
      ...b,
    });
  assert.equal(r.status, 'uniform-witness-certified');
  const preferred = r.witness.bits.split('').map((x) => (x === '1' ? -1 : 1));
  let expected = Infinity;
  for (let corner = 0; corner < 8; corner++) {
    const coefficients = [...b.linear, ...b.quadratic].map((e, i) =>
      corner & (1 << i) ? e.max : e.min,
    );
    const energy = (s: number[]) =>
      coefficients[0]! * s[0]! + coefficients[1]! * s[1]! + coefficients[2]! * s[0]! * s[1]!;
    for (const alternative of [
      [1, 1],
      [-1, 1],
      [-1, -1],
    ])
      expected = Math.min(expected, energy(alternative) - energy(preferred));
  }
  const units = BigInt(r.witness.lowerMarginNumerator!);
  assert.equal(units, BigInt(expected * 8) * (1n << 1071n));
});

test('per-excluded uniform cover can certify a box when no single hard-optimal reference does', () => {
  const tied: AssignmentProblem = { ...p, weights: [[0, 0]], penaltyOneHot: 4 };
  const m = toIsing(tied);
  const proof = certifyAssignmentIsingSeparation(tied, req);
  const request = {
    ...req,
    additiveTolerance: 0,
    mode: 'hard-optimality' as const,
    isingModelDigest: proof.isingModelDigest!,
    linear: [
      { min: 0, max: 0 },
      { min: -3, max: 3 },
    ],
    quadratic: [...m.J].map(([key, v]) => {
      const { q1, q2 } = decodeCouplingKey(key, m.nqubits);
      return { left: q1, right: q2, min: v, max: v };
    }),
  };
  assert.equal(certify(tied, request).status, 'no-uniform-witness');
  const covered = certify(tied, { ...request, witnessPolicy: 'per-excluded-state' });
  assert.equal(covered.status, 'uniform-cover-certified');
  if (covered.status !== 'uniform-cover-certified') throw new Error('Expected uniform cover');
  assert.equal(covered.lowerMarginNumerator, (4n << 1074n).toString());
  assert.deepEqual(
    covered.cover.map((x) => [x.excludedBits, x.referenceBits]),
    [
      ['00', '10'],
      ['11', '01'],
    ],
  );
  assert.equal(
    certify(tied, { ...request, witnessPolicy: 'per-excluded-state', maxPairWork: 1 }).status,
    'budget-exhausted',
  );
});
