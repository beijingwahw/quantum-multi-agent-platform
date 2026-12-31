import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyProjectedLinearNormalizedQueryPlan } from '../src/research/projected-linear-normalized-query-plan.js';
const z = (n: number) => ({ realNumerator: n, imaginaryNumerator: 0, denominator: 1 });
test('spectral normalization gate rejects underestimated block encoding normalization', () => {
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
  };
  const p = certifyProjectedLinearNormalizedQueryPlan(r);
  assert.equal(p.status, 'certified-projected-linear-normalized-query-plan');
  assert.equal(p.certificate?.spectralNormAtMostDeclaredNormalization, true);
  assert.equal(p.certificate?.blockEncodingCircuitConstructed, false);
  assert.equal(
    certifyProjectedLinearNormalizedQueryPlan({
      ...r,
      blockEncodingNormalization: { numerator: '1', denominator: '1' },
    }).status,
    'projected-linear-normalization-proof-withheld',
  );
});
