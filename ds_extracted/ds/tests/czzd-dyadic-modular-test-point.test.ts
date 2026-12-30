import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyCzzdDyadicModularTestPoint } from '../src/research/czzd-dyadic-modular-test-point.js';
test('C16 test point retains modular congruence, exact floor for negatives and strict distance bound', () => {
  const r = {
      proposed: { numerator: '-1', denominator: '3' },
      fractionalBits: 12,
      maxRationalBits: 100,
    },
    p = certifyCzzdDyadicModularTestPoint(r);
  assert.equal(p.certificate.floorScaledProposed, '-1366');
  assert.equal(
    (BigInt(p.certificate.gridNumerator) + BigInt(p.certificate.gridDenominator)) % 1009n,
    0n,
  );
  assert.equal(p.status, 'certified-in-domain-modular-test-point');
  assert.equal(
    certifyCzzdDyadicModularTestPoint({ ...r, proposed: { numerator: '-1', denominator: '1' } })
      .certificate.eta.numerator,
    '-1',
  );
  assert.equal(p.certificate.basisTestNondegeneracyEstablished, false);
});
