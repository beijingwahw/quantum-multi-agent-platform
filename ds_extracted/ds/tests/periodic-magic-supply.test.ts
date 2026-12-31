import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluatePeriodicMagicSupply as evaluate,
  selectMinimumPeriodicMagicFactories as choose,
  type PeriodicMagicSupplyRequest,
} from '../src/research/periodic-magic-supply.js';
const base: PeriodicMagicSupplyRequest = {
  contextId: 'supply',
  factories: 2,
  firstReleaseTick: 5,
  periodTicks: 5,
  bufferCapacity: 1,
  initialStored: 0,
  physicalQubitsPerFactory: 100,
  demands: [
    { id: 'a', releaseTick: 0, deadlineTick: 3, states: 2 },
    { id: 'b', releaseTick: 9, deadlineTick: 10, states: 2 },
  ],
};
test('average rate cannot verify startup deadline or buffered burst', () => {
  const r = evaluate(base);
  assert.equal(r.eligible, false);
  assert.equal(r.demands[0]!.completionTick, '5');
  assert.equal(r.demands[1]!.completionTick, '10');
  assert.equal(r.peakStored, '0');
  const x = evaluate({
    ...base,
    firstReleaseTick: 0,
    demands: [
      { id: 'a', releaseTick: 0, deadlineTick: 0, states: 1 },
      { id: 'b', releaseTick: 0, deadlineTick: 0, states: 1 },
    ],
  });
  assert.equal(x.eligible, true);
  assert.equal(x.discardedStates, '0');
});
test('a long idle gap is advanced exactly and excess is discarded by bounded storage', () => {
  const t = Number.MAX_SAFE_INTEGER;
  const r = evaluate({
    ...base,
    firstReleaseTick: 0,
    periodTicks: 1,
    demands: [{ id: 'a', releaseTick: t, deadlineTick: t, states: 3 }],
  });
  assert.equal(r.eligible, true);
  assert.equal(r.lastCompletionTick, String(t));
  assert.equal(r.discardedStates, (2n * BigInt(t) - 1n).toString());
  assert.equal(r.factoryQubitTicks, (200n * BigInt(t)).toString());
});
test('80 small traces match a separate per-tick FIFO simulator and exhaustive cohort minimum', () => {
  for (let k = 0; k < 80; k++) {
    const r = {
      ...base,
      firstReleaseTick: k % 3,
      periodTicks: 1 + (k % 4),
      bufferCapacity: k % 7,
      initialStored: 0,
      demands: Array.from({ length: 4 }, (_, i) => ({
        id: String(i),
        releaseTick: i * (k % 4),
        deadlineTick: i * (k % 4) + (k % 6),
        states: 1 + ((k + i * 3) % 5),
      })),
    };
    const oracle = (f: number) => {
      let stock = 0,
        index = 0,
        remaining = r.demands[0]!.states;
      const done: number[] = [];
      for (let t = 0; t < 200; t++) {
        if (t >= r.firstReleaseTick && (t - r.firstReleaseTick) % r.periodTicks === 0) stock += f;
        while (index < r.demands.length && r.demands[index]!.releaseTick <= t && stock > 0) {
          const take = Math.min(stock, remaining);
          stock -= take;
          remaining -= take;
          if (remaining === 0) {
            done.push(t);
            index++;
            remaining = r.demands[index]?.states ?? 0;
          }
        }
        stock = Math.min(stock, r.bufferCapacity);
        if (index === r.demands.length) return done;
      }
      throw Error('oracle horizon');
    };
    for (let f = 1; f <= 6; f++) {
      const a = evaluate({ ...r, factories: f }),
        b = oracle(f);
      assert.deepEqual(
        a.demands.map((d) => Number(d.completionTick)),
        b,
      );
    }
    const selected = choose(r, 6).selected;
    const expected =
      Array.from({ length: 6 }, (_, i) => i + 1).find((f) =>
        oracle(f).every((t, i) => t <= r.demands[i]!.deadlineTick),
      ) ?? null;
    assert.equal(selected?.factories ?? null, expected);
  }
});
