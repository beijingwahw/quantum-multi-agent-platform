import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyComplexDephasingPhaseConsistentRecovery } from '../src/research/complex-dephasing-phase-consistent-recovery.js';
const z = (n: number, d = 1, im = 0) => ({
  realNumerator: n,
  imaginaryNumerator: im,
  denominator: d,
});
test('automatic exact complex phase-consistent recovery saturates modulus bound', () => {
  const p = certifyComplexDephasingPhaseConsistentRecovery({
    weightedCorrelation: [
      [z(1), z(0, 1, 1)],
      [z(0, 1, -1), z(1)],
    ],
    maxIntegerBits: 128,
  });
  assert.equal(p.status, 'certified-complex-dephasing-phase-consistent-optimum');
  assert.deepEqual(p.certificate?.exactOptimum, { numerator: '1', denominator: '1' });
  assert.equal(p.certificate?.rankOneRecoveryCertified, true);
});
test('complex frustrated chord withholds equality, irrational magnitude remains scoped', () => {
  const M = [
    [z(1), z(-1, 2), z(-1, 2), z(0)],
    [z(-1, 2), z(1), z(-1, 2), z(0)],
    [z(-1, 2), z(-1, 2), z(1), z(0)],
    [z(0), z(0), z(0), z(1)],
  ];
  assert.equal(
    certifyComplexDephasingPhaseConsistentRecovery({ weightedCorrelation: M, maxIntegerBits: 128 })
      .status,
    'complex-dephasing-phase-frustration-detected',
  );
  assert.equal(
    certifyComplexDephasingPhaseConsistentRecovery({
      weightedCorrelation: [
        [z(1), z(1, 2, 1)],
        [z(1, 2, -1), z(1)],
      ],
      maxIntegerBits: 128,
    }).status,
    'phase-consistent-nonrational-magnitude-withheld',
  );
});
