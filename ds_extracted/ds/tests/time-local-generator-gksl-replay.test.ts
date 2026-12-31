import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyTimeLocalGeneratorGksl } from '../src/research/time-local-generator-gksl.js';
import { verifyTimeLocalGeneratorGksl } from '../src/research/time-local-generator-gksl-replay.js';
const c = (r: number, i = 0) => ({ realNumerator: r, imaginaryNumerator: i, denominator: 1 });
const z = c(0),
  one = c(1),
  zero = [
    [z, z],
    [z, z],
  ],
  id = [
    [one, z],
    [z, one],
  ];
test('independent original-block conditional Choi replay verifies signed rate, rank and zero-row obstruction', () => {
  for (const rate of [-2, 0, 2]) {
    const r = {
      dimension: 2,
      generatorImages: [
        zero,
        [
          [z, c(-rate)],
          [z, z],
        ],
        [
          [z, z],
          [c(-rate), z],
        ],
        zero,
      ],
      unitaryGenerators: [{ id: 'I', matrix: id }],
      maxRationalBits: 256,
    };
    const e = certifyTimeLocalGeneratorGksl(r);
    assert.equal(verifyTimeLocalGeneratorGksl(r, e).valid, true);
    const forged = structuredClone(e);
    forged.pivots[0] = { numerator: '42', denominator: '1' };
    assert.equal(verifyTimeLocalGeneratorGksl(r, forged).valid, false);
  }
  const r = {
    dimension: 2,
    generatorImages: [
      [
        [z, one],
        [one, z],
      ],
      zero,
      zero,
      zero,
    ],
    unitaryGenerators: [{ id: 'I', matrix: id }],
    maxRationalBits: 256,
  };
  const e = certifyTimeLocalGeneratorGksl(r);
  assert.equal(e.witness?.kind, 'zero-pivot-nonzero-row');
  assert.equal(verifyTimeLocalGeneratorGksl(r, e).valid, true);
  assert.equal(
    verifyTimeLocalGeneratorGksl(r, Object.assign(structuredClone(e), { witness: null })).valid,
    false,
  );
});
