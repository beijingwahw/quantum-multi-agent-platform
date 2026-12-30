import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyComplexDephasingPhaseConsistentRecovery } from '../src/research/complex-dephasing-phase-consistent-recovery.js';
import { verifyComplexDephasingPhaseConsistentRecovery } from '../src/research/complex-dephasing-phase-consistent-replay.js';
const z = (n: number, d = 1, im = 0) => ({
  realNumerator: n,
  imaginaryNumerator: im,
  denominator: d,
});
test('independent gauge edge replay rejects forged phase alignment', () => {
  const r = {
      weightedCorrelation: [
        [z(1), z(0, 1, 1)],
        [z(0, 1, -1), z(1)],
      ],
      maxIntegerBits: 128,
    },
    p = certifyComplexDephasingPhaseConsistentRecovery(r);
  assert.equal(
    verifyComplexDephasingPhaseConsistentRecovery(r, p).status,
    'verified-complex-dephasing-phase-consistent-optimum',
  );
  const bad = structuredClone(p);
  if (!bad.certificate) throw new Error('missing proof');
  bad.certificate.gauge[1] = z(1);
  assert.equal(verifyComplexDephasingPhaseConsistentRecovery(r, bad).status, 'proof-mismatch');
});
