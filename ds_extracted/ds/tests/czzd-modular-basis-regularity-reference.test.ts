import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyCzzdModularBasisRegularityReference } from '../src/research/czzd-modular-basis-regularity-reference.js';
test('all four nonzero Lemma C4 residues are computed from a single paired modular reference', () => {
  const r = certifyCzzdModularBasisRegularityReference(1_000_000);
  assert.equal(r.status, 'reproduced-all-four-Lemma-C4-residues');
  assert.deepEqual(r.certificate?.residues, { deltaT: 278, deltaK: 26, deltaB: 994, deltaP: 649 });
  assert.equal(r.certificate?.fullBasisSearchEstablished, false);
  assert.equal(
    certifyCzzdModularBasisRegularityReference(1).status,
    'basis-residue-reference-withheld',
  );
});
