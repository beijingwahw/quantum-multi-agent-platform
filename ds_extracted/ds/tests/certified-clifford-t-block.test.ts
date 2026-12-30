import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyCliffordTBlock,
  type CertifiedCliffordTBlockRequest,
} from '../src/research/certified-clifford-t-block.js';
const c = (r: number, i = 0) => ({ realNumerator: r, imaginaryNumerator: i, denominator: 1 });
const basis = (n: number, i: number) => Array.from({ length: n }, (_, j) => c(i === j ? 1 : 0));
const I = (n: number) =>
  Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => c(i === j ? 1 : 0)));
const S = Array.from({ length: 4 }, (_, i) =>
  Array.from({ length: 4 }, (_, j) => (i === j ? (i < 2 ? c(1) : c(0, 1)) : c(0))),
);
const r: CertifiedCliffordTBlockRequest = {
  symbolic: {
    logicalQubits: 1,
    operations: [
      { id: 't0', gate: 't', qubits: [0] },
      { id: 't1', gate: 't', qubits: [0] },
    ],
    maxRationalBits: 256,
    maxWork: 10000,
  },
  physical: {
    codeVectors: [basis(4, 0), basis(4, 2)],
    physicalUnitary: S,
    postGateNoise: [{ id: 'I', matrix: I(4), weight: { numerator: '1', denominator: '1' } }],
    maxRationalBits: 256,
    maxWork: 100000,
  },
  maxWork: 200000,
};
test('grouped T squared is exactly certified by a declared physical logical S block without pretending to certify isolated T', () => {
  const e = certifyCliffordTBlock(r);
  assert.equal(e.status, 'exact-grouped-clifford-t-block-certified');
  assert.equal(e.symbolic?.certificate?.tCount, 2);
  const one = certifyCliffordTBlock({
    ...r,
    symbolic: { ...r.symbolic, operations: [r.symbolic.operations[0]!] },
  });
  assert.equal(one.status, 'algebraic-block-rational-representation-unavailable');
  assert.equal(one.physical, null);
  assert.equal(
    certifyCliffordTBlock({ ...r, physical: { ...r.physical, physicalUnitary: I(4) } }).status,
    'physical-block-not-certified',
  );
  assert.equal(certifyCliffordTBlock({ ...r, maxWork: 1 }).status, 'block-work-budget-exhausted');
});
