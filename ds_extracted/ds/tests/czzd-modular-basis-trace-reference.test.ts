import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyCzzdModularBasisTraceReference } from '../src/research/czzd-modular-basis-trace-reference.js';
test('reproduce Lemma C4 Pauli transfer, input plane and two exact basis resultant residues', () => {
  const r = certifyCzzdModularBasisTraceReference(1_000_000);
  assert.equal(r.status, 'reproduced-DeltaT-and-DeltaB-residues');
  assert.deepEqual(r.certificate?.pauliTransfer, [
    [418, 265, 199],
    [607, 281, 798],
    [820, 410, 0],
  ]);
  assert.deepEqual(r.certificate?.inputPlaneCross, [481, 731, 881]);
  assert.equal(r.certificate?.deltaT, 278);
  assert.equal(r.certificate?.deltaB, 994);
  assert.equal(r.certificate?.fullBasisRegularityEstablished, false);
});
