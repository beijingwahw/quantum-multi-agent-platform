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

test('per-excluded common adverse corner is the exact robust criterion, checked against every independent box corner', () => {
  const tied: AssignmentProblem = { ...p, weights: [[0, 0]], penaltyOneHot: 4 };
  const proof = certifyAssignmentIsingSeparation(tied, req),
    m = toIsing(tied);
  let seed = 192;
  const draw = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  for (let trial = 0; trial < 40; trial++) {
    const linear = m.h.map((v) => ({ min: v - draw(5), max: v + draw(5) }));
    const quadratic = [...m.J].map(([key, v]) => {
      const { q1, q2 } = decodeCouplingKey(key, m.nqubits);
      return { left: q1, right: q2, min: v - draw(5), max: v + draw(5) };
    });
    const report = certify(tied, {
      ...req,
      additiveTolerance: 0,
      mode: 'hard-optimality',
      isingModelDigest: proof.isingModelDigest!,
      linear,
      quadratic,
      witnessPolicy: 'per-excluded-state',
    });
    assert.ok(report.status === 'uniform-cover-certified' || report.status === 'no-uniform-cover');
    if (report.status !== 'uniform-cover-certified' && report.status !== 'no-uniform-cover')
      throw new Error('Expected completed exact cover');
    assert.equal(report.exactIndependentBoxCriterion, true);
    let direct = Infinity;
    for (let corner = 0; corner < 8; corner++) {
      const v = [...linear, ...quadratic].map((e, i) => (corner & (1 << i) ? e.max : e.min));
      const energy = (a: number, b: number) => v[0]! * a + v[1]! * b + v[2]! * a * b;
      direct = Math.min(
        direct,
        Math.min(energy(1, 1), energy(-1, -1)) - Math.min(energy(-1, 1), energy(1, -1)),
      );
    }
    assert.equal(BigInt(report.lowerMarginNumerator!), BigInt(direct) * (1n << 1074n));
    assert.equal(report.status, direct > 0 ? 'uniform-cover-certified' : 'no-uniform-cover');
    assert.equal(report.worstCorner?.gapNumerator, report.lowerMarginNumerator);
  }
});

test('asymmetric weighted XOR cache preserves exact corner criterion under a many-reference bounded census', () => {
  const large: AssignmentProblem = {
    taskIds: ['a', 'b', 'c'],
    agentIds: ['0', '1', '2', '3'],
    weights: Array.from({ length: 3 }, () => [0, 0, 0, 0]),
    ineligible: Array.from({ length: 3 }, () => [false, false, false, false]),
    couplings: new Map(),
    penaltyOneHot: 5,
    penaltyCapacity: 5,
  };
  const model = toIsing(large),
    nominal = certifyAssignmentIsingSeparation(large, { additiveTolerance: 0, maxStates: 4096 });
  const b = {
    linear: model.h.map((v, i) => ({ min: v - 0.01, max: v + 0.02 * (1 + (i % 2)) })),
    quadratic: [...model.J].map(([key, v]) => {
      const { q1, q2 } = decodeCouplingKey(key, model.nqubits);
      return { left: q1, right: q2, min: v - 0.02, max: v + 0.01 };
    }),
  };
  const e = certify(large, {
    ...b,
    isingModelDigest: nominal.isingModelDigest!,
    additiveTolerance: 0,
    maxStates: 4096,
    maxPairWork: 160000,
    mode: 'hard-feasibility',
    witnessPolicy: 'per-excluded-state',
  });
  assert.equal(e.status, 'uniform-cover-certified');
  if (e.status !== 'uniform-cover-certified') throw new Error('Expected exact cover');
  assert.equal(e.pairedStateComparisons, 24 * (4096 - 24));
  assert.equal(e.work, e.precomputedStateWork + e.pairedStateComparisons + e.cornerReplayWork);
  assert.ok(e.work < 160000);
});
