import test from 'node:test';
import assert from 'node:assert/strict';
import { certifyFermionicCorrelationEntanglement as certify } from '../src/research/fermionic-correlation-entanglement.js';
const base = {
  denominator: 4,
  real: [
    [2, 1],
    [1, 2],
  ],
  imaginary: [
    [0, 0],
    [0, 0],
  ],
  subsystemA: [0],
  maxIntegerBits: 1024,
  assumption: 'number-conserving-local-parity-superselection' as const,
};
test('exact R2 and D2 exponent ratios of two modes certify a nonzero cross-correlation', () => {
  const result = certify(base);
  assert.equal(result.entanglementCertified, true);
  assert.deepEqual(result.crossBlockFrobeniusSquared, { numerator: '1', denominator: '16' });
  assert.deepEqual(result.expOneBodyRenyi2Difference, { numerator: '5', denominator: '4' });
  assert.deepEqual(result.expOneBodyPetzDivergence2, { numerator: '5', denominator: '4' });
  const complex = certify({
    ...base,
    real: [
      [2, 0],
      [0, 2],
    ],
    imaginary: [
      [0, 1],
      [-1, 0],
    ],
  });
  assert.deepEqual(complex.expOneBodyPetzDivergence2, result.expOneBodyPetzDivergence2);
  const zero = certify({
    ...base,
    real: [
      [2, 0],
      [0, 2],
    ],
  });
  assert.equal(zero.entanglementCertified, false);
  assert.equal(zero.zeroCrossBlockDoesNotProveSeparability, true);
  assert.throws(
    () =>
      certify({
        ...base,
        real: [
          [1, 3],
          [3, 1],
        ],
      }),
    /0 <= C/,
  );
  assert.throws(
    () =>
      certify({
        ...base,
        imaginary: [
          [0, 1],
          [1, 0],
        ],
      }),
    /Non-Hermitian/,
  );
});
test('support-aware exact Petz D2 handles a fully occupied spectator and obeys spectator dilution', () => {
  const result = certify({
    ...base,
    real: [
      [2, 1, 0],
      [1, 2, 0],
      [0, 0, 4],
    ],
    imaginary: [
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
    ],
    subsystemA: [0, 2],
  });
  assert.equal(result.occupationInertia.fullyOccupied, 1);
  assert.deepEqual(result.expOneBodyPetzDivergence2, { numerator: '7', denominator: '6' });
  const pinched = certify({
    ...base,
    real: [
      [2, 0, 0],
      [0, 2, 0],
      [0, 0, 4],
    ],
    imaginary: [
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
    ],
    subsystemA: [0, 2],
  });
  assert.deepEqual(pinched.expOneBodyPetzDivergence2, { numerator: '1', denominator: '1' });
});
test('64 two-mode physical rational cases agree with a closed scalar Petz formula', () => {
  let seed = 8312;
  const random = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  for (let i = 0; i < 64; i++) {
    const d = 16,
      a = 4 + random(9),
      b = 4 + random(9),
      x = random(3),
      y = random(3);
    const result = certify({
      ...base,
      denominator: d,
      real: [
        [a, x],
        [x, b],
      ],
      imaginary: [
        [0, y],
        [-y, 0],
      ],
    });
    const expected = 1 + ((x * x + y * y) / (2 * d)) * (1 / a + 1 / b + 1 / (d - a) + 1 / (d - b));
    const got =
      Number(result.expOneBodyPetzDivergence2.numerator) /
      Number(result.expOneBodyPetzDivergence2.denominator);
    assert.ok(Math.abs(got - expected) < 1e-13);
  }
});

test('complex four-mode noncommuting blocks match independent symbolic matrix inverse and local orbital dephasing', () => {
  const real = [
      [8, 1, 2, 0],
      [1, 7, 1, 1],
      [2, 1, 9, 1],
      [0, 1, 1, 8],
    ],
    imaginary = [
      [0, 1, -1, 1],
      [-1, 0, 1, 0],
      [1, -1, 0, -1],
      [-1, 0, 1, 0],
    ],
    config = { ...base, denominator: 16, subsystemA: [0, 1] };
  const result = certify({ ...config, real, imaginary });
  // Exact independent SymPy evaluation of Tr[C^2 Cd^-1 + (I-C)^2 (I-Cd)^-1]/4.
  assert.deepEqual(result.expOneBodyRenyi2Difference, { numerator: '142', denominator: '133' });
  assert.deepEqual(result.expOneBodyPetzDivergence2, { numerator: '4057', denominator: '3780' });
  const dephase = (m: ReadonlyArray<readonly number[]>) =>
    m.map((row, i) => row.map((v, j) => (i !== j && (i === 1 || j === 1) ? 0 : v)));
  const after = certify({ ...config, real: dephase(real), imaginary: dephase(imaginary) });
  assert.deepEqual(after.expOneBodyPetzDivergence2, { numerator: '25343', denominator: '24192' });
  assert.ok(25343n * 3780n < 4057n * 24192n);
});
