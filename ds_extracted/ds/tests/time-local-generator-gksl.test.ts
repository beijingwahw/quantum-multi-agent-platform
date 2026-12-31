import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyTimeLocalGeneratorGksl } from '../src/research/time-local-generator-gksl.js';
const c = (r: number, i = 0) => ({ realNumerator: r, imaginaryNumerator: i, denominator: 1 });
const zero = [
  [c(0), c(0)],
  [c(0), c(0)],
];
const identity = [
  [c(1), c(0)],
  [c(0), c(1)],
];
const z = [
  [c(1), c(0)],
  [c(0), c(-1)],
];
const r = {
  dimension: 2,
  generatorImages: [
    zero,
    [
      [c(0), c(-2)],
      [c(0), c(0)],
    ],
    [
      [c(0), c(0)],
      [c(-2), c(0)],
    ],
    zero,
  ],
  unitaryGenerators: [{ id: 'Z', matrix: z }],
  maxRationalBits: 256,
};
test('dephasing and pure Hamiltonian have exact conditional Choi ranks, while negative rate retains symmetry but violates GKSL', () => {
  const good = certifyTimeLocalGeneratorGksl(r);
  assert.equal(good.status, 'gksl-at-declared-time');
  assert.equal(good.rank, 1);
  const negative = certifyTimeLocalGeneratorGksl({
    ...r,
    generatorImages: [
      zero,
      [
        [c(0), c(2)],
        [c(0), c(0)],
      ],
      [
        [c(0), c(0)],
        [c(2), c(0)],
      ],
      zero,
    ],
  });
  assert.equal(negative.canonical.covariantUnderDeclaredGenerators, true);
  assert.equal(negative.status, 'not-gksl-at-declared-time');
  const pure = certifyTimeLocalGeneratorGksl({
    ...r,
    generatorImages: [
      zero,
      [
        [c(0), c(0, -2)],
        [c(0), c(0)],
      ],
      [
        [c(0), c(0)],
        [c(0, 2), c(0)],
      ],
      zero,
    ],
  });
  assert.equal(pure.rank, 0);
  assert.equal(pure.status, 'gksl-at-declared-time');
});
test('amplitude damping is positive with rank one; trace-annihilating nonphysical map with zero pivot nonzero row is rejected', () => {
  const damp = certifyTimeLocalGeneratorGksl({
    ...r,
    unitaryGenerators: [{ id: 'I', matrix: identity }],
    generatorImages: [
      zero,
      [
        [c(0), c(-1)],
        [c(0), c(0)],
      ],
      [
        [c(0), c(0)],
        [c(-1), c(0)],
      ],
      [
        [c(2), c(0)],
        [c(0), c(-2)],
      ],
    ],
  });
  assert.equal(damp.status, 'gksl-at-declared-time');
  assert.equal(damp.rank, 1);
  // L maps diagonal E00 to off-diagonal X and E11 to zero, all trace free.
  const bad = certifyTimeLocalGeneratorGksl({
    ...r,
    unitaryGenerators: [{ id: 'I', matrix: identity }],
    generatorImages: [
      [
        [c(0), c(1)],
        [c(1), c(0)],
      ],
      zero,
      zero,
      zero,
    ],
  });
  assert.equal(bad.witness?.kind, 'zero-pivot-nonzero-row');
});
