import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyProjectedLinearResidualCorrection } from '../src/research/projected-linear-residual-correction.js';
const z = (n: number, d = 1, im = 0) => ({
  realNumerator: n,
  imaginaryNumerator: im,
  denominator: d,
});
test('exact projection amplification and coarse residual correction recover target without refining amplified inverse', () => {
  const r = {
      matrix: [
        [z(1), z(0)],
        [z(0), z(1)],
      ],
      projector: [
        [z(0), z(0)],
        [z(0), z(1)],
      ],
      rhs: [z(1), z(1, 10)],
      coarseVector: [z(9, 10), z(9, 10)],
      amplification: { numerator: '10', denominator: '1' },
      coarseScale: { numerator: '1', denominator: '1' },
      maxIntegerBits: 128,
    },
    p = certifyProjectedLinearResidualCorrection(r);
  assert.equal(p.status, 'certified-exact-projected-linear-residual-correction');
  assert.deepEqual(p.certificate?.originalProjectionProbability, {
    numerator: '1',
    denominator: '101',
  });
  assert.deepEqual(p.certificate?.amplifiedProjectionProbability, {
    numerator: '1',
    denominator: '2',
  });
  assert.deepEqual(p.certificate?.correctedProjectedSolution, [
    { realNumerator: '0', imaginaryNumerator: '0', denominator: '1' },
    { realNumerator: '1', imaginaryNumerator: '0', denominator: '1' },
  ]);
  assert.equal(p.certificate?.quantumOracleComplexityMeasured, false);
});
test('non-coordinate complex Hermitian projector is supported and non-projectors rejected', () => {
  const r = {
    matrix: [
      [z(1), z(0)],
      [z(0), z(1)],
    ],
    projector: [
      [z(1, 2), z(0, 2, -1)],
      [z(0, 2, 1), z(1, 2)],
    ],
    rhs: [z(1), z(0)],
    coarseVector: [z(2), z(0)],
    amplification: { numerator: '2', denominator: '1' },
    coarseScale: { numerator: '1', denominator: '1' },
    maxIntegerBits: 128,
  };
  assert.equal(
    certifyProjectedLinearResidualCorrection(r).status,
    'certified-exact-projected-linear-residual-correction',
  );
  assert.throws(
    () =>
      certifyProjectedLinearResidualCorrection({
        ...r,
        projector: [
          [z(1), z(1)],
          [z(0), z(1)],
        ],
      }),
    /not orthogonal/,
  );
});
