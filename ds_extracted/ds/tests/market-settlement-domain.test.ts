import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  recordSettlement,
  SettlementHistory,
  effectiveQuality,
  type MarketAgentRecord,
} from '../src/core/market-estimation.js';
const record = (attempts: number, successes: number, capital: number): MarketAgentRecord => ({
  spec: { trueCost: 1 },
  attempts: new Map([['x', attempts]]),
  successes: new Map([['x', successes]]),
  capital: new Map([['x', capital]]),
});
test('settlement refuses unsafe or inconsistent count changes before any mutation', () => {
  for (const r of [
    record(Number.MAX_SAFE_INTEGER, 0, 5),
    record(3, 4, 5),
    record(2, 1, Number.MAX_SAFE_INTEGER),
    record(2, 1, NaN),
  ]) {
    const before = structuredClone(r);
    assert.throws(() => recordSettlement(r, 'x', true), /settlement/i);
    assert.deepEqual(r, before);
  }
  const r = record(2, 1, 3);
  assert.throws(() => recordSettlement(r, 'x', 1 as never), /settlement/i);
  assert.deepEqual(r, record(2, 1, 3));
});
test('history requires integer buffer and range, with exact valid circular replay', () => {
  for (const cap of [0, 1.5, NaN, Infinity])
    assert.throws(() => new SettlementHistory(cap), /history/i);
  const history = new SettlementHistory(17),
    expected: boolean[] = [];
  for (let k = 0; k < 100; k++) {
    const b = k % 3 === 0;
    history.push(b);
    expected.push(b);
    if (expected.length > 17) expected.shift();
    for (let lo = -1; lo < expected.length + 1; lo++)
      for (let hi = lo; hi <= expected.length + 1; hi++) {
        const sub = expected.slice(Math.max(lo, 0), Math.max(0, Math.min(expected.length, hi)));
        assert.equal(
          history.successRate(lo, hi),
          sub.length ? sub.filter(Boolean).length / sub.length : 0,
        );
      }
  }
  assert.throws(() => history.successRate(0.5, 3), /history/i);
  assert.throws(() => history.push(1 as never), /history/i);
});
test('small positive learning exposure cannot disappear through exp cancellation', () => {
  assert.ok(effectiveQuality(0, 1, 1, 1e-20) > 0);
  assert.equal(effectiveQuality(0, 1, 1, 1e-20), -Math.expm1(-1e-20));
  assert.throws(() => effectiveQuality(0, 1, 1, -1), /learning/i);
});
