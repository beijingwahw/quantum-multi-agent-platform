import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  certifyControlFreeCouplerInterval,
  type ControlFreeCouplerIntervalRequest,
} from '../src/research/control-free-coupler-interval.js';
import {
  certifyControlFreeCouplerHarmonic,
  type CouplerRational,
} from '../src/research/control-free-coupler-harmonic.js';
const p = (numerator: number, denominator = 1) => ({ numerator, denominator });
const i = (a: number, b = a) => ({ lower: p(a), upper: p(b) });
const v = (x: { numerator: string; denominator: string }) =>
  Number(x.numerator) / Number(x.denominator);
const normal = {
  branchInductance: [i(4), i(4)] as const,
  branchMutual: [i(1), i(1)] as const,
  capacitance: i(1),
};
const base: ControlFreeCouplerIntervalRequest = {
  contextId: 'robust',
  nodeA: normal,
  nodeB: normal,
  couplerInductance: i(4),
  maxAbsExchange: p(1),
  maxIntegerBits: 256,
};
test('degenerate rational interval reproduces exact harmonic exchange fourth power', () => {
  const r = certifyControlFreeCouplerInterval(base);
  assert.equal(r.positiveDefiniteThroughoutCertified, true);
  assert.deepEqual(r.exchangeMagnitudeFourthPowerUpper, { numerator: '1', denominator: '112896' });
  assert.equal(r.exchangeBudgetCertified, true);
  assert.equal(r.nonlinearZZCertified, false);
});
test('uncertain weighted cancellation must not claim zero even if the central calibration cancels', () => {
  const q = {
    ...base,
    nodeA: {
      branchInductance: [i(4), i(2)] as const,
      branchMutual: [i(1, 3), i(-1)] as const,
      capacitance: i(1),
    },
    maxAbsExchange: p(0),
  };
  const r = certifyControlFreeCouplerInterval(q);
  assert.equal(r.positiveDefiniteThroughoutCertified, true);
  assert.ok(v(r.exchangeMagnitudeFourthPowerUpper!) > 0);
  assert.equal(r.exchangeBudgetCertified, false);
  const bad = certifyControlFreeCouplerInterval({
    ...base,
    nodeA: { ...normal, branchMutual: [i(0, 10), i(0, 10)] },
  });
  assert.equal(bad.positiveDefiniteThroughoutCertified, false);
  assert.equal(bad.exchangeMagnitudeFourthPowerUpper, null);
  assert.match(bad.status, /not-certified/);
  assert.throws(
    () =>
      certifyControlFreeCouplerInterval({
        ...base,
        nodeA: { ...normal, branchInductance: [i(-1, 2), i(4)] },
      }),
    /domain/,
  );
});
test('exact interval upper encloses independently evaluated point settings across 64 finite corners and midpoints', () => {
  const q = {
    ...base,
    nodeA: {
      branchInductance: [i(4, 5), i(3, 4)] as const,
      branchMutual: [i(-1, 1), i(-1, 0)] as const,
      capacitance: i(1, 2),
    },
    nodeB: {
      branchInductance: [i(4, 5), i(4, 6)] as const,
      branchMutual: [i(0, 1), i(-1, 1)] as const,
      capacitance: i(1, 2),
    },
    couplerInductance: i(6, 7),
  };
  const robust = certifyControlFreeCouplerInterval(q);
  assert.equal(robust.positiveDefiniteThroughoutCertified, true);
  let seed = 411;
  const rnd = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed % 3;
  };
  const pick = (x: { lower: CouplerRational; upper: CouplerRational }) => {
    const k = rnd();
    return p((2 - k) * Number(x.lower.numerator) + k * Number(x.upper.numerator), 2);
  };
  const node = (x: typeof q.nodeA) => ({
    branchInductance: [pick(x.branchInductance[0]), pick(x.branchInductance[1])] as const,
    branchMutual: [pick(x.branchMutual[0]), pick(x.branchMutual[1])] as const,
    capacitance: pick(x.capacitance),
  });
  for (let k = 0; k < 64; k++) {
    const r = certifyControlFreeCouplerHarmonic({
      contextId: String(k),
      nodeA: node(q.nodeA),
      nodeB: node(q.nodeB),
      couplerInductance: pick(q.couplerInductance),
      maxIntegerBits: 256,
    });
    const upper = robust.exchangeMagnitudeFourthPowerUpper!;
    assert.ok(
      BigInt(r.exchangeCouplingMagnitudeFourthPower.numerator) * BigInt(upper.denominator) <=
        BigInt(upper.numerator) * BigInt(r.exchangeCouplingMagnitudeFourthPower.denominator),
    );
  }
});
