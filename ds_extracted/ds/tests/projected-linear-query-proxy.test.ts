import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyProjectedLinearQueryProxy } from '../src/research/projected-linear-query-proxy.js';
const z = (n: number, d = 1) => ({ realNumerator: n, imaginaryNumerator: 0, denominator: d });
test('additive norm term proxy separates precision and target amplification without claiming actual oracle counts', () => {
  const r = {
      system: {
        matrix: [
          [z(1), z(0)],
          [z(0), z(1)],
        ],
        projector: [
          [z(0), z(0)],
          [z(0), z(1)],
        ],
        rhs: [z(1), z(1, 1000)],
        coarseVector: [z(1), z(1)],
        amplification: { numerator: '1000', denominator: '1' },
        coarseScale: { numerator: '1', denominator: '1' },
        maxIntegerBits: 256,
      },
      epsilon: { numerator: '1', denominator: '1000000' },
      blockEncodingNormalization: { numerator: '1', denominator: '1' },
      dyadicPrecisionBits: 20,
    },
    p = certifyProjectedLinearQueryProxy(r),
    c = p.certificate;
  assert.equal(p.status, 'certified-projected-linear-query-term-proxy');
  assert.equal(c?.precisionBits, 20);
  assert.equal(c?.directPrecisionBits, 30);
  const a = c.additiveMatrixTermUpper,
    m = c.directMultiplicityTermUpper;
  assert(BigInt(a.numerator) * BigInt(m.denominator) < BigInt(m.numerator) * BigInt(a.denominator));
  assert.equal(c?.actualQueriesMeasured, false);
});
