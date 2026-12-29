import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateBathDephasingVisibility as evaluate,
  type BathDephasingRequest,
} from '../src/research/bath-dephasing-visibility.js';
const fixture: BathDephasingRequest = {
  contextId: 'two-link-vacuum',
  frequencyDenominator: 1,
  massDenominator: 2500,
  holdPiNumerator: 1,
  holdPiDenominator: 1,
  lines: [
    { frequencyNumerator: 1, upperMass: 256, lowerMass: 256, crossMass: 256 },
    { frequencyNumerator: 2, upperMass: 512, lowerMass: 512, crossMass: -512 },
    { frequencyNumerator: 3, upperMass: 256, lowerMass: 256, crossMass: 256 },
  ],
};
const interval = (r: ReturnType<typeof evaluate>) => [
  Number(r.chiInterval.lowerNumerator) / Number(r.chiInterval.denominator),
  Number(r.chiInterval.upperNumerator) / Number(r.chiInterval.denominator),
];
test('matched local and equal-time force moments can have distinct derivative correlations and revivals', () => {
  const a = evaluate(fixture),
    b = evaluate({
      ...fixture,
      lines: fixture.lines.map((l) => ({ ...l, crossMass: -l.crossMass })),
    });
  assert.deepEqual(a.equalTimeCrossMoment, b.equalTimeCrossMoment);
  assert.notDeepEqual(a.derivativeCrossMoment, b.derivativeCrossMoment);
  assert.equal(a.exactUnitVisibility, true);
  assert.deepEqual(interval(a), [0, 0]);
  assert.equal(b.exactUnitVisibility, false);
  const [lo, hi] = interval(b);
  assert.ok(
    Math.abs(lo! - (20 * (16 / 25) ** 2) / 9) < 1e-14 &&
      Math.abs(hi! - (20 * (16 / 25) ** 2) / 9) < 1e-14,
  );
  assert.ok(Math.abs(Math.exp(-lo!) - 0.402435) < 1e-6);
  const second = evaluate({
    ...fixture,
    holdPiNumerator: 2,
    lines: fixture.lines.map((l) => ({ ...l, crossMass: -l.crossMass })),
  });
  assert.equal(second.positiveHoldPerfectRevival, true);
});
test('static differential spectral mass contributes t squared over two and never exactly revives', () => {
  const r = evaluate({
    ...fixture,
    massDenominator: 1,
    lines: [{ frequencyNumerator: 0, upperMass: 1, lowerMass: 1, crossMass: 0 }],
  });
  assert.equal(r.exactUnitVisibility, false);
  const [lo, hi] = interval(r);
  assert.ok(Math.abs(lo! - Math.PI ** 2) < 1e-13 && Math.abs(hi! - Math.PI ** 2) < 1e-13);
  assert.equal(evaluate({ ...fixture, holdPiNumerator: 0 }).positiveHoldPerfectRevival, false);
});
test('PSD admission, distinct frequencies, and exact rational cardinal revival', () => {
  assert.throws(
    () =>
      evaluate({
        ...fixture,
        lines: [{ frequencyNumerator: 1, upperMass: 1, lowerMass: 3, crossMass: 2 }],
      }),
    /positive semidefinite/,
  );
  assert.throws(
    () => evaluate({ ...fixture, lines: [fixture.lines[0]!, fixture.lines[0]!] }),
    /Duplicate/,
  );
  const r = evaluate({
    ...fixture,
    frequencyDenominator: 3,
    holdPiNumerator: 6,
    lines: [{ frequencyNumerator: 1, upperMass: 1, lowerMass: 0, crossMass: 0 }],
  });
  assert.equal(r.exactUnitVisibility, true);
  const s = evaluate({
    ...fixture,
    frequencyDenominator: Number.MAX_SAFE_INTEGER,
    holdPiDenominator: Number.MAX_SAFE_INTEGER,
    lines: [{ frequencyNumerator: 1, upperMass: 1, lowerMass: 0, crossMass: 0 }],
  });
  assert.equal(s.exactUnitVisibility, false);
  assert.ok(BigInt(s.chiInterval.upperNumerator) > 0n);
});
