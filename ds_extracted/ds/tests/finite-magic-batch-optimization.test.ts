import test from 'node:test';
import assert from 'node:assert/strict';
import { optimizeFiniteMagicBatches as optimize } from '../src/research/finite-magic-batch-optimization.js';
const fixture = {
  qubits: 1,
  rotations: [
    { id: 'a', pauli: 'Z', measurementCycles: 3 },
    { id: 'b', pauli: 'Z', measurementCycles: 3 },
  ],
  supply: [{ tick: 1, states: 1 }],
  initialStored: 1,
  bufferCapacity: 2,
  maxBatchSize: 2,
  horizon: 8,
  maxWork: 10000,
};
test('waiting for a second magic state can reduce completion time by executing a commuting batch', () => {
  const result = optimize(fixture);
  assert.equal(result.status, 'optimal');
  assert.equal(result.completionTick, 4);
  assert.deepEqual(
    result.batches?.map((x) => [x.startTick, x.endTick, x.rotationIds]),
    [[1, 4, ['a', 'b']]],
  );
  assert.equal(
    optimize({
      ...fixture,
      rotations: [fixture.rotations[0]!, { ...fixture.rotations[1]!, pauli: 'X' }],
    }).completionTick,
    6,
  );
  assert.equal(optimize({ ...fixture, maxWork: 1 }).status, 'budget-exhausted');
  assert.equal(optimize({ ...fixture, horizon: 3 }).status, 'horizon-infeasible');
});
test('direct release at a batch start works with zero storage; busy-period arrivals overflow', () => {
  const direct = optimize({
    ...fixture,
    initialStored: 0,
    bufferCapacity: 0,
    supply: [{ tick: 0, states: 2 }],
  });
  assert.equal(direct.completionTick, 3);
  const blocked = optimize({
    ...fixture,
    initialStored: 0,
    bufferCapacity: 0,
    rotations: [fixture.rotations[0]!, { ...fixture.rotations[1]!, pauli: 'X' }],
    supply: [
      { tick: 0, states: 1 },
      { tick: 1, states: 1 },
    ],
  });
  assert.equal(blocked.status, 'horizon-infeasible');
});
test('64 independent cycle-by-cycle schedule censuses match the exact optimum', () => {
  let seed = 90413;
  const random = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  for (let trial = 0; trial < 64; trial++) {
    const horizon = 5,
      bufferCapacity = random(3),
      initialStored = random(bufferCapacity + 1),
      maxBatchSize = 1 + random(3);
    const rotations = Array.from({ length: 3 }, (_, i) => ({
      id: String(i),
      pauli: ['X', 'Y', 'Z'][random(3)]!,
      measurementCycles: 1 + random(2),
    }));
    const releases = Array.from({ length: horizon + 1 }, () => random(3));
    const supply = releases.flatMap((states, tick) => (states ? [{ tick, states }] : []));
    // Enumerate allowed batches from actual pending IDs. Advance busy slots
    // independently and apply storage overflow one tick at a time.
    function brute(t: number, done: readonly number[], store: number): number {
      if (done.length === 3) return t;
      if (t === horizon) return Infinity;
      const available = store + releases[t]!;
      let best = brute(t + 1, done, Math.min(bufferCapacity, available));
      for (let mask = 1; mask < 8; mask++) {
        const chosen = [0, 1, 2].filter((i) => mask & (1 << i));
        if (
          chosen.length > available ||
          chosen.length > maxBatchSize ||
          chosen.some(
            (i) =>
              done.includes(i) ||
              rotations
                .slice(0, i)
                .some((op, j) => op.pauli !== rotations[i]!.pauli && !done.includes(j)),
          )
        )
          continue;
        const end = t + Math.max(...chosen.map((i) => rotations[i]!.measurementCycles));
        if (end > horizon) continue;
        let inventory = Math.min(bufferCapacity, available - chosen.length);
        for (let k = t + 1; k < end; k++)
          inventory = Math.min(bufferCapacity, inventory + releases[k]!);
        best = Math.min(best, brute(end, [...done, ...chosen], inventory));
      }
      return best;
    }
    const expected = brute(0, [], initialStored),
      actual = optimize({
        ...fixture,
        horizon,
        initialStored,
        bufferCapacity,
        maxBatchSize,
        rotations,
        supply,
        maxWork: 100000,
      });
    assert.equal(actual.completionTick, Number.isFinite(expected) ? expected : null);
  }
});
