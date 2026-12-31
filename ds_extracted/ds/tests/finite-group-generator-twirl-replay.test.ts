import assert from 'node:assert/strict';
import { test } from 'node:test';
import { twirlFiniteGroupGenerator } from '../src/research/finite-group-generator-twirl.js';
import { verifyFiniteGroupGeneratorTwirl } from '../src/research/finite-group-generator-twirl-replay.js';
const c = (r: number, i = 0) => ({ realNumerator: r, imaginaryNumerator: i, denominator: 1 });
const z = c(0),
  one = c(1),
  zero = [
    [z, z],
    [z, z],
  ];
test('complete finite group projection independently replays original, average and rank and rejects a false projection', () => {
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
        id: 'I',
        matrix: [
          [one, z],
          [z, one],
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
  const e = twirlFiniteGroupGenerator(r);
  assert.equal(verifyFiniteGroupGeneratorTwirl(r, e).valid, true);
  assert.deepEqual(e.squaredHilbertSchmidtChange, { numerator: '8', denominator: '1' });
  assert.equal(
    verifyFiniteGroupGeneratorTwirl(r, {
      ...e,
      squaredHilbertSchmidtChange: { numerator: '0', denominator: '1' },
    }).valid,
    false,
  );
  assert.equal(
    verifyFiniteGroupGeneratorTwirl(r, { ...e, twirledImages: r.generatorImages }).valid,
    false,
  );
  const second = { ...r, generatorImages: e.twirledImages };
  assert.equal(
    verifyFiniteGroupGeneratorTwirl(second, twirlFiniteGroupGenerator(second)).valid,
    true,
  );
});
