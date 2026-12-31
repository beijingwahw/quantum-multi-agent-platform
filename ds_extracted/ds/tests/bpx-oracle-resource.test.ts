import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  bpxOracleResourceLedger,
  evaluateBpxExecutionCost,
} from '../src/research/bpx-oracle-resource.js';

test('all six published Table 8 direct and BPX rows reproduced; Table 3 widths and reuse counted', () => {
  const table = [
    [1, 4, 54, 70, 140, 214],
    [1, 8, 114, 142, 396, 560],
    [2, 4, 132, 173, 320, 432],
    [2, 8, 252, 317, 792, 1042],
    [3, 4, 272, 378, 550, 738],
    [3, 8, 452, 594, 1238, 1612],
  ];
  for (const [d, l, dc, ds, gc, gs] of table) {
    const r = bpxOracleResourceLedger(d!, l!);
    assert.equal(r.direct.cnot, String(dc));
    assert.equal(r.direct.oneQubit, String(ds));
    assert.equal(r.gram.cnot, String(gc));
    assert.equal(r.gram.oneQubit, String(gs));
  }
  const r = bpxOracleResourceLedger(2, 8);
  assert.deepEqual(r.gradient, { width: '38', cnot: '460', oneQubit: '593' });
  assert.deepEqual(r.gram, { width: '49', cnot: '792', oneQubit: '1042' });
  assert.deepEqual(r.gramAncillaReuse, { width: '42', cnot: '870', oneQubit: '1186' });
  assert.equal(r.workspaceQubits, '10');
  assert.equal(r.gramNormalization, '64');
  assert.equal(r.gradientNormalizationSquared, '64');
});
test('128 independent explicit bit/primitive component censuses reproduce abstract query costs', () => {
  let seed = 77;
  const draw = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  const pc = (n: number) =>
    n
      .toString(2)
      .split('')
      .filter((x) => x === '1').length;
  const prep = (n: number) => {
    if ((n & (n - 1)) === 0) return [0, Math.log2(n)];
    const w = pc(n),
      b = Math.floor(Math.log2(n));
    let v = 0;
    while (n % 2 ** (v + 1) === 0) v++;
    const c = b - v + 2 * (w - 2);
    const one = w - 1 + v + 1 + 2 * (b - v) + 2 * (w - 2) + 2 * (w - 1) + 2 * (w - 2);
    return [c, one];
  };
  for (let i = 0; i < 128; i++) {
    const d = 1 + draw(64),
      L = 2 + draw(20),
      q = Math.ceil(Math.log2(d)),
      ql = Math.ceil(Math.log2(L));
    const scratch = L - 1 - ql,
      omega = pc(L - 1);
    const dec = [6 * scratch + 2 * scratch + ql - omega, 9 * scratch + omega];
    const difference = [(2 * L - 3) * 6 + L - 1 + 6 * (L - 1), (2 * L - 3) * 9 + 9 * (L - 1) + 5];
    const ip = [2 * (L - 1) * 6 + 4 * L - 3 + 3 * (L - 1), 2 * (L - 1) * 9 + 6 * (L - 1)];
    let rc = 0,
      rs = 0;
    for (let k = 1; k < d; k++) {
      rc += 8 * L;
      rs += 9 * L;
      if (d >= 3) {
        rc += 2 * (2 * q - 3) * 6;
        rs += 2 * ((2 * q - 3) * 9 + 2 * Math.max(0, q - 3)) + 2 * (q - pc(k));
      }
    }
    const level = [
      2 * dec[0]! + difference[0]! + L - 1 + (d - 1) * ip[0]! + prep(L)[0]!,
      2 * dec[1]! + difference[1]! + 2 * (L - 1) + (d - 1) * ip[1]! + prep(L)[1]!,
    ];
    const r = bpxOracleResourceLedger(d, L);
    assert.equal(r.gradient.cnot, String(prep(d)[0]! + level[0]! + 2 * rc));
    assert.equal(r.gradient.oneQubit, String(prep(d)[1]! + level[1]! + 2 * rs));
    assert.equal(r.gram.cnot, String(2 * prep(d)[0]! + 2 * level[0]! + 2 * rc));
    assert.equal(r.gram.oneQubit, String(2 * prep(d)[1]! + 2 * level[1]! + 2 * rs));
  }
});
test('declared attempts charge query, projector, RHS and miscellaneous gates independently', () => {
  const r = evaluateBpxExecutionCost({
    dimension: 2,
    levels: 8,
    oracle: 'gradient',
    queries: 10,
    projectorPhases: 11,
    phaseCost: { cnot: 2, oneQubit: 3 },
    rhsCalls: 2,
    rhsCost: { cnot: 20, oneQubit: 30 },
    overhead: { cnot: 5, oneQubit: 7 },
    successLower: { numerator: 1, denominator: 4 },
  });
  assert.deepEqual(r.perAttempt, { cnot: '4667', oneQubit: '6030' });
  assert.deepEqual(r.attemptsExpectedUpper, { numerator: '4', denominator: '1' });
  assert.deepEqual(r.independentRestartExpectedCostUpper.cnot, {
    numerator: '18668',
    denominator: '1',
  });
});
test('invalid grid/success/zero query contracts do not produce resources', () => {
  assert.throws(() => bpxOracleResourceLedger(0, 4), /Invalid/);
  assert.throws(() => bpxOracleResourceLedger(2, 1), /Invalid/);
  const r = {
    dimension: 2,
    levels: 8,
    oracle: 'gram' as const,
    queries: 0,
    projectorPhases: 1,
    phaseCost: { cnot: 1, oneQubit: 0 },
    rhsCalls: 1,
    rhsCost: { cnot: 0, oneQubit: 0 },
    overhead: { cnot: 0, oneQubit: 0 },
    successLower: { numerator: 1, denominator: 2 },
  };
  assert.throws(() => evaluateBpxExecutionCost(r), /Invalid/);
  assert.throws(
    () =>
      evaluateBpxExecutionCost({
        ...r,
        queries: 1,
        successLower: { numerator: 0, denominator: 1 },
      }),
    /Invalid/,
  );
});
