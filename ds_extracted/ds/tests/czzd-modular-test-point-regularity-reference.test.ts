import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyCzzdModularTestPointRegularityReference } from '../src/research/czzd-modular-test-point-regularity-reference.js';
test('reproduce all three C22 axis rows from actual residue cubic and q/symmetry polynomials', () => {
  const p = certifyCzzdModularTestPointRegularityReference(1_000_000);
  assert.equal(p.status, 'reproduced-all-three-C22-test-point-regularity-rows');
  assert.deepEqual(
    p.certificate?.rows.map((x) => [
      x.leading,
      x.derivativeResultant,
      x.qResultant,
      x.symmetryResultant,
    ]),
    [
      [475, 28, 396, 467],
      [676, 83, 119, 649],
      [211, 241, 275, 542],
    ],
  );
  assert.equal(p.certificate?.fullBasisSearchEstablished, false);
});
