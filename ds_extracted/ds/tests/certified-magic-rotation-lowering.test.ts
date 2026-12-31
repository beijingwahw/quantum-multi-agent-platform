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

test('inverse signed Pauli rotations cancel only across commuting supports and the whole source proof is replayed', () => {
  const cancelled = certifyMagicRotationLowering({
    ...r,
    cancelInverseCommutingRotations: true,
    operations: [
      { id: 't0', gate: 't', qubits: [0] },
      { id: 'x', gate: 'x', qubits: [0] },
      { id: 't1', gate: 't', qubits: [0] },
    ],
  });
  assert.equal(cancelled.status, 'no-magic-demand');
  assert.equal(cancelled.certificate?.signedRotations.length, 2);
  assert.equal(cancelled.certificate?.scheduledRotations.length, 0);
  assert.equal(cancelled.certificate?.wholeCompositeVerified, true);
  const cross = certifyMagicRotationLowering({
    ...r,
    logicalQubits: 2,
    cancelInverseCommutingRotations: true,
    operations: [
      { id: 'a', gate: 't', qubits: [0] },
      { id: 'b', gate: 't', qubits: [1] },
      { id: 'c', gate: 'tdg', qubits: [0] },
    ],
  });
  assert.equal(cross.certificate?.scheduledRotations.length, 1);
  assert.deepEqual(cross.certificate?.cancellations, [
    { leftId: 'a', rightId: 'c', commutedAcrossIds: ['b'] },
  ]);
  const blocked = certifyMagicRotationLowering({
    ...r,
    cancelInverseCommutingRotations: true,
    operations: [
      { id: 'a', gate: 't', qubits: [0] },
      { id: 'h0', gate: 'h', qubits: [0] },
      { id: 'b', gate: 't', qubits: [0] },
      { id: 'h1', gate: 'h', qubits: [0] },
      { id: 'c', gate: 'tdg', qubits: [0] },
    ],
  });
  assert.equal(blocked.certificate?.scheduledRotations.length, 3);
  assert.equal(blocked.certificate?.cancellations.length, 0);
});

test('same-sign commuting T rotations fuse to final Clifford and conjugate later anticommuting axes exactly', () => {
  const pair = certifyMagicRotationLowering({
    ...r,
    fuseSameSignCommutingRotations: true,
    operations: [
      { id: 'a', gate: 't', qubits: [0] },
      { id: 'b', gate: 't', qubits: [0] },
    ],
  });
  assert.equal(pair.status, 'no-magic-demand');
  assert.equal(pair.certificate?.fusions.length, 1);
  const conjugated = certifyMagicRotationLowering({
    ...r,
    fuseSameSignCommutingRotations: true,
    operations: [
      { id: 'a', gate: 't', qubits: [0] },
      { id: 'b', gate: 't', qubits: [0] },
      { id: 'h', gate: 'h', qubits: [0] },
      { id: 'xrot', gate: 't', qubits: [0] },
    ],
  });
  assert.equal(conjugated.status, 'exact-scheduled-magic-rotation-lowering');
  assert.deepEqual(
    conjugated.certificate?.scheduledRotations.map((x) => [x.pauli, x.gate]),
    [['Y', 'tdg']],
  );
  assert.equal(conjugated.certificate?.wholeCompositeVerified, true);
});
