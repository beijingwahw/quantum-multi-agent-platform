import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyPassiveMidpointPiecewiseError } from '../src/research/exact-passive-midpoint-error.js';
import { verifyPassiveMidpointPiecewiseError } from '../src/research/exact-passive-midpoint-error-replay.js';
const c = (realNumerator: number, imaginaryNumerator = 0, denominator = 1) => ({
  realNumerator,
  imaginaryNumerator,
  denominator,
});
test('independent exact original midpoint error theorem recomputes all norm rows and columns and rejects forged cubic bounds', () => {
  const r = {
    steps: [
      {
        transport: [
          [c(0), c(1, 1)],
          [c(1, -1), c(0)],
        ],
        dissipationFactor: [[c(1), c(0)]],
        stepNumerator: 1,
        stepDenominator: 2,
      },
    ],
    maxRationalBits: 512,
    maxWork: 100000,
  };
  const e = certifyPassiveMidpointPiecewiseError(r);
  assert.equal(
    verifyPassiveMidpointPiecewiseError(r, e).status,
    'verified-passive-midpoint-piecewise-error',
  );
  assert.ok(e.certificate);
  const forged = {
    ...e,
    certificate: {
      ...e.certificate,
      cumulativeOperatorNormErrorUpper: { numerator: '0', denominator: '1' },
    },
  };
  assert.equal(verifyPassiveMidpointPiecewiseError(r, forged).status, 'proof-mismatch');
});
