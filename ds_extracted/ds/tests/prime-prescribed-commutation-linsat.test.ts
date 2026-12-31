import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  solvePrimePrescribedCommutationLinSat,
  type PrimePrescribedCommutationLinSatRequest,
} from '../src/research/prime-prescribed-commutation-linsat.js';
import { verifyPrimePrescribedCommutationLinSat } from '../src/research/prime-prescribed-commutation-linsat-replay.js';
test('Peres Mermin square obtains minimal two-qubit Pauli solution and explicit classical contradiction', () => {
  // XI IX XX / IZ ZI ZZ / XZ ZX YY; x followed by z coordinates.
  const a = [
    [1, 0, 0, 0],
    [0, 1, 0, 0],
    [1, 1, 0, 0],
    [0, 0, 0, 1],
    [0, 0, 1, 0],
    [0, 0, 1, 1],
    [1, 0, 0, 1],
    [0, 1, 1, 0],
    [1, 1, 1, 1],
  ];
  const groups = [
    [0, 1, 2],
    [3, 4, 5],
    [6, 7, 8],
    [0, 3, 6],
    [1, 4, 7],
    [2, 5, 8],
  ];
  const r: PrimePrescribedCommutationLinSatRequest = {
    prime: 2,
    commutation: a.map((x) =>
      a.map((y) => (x[2]! * y[0]! + x[3]! * y[1]! + y[2]! * x[0]! + y[3]! * x[1]!) % 2),
    ),
    equations: groups.map((xs, i) => ({
      coefficients: a.map((_v, j) => +xs.includes(j)),
      target: i === 5 ? 1 : 0,
    })),
    maximumAlgebraWork: 1000000,
  };
  const q = solvePrimePrescribedCommutationLinSat(r);
  assert.equal(q.status, 'certified-prime-linsat-operator-satisfiable');
  assert.ok(q.certificate && 'assignment' in q.certificate);
  assert.equal(q.certificate.minimalPauliQudits, 2);
  assert.equal(q.certificate.classicalSatisfiable, false);
  assert.equal(q.certificate.contextualGap, true);
  assert.equal(
    verifyPrimePrescribedCommutationLinSat(r, q).status,
    'verified-prime-prescribed-commutation-linsat',
  );
  const bad = structuredClone(q);
  assert.ok(bad.certificate && 'assignment' in bad.certificate && bad.certificate.assignment);
  bad.certificate.assignment[0]!.phase = (bad.certificate.assignment[0]!.phase + 2) % 4;
  assert.equal(verifyPrimePrescribedCommutationLinSat(r, bad).status, 'proof-mismatch');
});
test('prime qutrit phase corrections, noncentral and local incompatibility controls', () => {
  const r: PrimePrescribedCommutationLinSatRequest = {
    prime: 3,
    commutation: [
      [0, 2, 0],
      [1, 0, 1],
      [0, 2, 0],
    ],
    equations: [{ coefficients: [1, 0, 2], target: 1 }],
    maximumAlgebraWork: 100000,
  };
  const q = solvePrimePrescribedCommutationLinSat(r);
  assert.equal(q.status, 'certified-prime-linsat-operator-satisfiable');
  assert.equal(
    verifyPrimePrescribedCommutationLinSat(r, q).status,
    'verified-prime-prescribed-commutation-linsat',
  );
  const unsat = { ...r, equations: [...r.equations, { coefficients: [1, 0, 2], target: 2 }] };
  const a = solvePrimePrescribedCommutationLinSat(unsat);
  assert.equal(a.status, 'certified-prime-linsat-phase-inconsistent');
  assert.equal(
    verifyPrimePrescribedCommutationLinSat(unsat, a).status,
    'verified-prime-prescribed-commutation-linsat',
  );
  const non = { ...r, equations: [{ coefficients: [1, 0, 0], target: 0 }] },
    b = solvePrimePrescribedCommutationLinSat(non);
  assert.equal(b.status, 'prime-linsat-noncentral-equation-unsatisfiable');
  assert.equal(
    verifyPrimePrescribedCommutationLinSat(non, b).status,
    'verified-prime-linsat-noncentral-equation-unsatisfiable',
  );
  const local = { ...r, equations: [{ coefficients: [1, 1, 0], target: 0 }] },
    c = solvePrimePrescribedCommutationLinSat(local);
  assert.equal(c.status, 'prime-linsat-local-compatibility-withheld');
  assert.equal(
    verifyPrimePrescribedCommutationLinSat(local, c).status,
    'verified-prime-linsat-local-compatibility-withheld',
  );
  assert.equal(
    solvePrimePrescribedCommutationLinSat({ ...r, maximumAlgebraWork: 1 }).status,
    'prime-linsat-work-withheld',
  );
});
test('seeded alternating matrices over four primes admit minimum-dimensional normalized labels with zero equations', () => {
  let seed = 19013;
  const sample = (p: number) => {
    seed = (1664525 * seed + 1013904223) >>> 0;
    return seed % p;
  };
  for (const p of [2, 3, 5, 7])
    for (let t = 0; t < 8; t++) {
      const n = 3 + (t % 5),
        M = Array.from({ length: n }, () => Array<number>(n).fill(0));
      for (let i = 0; i < n; i++)
        for (let j = i + 1; j < n; j++) {
          const a = sample(p);
          M[i]![j] = a;
          M[j]![i] = (p - a) % p;
        }
      const r = {
        prime: p,
        commutation: M,
        equations: [{ coefficients: Array<number>(n).fill(0), target: 0 }],
        maximumAlgebraWork: 1000000,
      };
      const q = solvePrimePrescribedCommutationLinSat(r);
      assert.equal(q.status, 'certified-prime-linsat-operator-satisfiable');
      assert.equal(
        verifyPrimePrescribedCommutationLinSat(r, q).status,
        'verified-prime-prescribed-commutation-linsat',
      );
    }
});
