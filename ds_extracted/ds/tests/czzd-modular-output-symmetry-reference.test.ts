import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyCzzdModularOutputSymmetryReference } from '../src/research/czzd-modular-output-symmetry-reference.js';
test('actual paired modular output-symmetry evaluation reproduces cubic, remainder and DeltaP 649', () => {
  const p = certifyCzzdModularOutputSymmetryReference(1_000_000);
  assert.equal(p.status, 'reproduced-DeltaP-residue');
  assert.deepEqual(p.certificate?.balancedCubic, [676, 956, 979, 349]);
  assert.deepEqual(p.certificate?.symmetryRemainder, [924, 465, 968]);
  assert.equal(p.certificate?.reducedResultant, 247);
  assert.equal(p.certificate?.deltaP, 649);
  assert.equal(p.certificate?.fullBasisSearchEstablished, false);
});
