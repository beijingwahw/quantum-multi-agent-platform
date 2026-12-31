import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyCliffordCircuit,
  type CertifiedCliffordCircuitRequest,
} from '../src/research/certified-clifford-circuit.js';
const c = (r: number, i = 0, d = 1) => ({
  realNumerator: r,
  imaginaryNumerator: i,
  denominator: d,
});
const basis = (n: number, i: number) => Array.from({ length: n }, (_, j) => c(i === j ? 1 : 0));
const I = (n: number) =>
  Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => c(i === j ? 1 : 0)));
const H = Array.from({ length: 4 }, (_, i) =>
  Array.from({ length: 4 }, (_, j) =>
    (i & 1) !== (j & 1) ? c(0) : i & 2 && j & 2 ? c(-1, -1, 2) : c(1, 1, 2),
  ),
);
const stage = {
  codeVectors: [basis(4, 0), basis(4, 2)],
  physicalUnitary: H,
  postGateNoise: [{ id: 'I', matrix: I(4), weight: { numerator: '1', denominator: '1' } }],
  maxRationalBits: 256,
  maxWork: 100000,
};
const r: CertifiedCliffordCircuitRequest = {
  logicalQubits: 1,
  operations: [
    { id: 'h0', gate: 'h', qubits: [0], physical: stage },
    { id: 'h1', gate: 'h', qubits: [0], physical: stage },
  ],
  assumptions: 'fresh-declared-noise-and-reset-recovery-environment-per-stage',
  maxRationalBits: 256,
  maxWork: 1000000,
};
test('symbolic H uses an exact rational projective representative, and two H compose identity channel', () => {
  const e = certifyCliffordCircuit(r);
  assert.equal(e.status, 'exact-symbolic-clifford-circuit-certified');
  assert.equal(e.sourceMap?.length, 2);
  assert.equal(
    certifyCliffordCircuit({ ...r, operations: [{ ...r.operations[0]!, gate: 'z' }] }).status,
    'symbolic-clifford-circuit-not-certified',
  );
});
test('little-endian controlled-X and controlled-Z verify on a two-logical-qubit full code', () => {
  const stage2 = { ...stage, codeVectors: [0, 1, 2, 3].map((i) => basis(4, i)) };
  const cx = Array.from({ length: 4 }, (_, row) =>
    Array.from({ length: 4 }, (_, col) => c(row === (col & 1 ? col ^ 2 : col) ? 1 : 0)),
  );
  const cz = Array.from({ length: 4 }, (_, row) =>
    Array.from({ length: 4 }, (_, col) => c(row === col ? (col === 3 ? -1 : 1) : 0)),
  );
  const result = certifyCliffordCircuit({
    ...r,
    logicalQubits: 2,
    operations: [
      { id: 'cx', gate: 'cx', qubits: [0, 1], physical: { ...stage2, physicalUnitary: cx } },
      { id: 'cz', gate: 'cz', qubits: [0, 1], physical: { ...stage2, physicalUnitary: cz } },
    ],
  });
  assert.equal(result.status, 'exact-symbolic-clifford-circuit-certified');
  assert.throws(
    () => certifyCliffordCircuit({ ...r, operations: [{ ...r.operations[0]!, qubits: [1] }] }),
    /operation/,
  );
});
