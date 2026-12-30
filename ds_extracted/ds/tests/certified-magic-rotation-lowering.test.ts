import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyMagicRotationLowering,
  type CertifiedMagicRotationLoweringRequest,
} from '../src/research/certified-magic-rotation-lowering.js';
const r: CertifiedMagicRotationLoweringRequest = {
  logicalQubits: 1,
  operations: [
    { id: 'h0', gate: 'h', qubits: [0] },
    { id: 't0', gate: 't', qubits: [0] },
    { id: 'h1', gate: 'h', qubits: [0] },
  ],
  supply: {
    contextId: 'declared-magic',
    factories: 2,
    factoryPeriodCycles: 3,
    measurementCycles: 1,
    maxExactTransitions: 100,
  },
  maxRationalBits: 256,
  maxWorkPerCheck: 10000,
  maxTotalWork: 1000000,
};
test('Hadamard conjugates T into an exact X Pauli gadget and verifies whole scheduled composite', () => {
  const e = certifyMagicRotationLowering(r);
  assert.equal(e.status, 'exact-scheduled-magic-rotation-lowering');
  assert.deepEqual(e.certificate?.signedRotations, [
    { id: 't0', pauli: 'X', gate: 't', sourceGate: 't', sign: 1 },
  ]);
  assert.equal(e.certificate?.wholeCompositeVerified, true);
});
test('negative Pauli sign inverts rotation and disjoint rotations share a declared supply slot', () => {
  const signed = certifyMagicRotationLowering({
    ...r,
    operations: [
      { id: 't0', gate: 't', qubits: [0] },
      { id: 'x', gate: 'x', qubits: [0] },
      { id: 't1', gate: 't', qubits: [0] },
    ],
  });
  assert.equal(signed.status, 'exact-scheduled-magic-rotation-lowering');
  assert.deepEqual(
    signed.certificate?.signedRotations.map((v) => [v.pauli, v.gate, v.sign]),
    [
      ['Z', 't', 1],
      ['Z', 'tdg', -1],
    ],
  );
  const batch = certifyMagicRotationLowering({
    ...r,
    logicalQubits: 2,
    operations: [
      { id: 't0', gate: 't', qubits: [0] },
      { id: 't1', gate: 'tdg', qubits: [1] },
    ],
  });
  assert.equal(batch.status, 'exact-scheduled-magic-rotation-lowering');
  assert.equal(batch.certificate?.batchPlan?.batches.length, 1);
  assert.equal(
    certifyMagicRotationLowering({ ...r, operations: [{ id: 'h', gate: 'h', qubits: [0] }] })
      .status,
    'no-magic-demand',
  );
  assert.equal(
    certifyMagicRotationLowering({ ...r, maxTotalWork: 1 }).status,
    'work-budget-exhausted',
  );
});
