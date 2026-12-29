import assert from 'node:assert/strict';
import { test } from 'node:test';
import { selectResourceAwareSubspaceRound as select } from '../src/core/subspace-round-admission.js';
import { QuantumScheduler } from '../src/core/quantum-scheduler.js';

test('specialized disjoint agents admit more joint tasks than the unrestricted permutation bound', () => {
  const tasks = [0, 1, 2, 3],
    agents = [0, 1, 2, 3];
  const result = select(tasks, agents, 1, Infinity, (t, a) => t === a);
  assert.deepEqual(result.selected, tasks);
  assert.deepEqual(result.eligibleAgentCounts, [1, 1, 1, 1]);
  assert.equal(result.dimensionUpperBound, 1);
  assert.equal(result.permutationBound, '24');
  assert.equal(result.eligibilityProductBound, '1');
  assert.deepEqual(result.matchingWitness, [0, 1, 2, 3]);
});
test('64 seeded small eligibility graphs independently enumerate feasible basis cardinalities and matching witnesses', () => {
  let seed = 992;
  const rng = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 9) % n;
  };
  for (let c = 0; c < 64; c++) {
    const m = 1 + rng(6),
      n = 1 + rng(6),
      cap = 1 + rng(20),
      slots = 1 + rng(5);
    const tasks = Array.from({ length: m }, (_, i) => i),
      agents = Array.from({ length: n }, (_, i) => i);
    const matrix = tasks.map(() => agents.map(() => rng(3) !== 0));
    const eligible = (t: number, a: number) => matrix[t]![a]!;
    const r = select(tasks, agents, cap, slots, eligible);
    assert.ok(r.selected.length <= slots);
    assert.equal(new Set(r.matchingWitness).size, r.selected.length);
    const visit = (i: number, used: Set<number>): number => {
      if (i === r.selected.length) return 1;
      let count = 0;
      for (const a of agents)
        if (!used.has(a) && eligible(r.selected[i]!, a)) {
          used.add(a);
          count += visit(i + 1, used);
          used.delete(a);
        }
      return count;
    };
    if (r.selected.length) {
      const actual = visit(0, new Set());
      assert.ok(
        actual > 0 && actual <= r.dimensionUpperBound! && r.dimensionUpperBound! <= cap,
        'fixture ' + c,
      );
      assert.equal(
        r.matchingWitness.every((a, i) => eligible(r.selected[i]!, a)),
        true,
      );
    } else assert.equal(r.dimensionUpperBound, null);
  }
});
test('dense tuple-key overflow is admitted only via a bounded sparse eligibility key', () => {
  const n = 100,
    agents = Array.from({ length: n }, (_, i) => i),
    tasks = agents.slice(0, 12);
  const r = select(tasks, agents, 1, Infinity, (t, a) => t === a);
  assert.equal(r.tupleKeyTaskLimit, 7);
  assert.equal(r.selected.length, 12);
  assert.equal(r.usesSparseEligibleKeys, true);
  assert.ok(BigInt(n) ** BigInt(r.selected.length) > BigInt(Number.MAX_SAFE_INTEGER));
  const wide = select(tasks, agents, 65536, Infinity, (t, a) => a >= t * 4 && a < t * 4 + 4);
  assert.equal(wide.selected.length, 8);
  assert.equal(wide.usesSparseEligibleKeys, true);
});
for (const asyncMode of [false, true])
  test(`production ${asyncMode ? 'async' : 'sync'} scheduler jointly solves a sparse four-task dimension-one model`, async () => {
    const s = new QuantumScheduler({
      scheduling: {
        quantumAlgorithm: 'quantum-qaoa',
        autoSchedule: false,
        quantum: { subspaceCap: 1, qubitCap: 2, layers: 1, shots: 16, seed: 9 },
      },
    });
    try {
      for (let i = 0; i < 4; i++) {
        s.registerAgent({
          id: 'a' + i,
          name: 'a' + i,
          type: 'developer',
          capabilities: ['cap' + i],
          state: 'idle',
          load: 0,
          position: { x: 0, y: 0, z: 0 },
          quantumEntanglement: [],
          lastHeartbeat: new Date(),
        });
        s.submitTask({
          name: 't' + i,
          type: 'batch',
          priority: 'high',
          requirements: [{ type: 'capability', name: 'cap' + i, value: null, weight: 1 }],
          dependencies: [],
          estimatedDuration: 100,
          actualDuration: 0,
          status: 'pending',
        });
      }
      const r = asyncMode ? await s.scheduleBatchQuantumAsync() : s.scheduleBatchQuantum();
      assert.equal(r.representation, 'subspace');
      assert.equal(r.chunks, 1);
      assert.equal(r.subspace?.dimension, 1);
      assert.equal(r.assigned, 4);
      assert.deepEqual(
        r.assignments.map((x) => x.agentId),
        ['a0', 'a1', 'a2', 'a3'],
      );
      assert.equal(r.optimalityEvidence?.batchGlobalOptimalityProven, false);
    } finally {
      s.shutdown();
    }
  });
