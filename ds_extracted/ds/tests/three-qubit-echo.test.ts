import assert from 'node:assert/strict';
import { test } from 'node:test';
import { optimizeThreeQubitEcho } from '../src/research/three-qubit-echo.js';
const value = (x: { numerator: string; denominator: string }) =>
  Number(x.numerator) / Number(x.denominator);
test('parallel ZZ echo duration and explicit scalar corrections are separately certified', () => {
  const same = optimizeThreeQubitEcho({
    angleNumerators: [1, 1, 1],
    denominator: 8,
    couplingSign: 1,
    allowLocalCorrections: false,
  });
  assert.equal(value(same.minimumScaledDuration), 1 / 8);
  assert.equal(same.intervals.length, 1);
  const frustrated = optimizeThreeQubitEcho({
    angleNumerators: [1, 1, -1],
    denominator: 8,
    couplingSign: 1,
    allowLocalCorrections: false,
  });
  assert.equal(value(frustrated.minimumScaledDuration), 3 / 8);
  assert.equal(frustrated.intervals.length, 3);
  const corrected = optimizeThreeQubitEcho({
    angleNumerators: [4, 4, -4],
    denominator: 16,
    couplingSign: 1,
    allowLocalCorrections: true,
  });
  assert.equal(value(corrected.minimumScaledDuration), 1 / 4);
  assert.ok(corrected.piOverTwoShifts.some((s) => s !== '0'));
  assert.equal(
    optimizeThreeQubitEcho({
      angleNumerators: [1, 1, 1],
      denominator: 8,
      couplingSign: -1,
      allowLocalCorrections: false,
    }).intervals.length,
    3,
  );
});
test('96 exact shifted cubes independently enumerate broader lifts; echo durations replay all signed angles', () => {
  let rng = 719;
  const draw = (n: number) => {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
    return (rng >>> 16) % n;
  };
  const signs = [
    [1, 1, 1],
    [-1, -1, 1],
    [-1, 1, -1],
    [1, -1, -1],
  ];
  const direct = (x: readonly number[]) =>
    Math.max(...signs.map((v) => -v.reduce((s, a, i) => s + a * x[i]!, 0)));
  for (let trial = 0; trial < 96; trial++) {
    const d = 3 + draw(13),
      s = draw(2) ? 1 : -1;
    const angles = [draw(4 * d) - 2 * d, draw(4 * d) - 2 * d, draw(4 * d) - 2 * d] as const;
    const r = optimizeThreeQubitEcho({
      angleNumerators: angles,
      denominator: d,
      couplingSign: s,
      allowLocalCorrections: true,
    });
    let expected = Infinity;
    for (let i = -5; i <= 5; i++)
      for (let j = -5; j <= 5; j++)
        for (let k = -5; k <= 5; k++)
          expected = Math.min(
            expected,
            direct(angles.map((x, a) => s * (2 * x + [i, j, k][a]! * d))),
          );
    assert.equal(value(r.minimumScaledDuration), 0 + expected / (2 * d));
    assert.ok(r.intervals.length <= 3);
    for (let i = 0; i < 3; i++) {
      const replay = r.intervals.reduce(
        (sum, e) =>
          sum +
          value(e.scaledDuration) *
            signs[e.xConjugationQubit === null ? 0 : e.xConjugationQubit + 1]![i]! *
            s,
        0,
      );
      const target = Number(r.shiftedAngleNumerators[i]!) / Number(r.shiftedAngleDenominator);
      assert.ok(Math.abs(replay - target) < 1e-12);
    }
  }
});
