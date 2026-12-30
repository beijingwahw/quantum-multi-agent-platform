import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyProjectedLinearResidualCorrection } from '../src/research/projected-linear-residual-correction.js';
import { verifyProjectedLinearResidualCorrection } from '../src/research/projected-linear-residual-correction-replay.js';
const z = (n: number, d = 1, im = 0) => ({
  realNumerator: n,
  imaginaryNumerator: im,
  denominator: d,
});
test('independent two-sided inverse and residual replay checks complex projector and rejects forged vector', () => {
  const r = {
      matrix: [
        [z(2), z(1, 1, 1)],
        [z(0), z(1)],
      ],
      projector: [
        [z(1, 2), z(0, 2, -1)],
        [z(0, 2, 1), z(1, 2)],
      ],
      rhs: [z(1), z(0)],
      coarseVector: [z(2), z(0)],
      amplification: { numerator: '3', denominator: '1' },
      coarseScale: { numerator: '1', denominator: '2' },
      maxIntegerBits: 128,
    },
    p = certifyProjectedLinearResidualCorrection(r),
    a = verifyProjectedLinearResidualCorrection(r, p);
  assert.equal(a.status, 'verified-exact-projected-linear-residual-correction');
  const bad = structuredClone(p);
  if (!bad.certificate) throw new Error('missing proof');
  bad.certificate.correctedProjectedSolution[0] = {
    realNumerator: '0',
    imaginaryNumerator: '0',
    denominator: '1',
  };
  assert.equal(verifyProjectedLinearResidualCorrection(r, bad).status, 'proof-mismatch');
});
