import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyProjectedLinearNormalizedQueryPlan } from '../src/research/projected-linear-normalized-query-plan.js';
import { verifyProjectedLinearNormalizedQueryPlan } from '../src/research/projected-linear-normalized-query-plan-replay.js';
const z = (n: number) => ({ realNumerator: n, imaginaryNumerator: 0, denominator: 1 });
test('independent normalized query plan replay rejects claimed physical circuit realization', () => {
  const r = {
      system: {
        matrix: [
          [z(2), z(0)],
          [z(0), z(1)],
        ],
        projector: [
          [z(0), z(0)],
          [z(0), z(1)],
        ],
        rhs: [z(1), z(1)],
        coarseVector: [z(1), z(1)],
        amplification: { numerator: '2', denominator: '1' },
        coarseScale: { numerator: '1', denominator: '1' },
        maxIntegerBits: 128,
      },
      epsilon: { numerator: '1', denominator: '10' },
      blockEncodingNormalization: { numerator: '2', denominator: '1' },
      dyadicPrecisionBits: 10,
    },
    p = certifyProjectedLinearNormalizedQueryPlan(r);
  assert.equal(
    verifyProjectedLinearNormalizedQueryPlan(r, p).status,
    'verified-projected-linear-normalized-query-plan',
  );
  const bad = structuredClone(p);
  if (!bad.certificate) throw new Error('missing plan');
  bad.certificate.artifactDigest = 'bad';
  assert.equal(verifyProjectedLinearNormalizedQueryPlan(r, bad).status, 'proof-mismatch');
});
