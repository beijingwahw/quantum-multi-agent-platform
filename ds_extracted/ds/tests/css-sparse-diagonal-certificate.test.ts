import { test } from 'node:test';
import assert from 'node:assert/strict';
import { certifyCssSparseDiagonalAction } from '../src/research/css-sparse-diagonal-certificate.js';
import {
  certifyCssDiagonalAction,
  type CssDiagonalPhaseTerm,
} from '../src/research/css-diagonal-certificate.js';
const budgets = { maxMonomials: 20000, maxOperations: 1_000_000 };
test('64 logical Z gates on 128 physical qubits are certified without a 2^128 basis enumeration', () => {
  const n = 128,
    row = (sites: number[]) =>
      Array.from({ length: n }, (_, i) => (sites.includes(i) ? '1' : '0')).join('');
  const xChecks = Array.from({ length: 64 }, (_, i) => row([2 * i, 2 * i + 1])),
    logicalX = Array.from({ length: 64 }, (_, i) => row([2 * i]));
  const phaseTerms = Array.from({ length: n }, (_, i) => ({ qubits: [i], exponent: 4 }));
  const r = certifyCssSparseDiagonalAction({
    physicalQubits: n,
    xChecks,
    zChecks: [],
    logicalX,
    phaseTerms,
    precision: 3,
    ...budgets,
  });
  assert.equal(r.status, 'certified');
  assert.equal(r.implicitBasisStates, (1n << 128n).toString());
  assert.equal(r.logicalTerms.length, 64);
  assert.ok(r.logicalTerms.every((t) => t.exponent === 4 && t.qubits.length === 1));
  assert.equal(r.minimumDiagonalHierarchyLevel, 1);
});
test('coherent sparse monomial certificate separates controlled-S and CCZ hierarchy level', () => {
  const code = {
    physicalQubits: 3,
    xChecks: [],
    zChecks: [],
    logicalX: ['100', '010', '001'],
    precision: 3,
    ...budgets,
  };
  const r = certifyCssSparseDiagonalAction({
    ...code,
    phaseTerms: [
      { qubits: [0, 1], exponent: 2 },
      { qubits: [0, 1, 2], exponent: 4 },
    ],
  });
  assert.equal(r.status, 'certified');
  assert.equal(r.minimumDiagonalHierarchyLevel, 3);
  const cancel = certifyCssSparseDiagonalAction({
    ...code,
    phaseTerms: [
      { qubits: [0], exponent: 1 },
      { qubits: [0], exponent: -1 },
    ],
  });
  assert.equal(cancel.minimumDiagonalHierarchyLevel, 0);
});
test('fixed-zero principal sector is explicitly not a full CSS code certificate', () => {
  const r = {
    physicalQubits: 3,
    xChecks: ['110'],
    zChecks: [],
    logicalX: ['100', '001'],
    precision: 3,
    phaseTerms: [{ qubits: [1, 2], exponent: 4 }],
    ...budgets,
  };
  const full = certifyCssSparseDiagonalAction(r);
  assert.equal(full.status, 'not-preserved');
  assert.equal(full.witness.differenceExponent, 4);
  const restricted = certifyCssSparseDiagonalAction({ ...r, fixedLogicalZero: [1] });
  assert.equal(restricted.status, 'certified');
  assert.equal(restricted.scope, 'fixed-zero-sector');
  assert.deepEqual(restricted.activeLogicalQubits, [0]);
  assert.equal(restricted.minimumDiagonalHierarchyLevel, 0);
});
test('64 seeded small arbitrary physical phase polynomials independently match exhaustive CSS cosets', () => {
  let seed = 93;
  const rand = (n: number) => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 8) % n;
  for (let t = 0; t < 64; t++) {
    const physicalQubits = 5,
      xChecks = ['11000', '00110'],
      zChecks: string[] = [],
      logicalX = ['10000', '00100', '00001'],
      precision = 1 + rand(4);
    const phaseTerms: CssDiagonalPhaseTerm[] = Array.from({ length: 10 }, () => ({
      qubits: Array.from({ length: 5 }, (_, i) => i).filter(() => rand(2) === 1),
      exponent: rand(19) - 9,
    }));
    const sparse = certifyCssSparseDiagonalAction({
      physicalQubits,
      xChecks,
      zChecks,
      logicalX,
      precision,
      phaseTerms,
      ...budgets,
    });
    const exact = certifyCssDiagonalAction({
      physicalQubits,
      xChecks,
      zChecks,
      logicalX,
      modulus: 1 << precision,
      phaseTerms,
      maxBasisStates: 32,
      maxPhaseTermChecks: 320,
    });
    assert.equal(sparse.status, exact.status);
    if (sparse.status === 'certified') {
      const values = Array.from(
        { length: 8 },
        (_, i) =>
          sparse.logicalTerms.reduce(
            (sum, p) => (p.qubits.every((q) => (i & (1 << q)) !== 0) ? sum + p.exponent : sum),
            0,
          ) %
          (1 << precision),
      );
      assert.deepEqual(values, exact.logicalPhases);
    } else assert.ok(sparse.witness!.differenceExponent !== 0);
  }
});
test('work exhaustion withholds all logical action and noncommuting checks are rejected', () => {
  const r = {
    physicalQubits: 3,
    xChecks: ['110'],
    zChecks: [],
    logicalX: ['100', '001'],
    precision: 3,
    phaseTerms: [{ qubits: [0, 1], exponent: 1 }],
    ...budgets,
  };
  assert.equal(
    certifyCssSparseDiagonalAction({ ...r, maxOperations: 1 }).status,
    'budget-exceeded',
  );
  assert.throws(() => certifyCssSparseDiagonalAction({ ...r, zChecks: ['100'] }), /commute/);
});
test('Steane S dagger and Reed–Muller T dagger sparse logical action agrees with full cosets', () => {
  const steane = ['0001111', '0110011', '1010101'];
  const s = certifyCssSparseDiagonalAction({
    physicalQubits: 7,
    xChecks: steane,
    zChecks: steane,
    logicalX: ['1111111'],
    precision: 2,
    phaseTerms: Array.from({ length: 7 }, (_, i) => ({ qubits: [i], exponent: 1 })),
    expectedLogicalTerms: [{ qubits: [0], exponent: 3 }],
    ...budgets,
  });
  assert.equal(s.status, 'certified');
  assert.equal(s.matchesExpected, true);
  assert.equal(s.minimumDiagonalHierarchyLevel, 2);
  const span = new Set([0]),
    zChecks: string[] = [];
  for (let mask = 1; mask < 1 << 15 && zChecks.length < 10; mask++) {
    let parity = 0,
      label = 0;
    for (let i = 0; i < 15; i++)
      if ((mask & (1 << i)) !== 0) {
        parity ^= 1;
        label ^= i + 1;
      }
    if (parity !== 0 || label !== 0 || span.has(mask)) continue;
    zChecks.push(Array.from({ length: 15 }, (_, i) => String((mask >> i) & 1)).join(''));
    for (const a of [...span]) span.add(a ^ mask);
  }
  const r = certifyCssSparseDiagonalAction({
    physicalQubits: 15,
    xChecks: Array.from({ length: 4 }, (_, bit) =>
      Array.from({ length: 15 }, (_, i) => String(((i + 1) >> bit) & 1)).join(''),
    ),
    zChecks,
    logicalX: ['1'.repeat(15)],
    precision: 3,
    phaseTerms: Array.from({ length: 15 }, (_, i) => ({ qubits: [i], exponent: 1 })),
    ...budgets,
    expectedLogicalTerms: [
      { qubits: [], exponent: 4 },
      { qubits: [0], exponent: 7 },
    ],
  });
  assert.equal(r.status, 'certified');
  assert.equal(r.matchesExpected, true);
  assert.equal(r.minimumDiagonalHierarchyLevel, 3);
  assert.deepEqual(r.logicalTerms, [{ qubits: [0], exponent: 7 }]);
});
test('logical target mismatch provides exact relative exponent witness, ignoring only global phase', () => {
  const r = certifyCssSparseDiagonalAction({
    physicalQubits: 3,
    xChecks: [],
    zChecks: [],
    logicalX: ['100', '010', '001'],
    precision: 3,
    phaseTerms: [
      { qubits: [], exponent: 3 },
      { qubits: [0, 1], exponent: 2 },
    ],
    expectedLogicalTerms: [
      { qubits: [], exponent: 7 },
      { qubits: [0, 1], exponent: 4 },
    ],
    ...budgets,
  });
  assert.equal(r.status, 'logical-target-mismatch');
  assert.equal(r.matchesExpected, false);
  assert.deepEqual(r.targetWitness, {
    logicalBasis: '110',
    expectedExponent: 4,
    observedExponent: 2,
  });
});
