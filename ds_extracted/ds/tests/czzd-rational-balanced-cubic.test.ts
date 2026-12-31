import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyCzzdRationalBalancedCubic } from '../src/research/czzd-rational-balanced-cubic.js';
import { projectCzzdModularSignedCayleyToSU8 } from '../src/research/czzd-modular-signed-cayley-projection.js';
const identity = Array.from({ length: 8 }, (_, i) =>
    Array.from({ length: 8 }, (_, j) => ({
      realNumerator: i === j ? '1' : '0',
      imaginaryNumerator: '0',
      denominator: '1',
    })),
  ),
  outputBasis = {
    u: { numerator: '1', denominator: '1' },
    v: { numerator: '0', denominator: '1' },
  };
test('exact rational balanced cubic detects identically zero and reconstructs a nonzero projected target cubic', () => {
  const id = certifyCzzdRationalBalancedCubic({
    exactUnitary: identity,
    outputBasis,
    maxRationalBits: 1024,
  });
  assert.equal(id.status, 'balanced-cubic-identically-zero');
  assert.equal(id.certificate?.selectedCoordinateAxis, 'Y');
  const p = projectCzzdModularSignedCayleyToSU8({
    approximation: identity,
    fractionalGridBits: 8,
    maxRationalBits: 4096,
  });
  const q = certifyCzzdRationalBalancedCubic({
    exactUnitary: p.certificate.projection.certificate.matrix,
    outputBasis,
    maxRationalBits: 4096,
  });
  assert.equal(q.status, 'certified-rational-balanced-cubic');
  assert.ok(q.certificate?.coefficients.some((x) => x.numerator !== '0'));
  assert.equal(q.certificate?.exactInputPlaneTraceZero, true);
  assert.equal(q.certificate?.realCompatibleAxesFound, false);
});
