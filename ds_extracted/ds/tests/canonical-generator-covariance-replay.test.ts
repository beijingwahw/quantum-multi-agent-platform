import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyCanonicalGeneratorCovariance } from '../src/research/canonical-generator-covariance.js';
import { verifyCanonicalGeneratorCovariance } from '../src/research/canonical-generator-covariance-replay.js';
const c = (r: number, i = 0) => ({ realNumerator: r, imaginaryNumerator: i, denominator: 1 });
const z = c(0),
  one = c(1),
  minus = c(-1),
  zero = [
    [z, z],
    [z, z],
  ];
test('independent canonical gauge and superoperator covariance check rejects changed split and forged flags', () => {
  const r = {
    dimension: 2,
    generatorImages: [
      zero,
      [
        [z, c(-2, 2)],
        [z, z],
      ],
      [
        [z, z],
        [c(-2, -2), z],
      ],
      zero,
    ],
    unitaryGenerators: [
      {
        id: 'Z',
        matrix: [
          [one, z],
          [z, minus],
        ],
      },
      {
        id: 'X',
        matrix: [
          [z, one],
          [one, z],
        ],
      },
    ],
    maxRationalBits: 256,
  };
  const e = certifyCanonicalGeneratorCovariance(r);
  assert.equal(verifyCanonicalGeneratorCovariance(r, e).valid, true);
  const forged = structuredClone(e);
  forged.canonicalHamiltonian = [
    [z, z],
    [z, z],
  ];
  assert.equal(verifyCanonicalGeneratorCovariance(r, forged).valid, false);
  forged.canonicalDissipatorImages = r.generatorImages;
  assert.match(verifyCanonicalGeneratorCovariance(r, forged).error ?? '', /canonical gauge/);
  assert.equal(
    verifyCanonicalGeneratorCovariance(r, { ...e, covariantUnderDeclaredGenerators: true }).valid,
    false,
  );
  const wrong = structuredClone(e);
  wrong.checks[1]!.firstDissipatorMismatch = 0;
  assert.equal(verifyCanonicalGeneratorCovariance(r, wrong).valid, false);
});
