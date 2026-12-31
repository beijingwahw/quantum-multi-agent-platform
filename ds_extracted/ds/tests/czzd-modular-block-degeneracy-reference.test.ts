import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyCzzdModularBlockDegeneracyReference } from '../src/research/czzd-modular-block-degeneracy-reference.js';
test('reproduce Eq C14 quartic elimination DeltaK residues in both modular embeddings', () => {
  const p = certifyCzzdModularBlockDegeneracyReference(1_000_000);
  assert.equal(p.status, 'reproduced-DeltaK-residues');
  assert.equal(p.certificate?.plus.resultant, 26);
  assert.equal(p.certificate?.minus.resultant, 983);
  assert.equal(p.certificate?.sylvesterOrder, 18);
  assert.equal(p.certificate?.fullBasisRegularityEstablished, false);
});
