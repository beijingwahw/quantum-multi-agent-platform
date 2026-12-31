import test from 'node:test';
import assert from 'node:assert/strict';
import { boundGraphStateSourceTopologyRate as bound } from '../src/research/graph-state-source-topology-rate.js';
function graph(n: number, edges: ReadonlyArray<readonly [number, number]>) {
  const m = Array.from({ length: n }, () => Array<string>(n).fill('0'));
  for (const [a, b] of edges) {
    m[a]![b] = '1';
    m[b]![a] = '1';
  }
  return m.map((x) => x.join(''));
}
const star = graph(4, [
  [0, 1],
  [0, 2],
  [0, 3],
]);
const base = {
  adjacency: star,
  charlieVertex: 0,
  sourceReceiverSets: [[1], [2], [3]],
  maxMasksPerPureGroup: 16,
};
test('independent Bell links and connected overlapping GHZ sources change exact graph target broadcast rate', () => {
  const independent = bound(base);
  assert.equal(independent.status, 'exact-rate-certified');
  assert.equal(independent.receiverEntropyBits, 1);
  assert.equal(independent.totalCorrelationBits, 2);
  assert.equal(independent.broadcastRateLowerBitsPerCopy, 2);
  const fused = bound({
    ...base,
    sourceReceiverSets: [
      [1, 2],
      [2, 3],
    ],
  });
  assert.equal(fused.groups.length, 1);
  assert.equal(fused.broadcastRateLowerBitsPerCopy, 0);
  assert.equal(fused.broadcastRateUpperBitsPerCopy, 0);
});
test('pure receiver Bell group has exact internal entanglement; mixed internal graphs retain honest brackets', () => {
  const bell = graph(3, [[1, 2]]);
  const common = bound({
    ...base,
    adjacency: bell,
    sourceReceiverSets: [[1, 2]],
    maxMasksPerPureGroup: 8,
  });
  assert.equal(common.totalCorrelationBits, 0);
  assert.equal(common.broadcastRateLowerBitsPerCopy, 1);
  const split = bound({
    ...base,
    adjacency: bell,
    sourceReceiverSets: [[1], [2]],
    maxMasksPerPureGroup: 8,
  });
  assert.equal(split.broadcastRateLowerBitsPerCopy, 2);
  const path = graph(4, [
    [0, 1],
    [1, 2],
    [2, 3],
  ]);
  const mixed = bound({
    ...base,
    adjacency: path,
    charlieVertex: 1,
    sourceReceiverSets: [[0], [2, 3]],
  });
  assert.equal(mixed.status, 'rate-interval');
  assert.equal(mixed.broadcastRateLowerBitsPerCopy, 1);
  assert.equal(mixed.broadcastRateUpperBitsPerCopy, 2);
  assert.throws(() => bound({ ...base, sourceReceiverSets: [[1], [2]] }), /cover every receiver/);
});
test('32 independent singleton-source graph targets match exact single-receiver entropy sum', () => {
  let seed = 914;
  const random = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  for (let k = 0; k < 32; k++) {
    const n = 2 + random(6),
      edges: Array<[number, number]> = [];
    for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) if (random(2)) edges.push([j, i]);
    const active = (i: number) => edges.some(([a, b]) => a === i || b === i);
    const expected =
      Array.from({ length: n - 1 }, (_, i) => i + 1).filter(active).length - Number(active(0));
    const result = bound({
      adjacency: graph(n, edges),
      charlieVertex: 0,
      sourceReceiverSets: Array.from({ length: n - 1 }, (_, i) => [i + 1]),
      maxMasksPerPureGroup: 32,
    });
    assert.equal(result.broadcastRateLowerBitsPerCopy, expected);
    assert.equal(result.broadcastRateUpperBitsPerCopy, expected);
  }
});
