import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyCanonicalGeneratorCovariance } from '../src/research/canonical-generator-covariance.js';
const c = (r: number, i = 0) => ({ realNumerator: r, imaginaryNumerator: i, denominator: 1 });
const z = c(0),
  one = c(1),
  minus = c(-1);
const x = [
    [z, one],
    [one, z],
  ],
  parity = [
    [one, z],
    [z, minus],
  ];
const zero = [
  [z, z],
  [z, z],
];
test('canonical extraction resolves coherent term hidden in a shifted dissipator with exact parity covariance', () => {
  // L=(I+iZ)ρ(I-iZ)-2ρ = ZρZ-ρ+i[Z,ρ], so K=-Z.
  const result = certifyCanonicalGeneratorCovariance({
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
      { id: 'Z', matrix: parity },
      { id: 'X', matrix: x },
    ],
    maxRationalBits: 256,
  });
  assert.deepEqual(result.canonicalHamiltonian, [
    [
      { realNumerator: '-1', imaginaryNumerator: '0', denominator: '1' },
      { realNumerator: '0', imaginaryNumerator: '0', denominator: '1' },
    ],
    [
      { realNumerator: '0', imaginaryNumerator: '0', denominator: '1' },
      { realNumerator: '1', imaginaryNumerator: '0', denominator: '1' },
    ],
  ]);
  assert.equal(result.checks[0]?.fullCovariant, true);
  assert.equal(result.checks[1]?.fullCovariant, false);
  assert.equal(result.checks[1]?.hamiltonianCovariant, false);
  assert.equal(result.checks[1]?.dissipatorCovariant, true);
  assert.equal(result.checks[1]?.firstFullMismatch, 1);
});
test('negative time-local dephasing rates remain symmetry-testable without claiming CP divisibility; incorrect generator rejected', () => {
  const r = {
    dimension: 2,
    generatorImages: [
      zero,
      [
        [z, c(2)],
        [z, z],
      ],
      [
        [z, z],
        [c(2), z],
      ],
      zero,
    ],
    unitaryGenerators: [
      { id: 'Z', matrix: parity },
      { id: 'X', matrix: x },
    ],
    maxRationalBits: 256,
  };
  const e = certifyCanonicalGeneratorCovariance(r);
  assert.equal(e.covariantUnderDeclaredGenerators, true);
  assert.equal(
    e.checks.every((v) => v.hamiltonianCovariant && v.dissipatorCovariant),
    true,
  );
  assert.throws(
    () =>
      certifyCanonicalGeneratorCovariance({
        ...r,
        generatorImages: [
          [
            [one, z],
            [z, z],
          ],
          ...r.generatorImages.slice(1),
        ],
      }),
    /trace annihilating/,
  );
  assert.throws(
    () =>
      certifyCanonicalGeneratorCovariance({
        ...r,
        unitaryGenerators: [{ id: 'not-unitary', matrix: zero }],
      }),
    /unitary/,
  );
});
