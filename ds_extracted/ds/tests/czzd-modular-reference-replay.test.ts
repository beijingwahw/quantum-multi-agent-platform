import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyCzzdModularRegularityReference } from '../src/research/czzd-modular-regularity-reference.js';
import { verifyCzzdModularRegularityReference } from '../src/research/czzd-modular-reference-replay.js';
test('independent division-free subset determinant census reproduces all signed finite-field witnesses', () => {
  const p = certifyCzzdModularRegularityReference(),
    a = verifyCzzdModularRegularityReference(p, 1_000_000);
  assert.equal(a.status, 'verified-fixed-modular-signed-inverse-certificate');
  assert.equal(a.certificate?.positiveDeterminantProduct, 553);
  assert.equal(
    verifyCzzdModularRegularityReference(p, 1).status,
    'determinant-replay-budget-exhausted',
  );
  const f = structuredClone(p);
  f.certificate.signMasks[0]!.plusDeterminant = 0;
  assert.equal(verifyCzzdModularRegularityReference(f, 1_000_000).status, 'proof-mismatch');
});
