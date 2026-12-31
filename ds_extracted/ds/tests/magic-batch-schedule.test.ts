import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  scheduleMagicRotationBatches,
  verifyMagicRotationBatches,
  type MagicBatchScheduleRequest,
} from '../src/research/magic-batch-schedule.js';
const request: MagicBatchScheduleRequest = {
  contextId: 'ppm',
  qubits: 2,
  rotations: [
    { id: 'a', pauli: 'XI' },
    { id: 'b', pauli: 'IX' },
    { id: 'c', pauli: 'ZI' },
    { id: 'd', pauli: 'IZ' },
  ],
  factories: 2,
  factoryPeriodCycles: 10,
  measurementCycles: 3,
};
test('parallel commuting rotations obey noncommuting causal order and periodic supply', () => {
  const r = scheduleMagicRotationBatches(request);
  assert.equal(r.batches.length, 2);
  assert.equal(r.longestDependencyChain, 2);
  assert.equal(r.supplyLowerBound, 2);
  assert.equal(r.makespanCycles, 13);
  assert.equal(r.optimalBatchCountProved, true);
  assert.equal(verifyMagicRotationBatches(request, r.batches), true);
  assert.equal(
    verifyMagicRotationBatches(request, [
      { ...r.batches[0]!, rotationIds: ['a', 'c'] },
      { ...r.batches[1]!, rotationIds: ['b', 'd'] },
    ]),
    false,
  );
  const one = scheduleMagicRotationBatches({ ...request, factories: 1 });
  assert.equal(one.batches.length, 4);
  assert.equal(one.makespanCycles, 33);
});
function anti(a: string, b: string) {
  return a.split('').filter((x, i) => x !== 'I' && b[i] !== 'I' && x !== b[i]).length % 2 === 1;
}
function brute(q: MagicBatchScheduleRequest) {
  const n = q.rotations.length,
    states = 1 << n,
    dp = new Array<number>(states).fill(Infinity);
  dp[0] = 0;
  for (let state = 0; state < states; state++)
    if (Number.isFinite(dp[state])) {
      const ready = q.rotations.reduce(
        (mask, r, j) =>
          state & (1 << j) ||
          q.rotations.slice(0, j).some((a, i) => !(state & (1 << i)) && anti(a.pauli, r.pauli))
            ? mask
            : mask | (1 << j),
        0,
      );
      for (let subset = ready; subset > 0; subset = (subset - 1) & ready)
        if (subset.toString(2).replace(/0/g, '').length <= q.factories)
          dp[state | subset] = Math.min(dp[state | subset]!, dp[state]! + 1);
    }
  return dp[states - 1]!;
}
test('80 seeded small instances agree with exhaustive all-subset DP, including exact search', () => {
  let seed = 9123;
  const rng = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 8) % n;
  };
  let exhaustive = 0;
  for (let k = 0; k < 80; k++) {
    const q = {
      ...request,
      rotations: Array.from({ length: 4 + rng(5) }, (_, j) => {
        let word = 'IXYZ'[rng(4)]! + 'IXYZ'[rng(4)]!;
        if (word === 'II') word = 'XI';
        return { id: String(j), pauli: word };
      }),
      factories: 1 + rng(3),
    };
    const r = scheduleMagicRotationBatches(q);
    assert.equal(r.batches.length, brute(q));
    assert.equal(r.optimalBatchCountProved, true);
    assert.ok(verifyMagicRotationBatches(q, r.batches));
    if (r.proof === 'exhaustive') {
      exhaustive++;
      const bounded = scheduleMagicRotationBatches({ ...q, maxExactTransitions: 0 });
      assert.equal(bounded.optimalBatchCountProved, false);
    }
  }
  assert.ok(exhaustive > 0);
});
test('rejects identity-only rotations, overlong measurement, duplicate identity and forged timing', () => {
  assert.throws(
    () => scheduleMagicRotationBatches({ ...request, measurementCycles: 11 }),
    /Invalid/,
  );
  assert.throws(
    () => scheduleMagicRotationBatches({ ...request, rotations: [{ id: 'a', pauli: 'II' }] }),
    /nonidentity/,
  );
  assert.throws(
    () =>
      scheduleMagicRotationBatches({
        ...request,
        rotations: [request.rotations[0]!, request.rotations[0]!],
      }),
    /duplicate/,
  );
  const r = scheduleMagicRotationBatches(request);
  assert.equal(
    verifyMagicRotationBatches(request, [{ ...r.batches[0]!, startCycle: 1 }, r.batches[1]!]),
    false,
  );
});
