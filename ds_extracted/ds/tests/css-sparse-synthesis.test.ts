import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  synthesizeCssSparseDiagonalAction,
  certifyCssSparseDiagonalAction,
} from '../src/research/css-sparse-diagonal-certificate.js';
import { certifyCssDiagonalAction } from '../src/research/css-diagonal-certificate.js';
const budgets = { maxMonomials: 20000, maxOperations: 4_000_000 };
test('single-qubit candidate menu synthesizes verified transversal Steane logical S but rejects logical T', () => {
  const rows = ['0001111', '0110011', '1010101'];
  const base = {
    physicalQubits: 7,
    xChecks: rows,
    zChecks: rows,
    logicalX: ['1111111'],
    precision: 3,
    candidateSupports: Array.from({ length: 7 }, (_, i) => [i]),
    ...budgets,
  };
  const s = synthesizeCssSparseDiagonalAction({
    ...base,
    targetTerms: [{ qubits: [0], exponent: 2 }],
  });
  assert.equal(s.status, 'certified');
  assert.equal(s.certificate.minimumDiagonalHierarchyLevel, 2);
  assert.equal(s.certificate.matchesExpected, true);
  const exhaustive = certifyCssDiagonalAction({
    ...base,
    modulus: 8,
    phaseTerms: s.phaseTerms,
    maxBasisStates: 16,
    maxPhaseTermChecks: 112,
    expectedLogicalPhases: [0, 2],
  });
  assert.equal(exhaustive.status, 'certified');
  assert.equal(exhaustive.matchesExpected, true);
  const t = synthesizeCssSparseDiagonalAction({
    ...base,
    targetTerms: [{ qubits: [0], exponent: 1 }],
  });
  assert.equal(t.status, 'infeasible');
  assert.ok(t.modular.witness);
});
test('missing physical triple cannot synthesize CCZ from a fixed diagonal monomial menu', () => {
  const base = {
    physicalQubits: 3,
    xChecks: [],
    zChecks: [],
    logicalX: ['100', '010', '001'],
    precision: 3,
    targetTerms: [{ qubits: [0, 1, 2], exponent: 4 }],
    ...budgets,
  };
  const missing = synthesizeCssSparseDiagonalAction({
    ...base,
    candidateSupports: [[0], [1], [2], [0, 1], [0, 2], [1, 2]],
  });
  assert.equal(missing.status, 'infeasible');
  const got = synthesizeCssSparseDiagonalAction({
    ...base,
    candidateSupports: [[0], [1], [2], [0, 1], [0, 2], [1, 2], [0, 1, 2]],
  });
  assert.equal(got.status, 'certified');
  assert.deepEqual(got.phaseTerms, [{ qubits: [0, 1, 2], exponent: 4 }]);
  assert.equal(got.certificate.minimumDiagonalHierarchyLevel, 3);
});
test('sparse synthesis of 16 independent logical Zs does not enumerate 2^32 physical basis states', () => {
  const n = 32,
    row = (sites: number[]) =>
      Array.from({ length: n }, (_, i) => (sites.includes(i) ? '1' : '0')).join('');
  const r = synthesizeCssSparseDiagonalAction({
    physicalQubits: n,
    xChecks: Array.from({ length: 16 }, (_, i) => row([2 * i, 2 * i + 1])),
    zChecks: [],
    logicalX: Array.from({ length: 16 }, (_, i) => row([2 * i])),
    precision: 3,
    candidateSupports: Array.from({ length: n }, (_, i) => [i]),
    targetTerms: Array.from({ length: 16 }, (_, i) => ({ qubits: [i], exponent: 4 })),
    ...budgets,
  });
  assert.equal(r.status, 'certified');
  assert.equal(r.certificate.implicitBasisStates, (1n << 32n).toString());
  assert.equal(r.certificate.logicalTerms.length, 16);
  assert.equal(r.certificate.minimumDiagonalHierarchyLevel, 1);
});
test('fixed-zero sector remains explicit and budgets do not return a partial circuit', () => {
  const base = {
    physicalQubits: 3,
    xChecks: ['110'],
    zChecks: [],
    logicalX: ['100', '001'],
    precision: 3,
    candidateSupports: [[0], [1], [2], [1, 2]],
    targetTerms: [{ qubits: [0], exponent: 4 }],
    ...budgets,
  };
  const r = synthesizeCssSparseDiagonalAction({ ...base, fixedLogicalZero: [1] });
  assert.equal(r.status, 'certified');
  assert.equal(r.certificate.scope, 'fixed-zero-sector');
  assert.equal(
    certifyCssSparseDiagonalAction({ ...base, phaseTerms: r.phaseTerms, fixedLogicalZero: [1] })
      .status,
    'certified',
  );
  assert.equal(
    synthesizeCssSparseDiagonalAction({ ...base, maxOperations: 1 }).status,
    'budget-exceeded',
  );
});
test('small CSS monomial menu can request exact minimum nonzero support', () => {
  const rows = ['0001111', '0110011', '1010101'];
  const r = synthesizeCssSparseDiagonalAction({
    physicalQubits: 7,
    xChecks: rows,
    zChecks: rows,
    logicalX: ['1111111'],
    precision: 3,
    candidateSupports: Array.from({ length: 7 }, (_, i) => [i]),
    targetTerms: [{ qubits: [0], exponent: 2 }],
    minimizeSupportMaxSubsets: 128,
    ...budgets,
  });
  assert.equal(r.status, 'certified');
  assert.equal(r.modular.status, 'optimal');
  if (r.modular.status === 'optimal') assert.equal(r.modular.minimumSupport, r.phaseTerms.length);
});
