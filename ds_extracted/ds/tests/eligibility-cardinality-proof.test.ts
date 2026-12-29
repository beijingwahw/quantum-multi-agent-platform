import { test } from 'node:test';
import assert from 'node:assert/strict';
import { certifyEligibilityCardinality as certify } from '../src/core/eligibility-cardinality-proof.js';
import { selectResourceAwareSubspaceRound as select } from '../src/core/subspace-round-admission.js';
import { QuantumScheduler } from '../src/core/quantum-scheduler.js';

test('component factorization certifies exact rectangular permanent despite pessimistic degree product', () => {
  const n = 24,
    m = 24,
    matrix = Array.from({ length: m }, (_, t) =>
      Array.from({ length: n }, (_, a) => Math.floor(t / 2) === Math.floor(a / 2)),
    );
  const r = certify(matrix, n, 4096);
  assert.equal(r.status, 'exact');
  assert.equal(r.dimension, 4096);
  assert.equal(r.components, 12);
  const above = certify(matrix, n, 1000);
  assert.equal(above.status, 'above-cap');
  assert.equal(above.dimension, 1001);
});
test('128 independent exhaustive small injection censuses check saturated counts, not partial-prefix path counts', () => {
  let seed = 751;
  const rng = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 9) % n;
  };
  for (let c = 0; c < 128; c++) {
    const n = 1 + rng(7),
      m = 1 + rng(7),
      cap = 1 + rng(25),
      matrix = Array.from({ length: m }, () => Array.from({ length: n }, () => rng(3) !== 0));
    const visit = (t: number, used: Set<number>): number => {
      if (t === m) return 1;
      let count = 0;
      for (let a = 0; a < n; a++)
        if (matrix[t]![a] && !used.has(a)) {
          used.add(a);
          count += visit(t + 1, used);
          used.delete(a);
        }
      return count;
    };
    const exact = visit(0, new Set()),
      r = certify(matrix, n, cap);
    if (exact === 0) {
      assert.equal(r.status, 'infeasible');
      assert.equal(r.dimension, null);
    } else if (exact > cap) {
      assert.equal(r.status, 'above-cap');
      assert.equal(r.dimension, cap + 1);
    } else {
      assert.equal(r.status, 'exact');
      assert.equal(r.dimension, exact);
    }
  }
});
test('no exact cardinality is emitted on state/work exhaustion and incomplete matching is rejected', () => {
  const broad = Array.from({ length: 4 }, () => new Array<boolean>(5).fill(true));
  assert.equal(certify(broad, 5, 10, 1).status, 'budget-exceeded');
  assert.equal(certify(broad, 5, 10, 10000, 1).status, 'budget-exceeded');
  assert.equal(
    certify(
      [
        [true, false],
        [true, false],
      ],
      2,
      10,
    ).status,
    'infeasible',
  );
  assert.throws(() => certify([[true]], 2, 10), /Malformed/);
});
test('exact count may admit a larger priority prefix without weakening cap or losing matching witness', () => {
  const tasks = [0, 1, 2, 3],
    agents = tasks,
    eligible = (t: number, a: number) => Math.floor(t / 2) === Math.floor(a / 2);
  const r = select(tasks, agents, 4, Infinity, eligible);
  assert.deepEqual(r.selected, tasks);
  assert.equal(r.dimensionUpperBound, 4);
  assert.equal(r.eligibilityProductBound, '16');
  assert.equal(r.exactCardinalityCertified, true);
  assert.ok(r.cardinalityProofWork > 0);
});
test('production scheduler uses certified overlapping-eligibility dimension four rather than conservative two-task rounds', () => {
  const s = new QuantumScheduler({
    scheduling: {
      quantumAlgorithm: 'quantum-qaoa',
      autoSchedule: false,
      quantum: { subspaceCap: 4, layers: 1, shots: 16, seed: 2 },
    },
  });
  try {
    for (let a = 0; a < 4; a++) {
      s.registerAgent({
        id: 'a' + a,
        name: 'a' + a,
        type: 'developer',
        capabilities: ['group' + Math.floor(a / 2)],
        state: 'idle',
        load: 0,
        position: { x: 0, y: 0, z: 0 },
        quantumEntanglement: [],
        lastHeartbeat: new Date(),
      });
      s.submitTask({
        name: 't' + a,
        type: 'batch',
        priority: 'high',
        requirements: [
          { type: 'capability', name: 'group' + Math.floor(a / 2), value: null, weight: 1 },
        ],
        dependencies: [],
        estimatedDuration: 100,
        actualDuration: 0,
        status: 'pending',
      });
    }
    const r = s.scheduleBatchQuantum();
    assert.equal(r.assigned, 4);
    assert.equal(r.chunks, 1);
    assert.equal(r.subspace?.dimension, 4);
    const admission = r.solutions[0]?.subspaceAdmissionEvidence;
    assert.equal(admission?.basisCapacityUpperBound, 4);
    assert.equal(admission?.actualDimension, 4);
    assert.equal(admission?.exactCardinalityCertifiedBeforeBuild, true);
    assert.equal(admission?.eligibilityProductUpperBound, '16');
    assert.equal(r.optimalityEvidence?.batchGlobalOptimalityProven, false);
  } finally {
    s.shutdown();
  }
});
