import assert from 'node:assert/strict';
import { test } from 'node:test';
import { projectCzzdModularSignedCayleyToSU8 } from '../src/research/czzd-modular-signed-cayley-projection.js';
const identity = Array.from({ length: 8 }, (_, i) =>
  Array.from({ length: 8 }, (_, j) => ({
    realNumerator: i === j ? '1' : '0',
    imaginaryNumerator: '0',
    denominator: '1',
  })),
);
test('dyadic modular residue correction and signed Cayley projection preserve every prescribed entry pair', () => {
  const p = projectCzzdModularSignedCayleyToSU8({
    approximation: identity,
    fractionalGridBits: 16,
    maxRationalBits: 4096,
  });
  assert.equal(p.status, 'projected-exact-modular-rational-SU8');
  assert.equal(p.certificate.allPrescribedPairedResiduesRetained, true);
  assert.ok(BigInt(p.certificate.maxCenteredAdjustment) <= 504n);
  assert.equal(p.certificate.adjustments.length, 64);
  assert.equal(p.certificate.projection.certificate.exactSpecialUnitary, true);
  assert.equal(p.certificate.basisCubicRegularityEstablished, false);
});
