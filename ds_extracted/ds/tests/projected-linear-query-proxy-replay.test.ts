import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyProjectedLinearQueryProxy } from '../src/research/projected-linear-query-proxy.js';
import { verifyProjectedLinearQueryProxy } from '../src/research/projected-linear-query-proxy-replay.js';
const z = (n: number, d = 1) => ({ realNumerator: n, imaginaryNumerator: 0, denominator: d });
test('independent dyadic root grid and precision-bit inequalities verify additive terms', () => {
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
    p = certifyProjectedLinearQueryProxy(r);
  assert.equal(
    verifyProjectedLinearQueryProxy(r, p).status,
    'verified-projected-linear-query-term-proxy',
  );
  const bad = structuredClone(p);
  if (!bad.certificate) throw new Error('missing proxy');
  bad.certificate.precisionBits = 19;
  assert.equal(verifyProjectedLinearQueryProxy(r, bad).status, 'proof-mismatch');
});
