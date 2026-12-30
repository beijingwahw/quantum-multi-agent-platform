import assert from 'node:assert/strict';
import { test } from 'node:test';
import { twirlFiniteGroupGenerator } from '../src/research/finite-group-generator-twirl.js';
const c = (r: number, i = 0) => ({ realNumerator: r, imaginaryNumerator: i, denominator: 1 });
const z = c(0),
  one = c(1),
  zero = [
    [z, z],
    [z, z],
  ],
  I = [
    [one, z],
    [z, one],
  ],
  X = [
    [z, one],
    [one, z],
  ];
const base = {
  dimension: 2,
  unitaryGenerators: [
    { id: 'I', matrix: I },
    { id: 'X', matrix: X },
  ],
  maxRationalBits: 256,
};
test('finite group average removes antisymmetric coherent term but preserves exact GKSL dephasing', () => {
  const r = twirlFiniteGroupGenerator({
    ...base,
    generatorImages: [
      zero,
      [
        [z, c(-2, -2)],
        [z, z],
      ],
      [
        [z, z],
        [c(-2, 2), z],
      ],
      zero,
    ],
  });
  assert.equal(r.original.canonical.covariantUnderDeclaredGenerators, false);
  assert.equal(r.projected.canonical.covariantUnderDeclaredGenerators, true);
  assert.equal(r.projected.status, 'gksl-at-declared-time');
  assert.deepEqual(r.squaredHilbertSchmidtChange, { numerator: '8', denominator: '1' });
  const idempotent = twirlFiniteGroupGenerator({ ...base, generatorImages: r.twirledImages });
  assert.deepEqual(idempotent.squaredHilbertSchmidtChange, { numerator: '0', denominator: '1' });
});
test('twirling does not repair non-GKSL rates; an incomplete purported group is rejected', () => {
  const images = [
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
  ];
  assert.equal(
    twirlFiniteGroupGenerator({ ...base, generatorImages: images }).projected.status,
    'not-gksl-at-declared-time',
  );
  assert.throws(
    () =>
      twirlFiniteGroupGenerator({
        ...base,
        generatorImages: images,
        unitaryGenerators: [
          { id: 'I', matrix: I },
          {
            id: 'iZ',
            matrix: [
              [c(0, 1), z],
              [z, c(0, -1)],
            ],
          },
        ],
      }),
    /closed/,
  );
});
