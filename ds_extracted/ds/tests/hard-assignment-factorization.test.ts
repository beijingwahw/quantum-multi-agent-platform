import { solveAssignmentOnBackend } from '../src/core/qpu/solve.js';
import { QuantumScheduler } from '../src/core/quantum-scheduler.js';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { solveFactorizedHardAssignment as solve } from '../src/research/hard-assignment-factorization.js';
import {
  couplingKey,
  type AssignmentProblem,
  isValidAssignment,
} from '../src/core/quantum-optimizer.js';
import { exactPartialAssignmentWelfare } from '../src/core/qpu/exact-assignment-welfare.js';
const limits = { maxNodes: 250000, maxWork: 2_000_000 };
function paired(pairs: number): AssignmentProblem {
  const n = pairs * 2,
    weights = Array.from({ length: n }, (_, t) =>
      Array.from({ length: n }, (_, a) => ((t * 7 + a * 11) % 29) - 14),
    );
  return {
    taskIds: Array.from({ length: n }, (_, t) => 't' + t),
    agentIds: Array.from({ length: n }, (_, a) => 'a' + a),
    weights,
    ineligible: weights.map((row, t) => row.map((_, a) => Math.floor(t / 2) !== Math.floor(a / 2))),
    couplings: new Map(),
    penaltyOneHot: 1000,
    penaltyCapacity: 1000,
  };
}
test('exact additive factors prove a huge joint feasible census without enumerating the Cartesian product', () => {
  const p = paired(20),
    r = solve(p, limits);
  assert.equal(r.status, 'exact-factorized');
  assert.equal(r.componentCount, 20);
  assert.equal(r.feasibleAssignmentCount, (1n << 20n).toString());
  assert.ok(r.nodesVisited < 200);
  assert.ok(r.assignment && isValidAssignment(p, [...r.assignment]));
  assert.equal(exactPartialAssignmentWelfare(p, r.assignment).toString(), r.optimumUnits);
});
test('capacity edges and effective nonzero couplings merge factors; mutually impossible products do not', () => {
  const p = paired(3),
    n = 6,
    N = n * n;
  p.couplings.set(couplingKey(0, 2 * n + 2, N), 5); // active between factor 0 and 1
  p.couplings.set(couplingKey(0, 1, N), 1e20); // same one-hot row, impossible
  p.couplings.set(couplingKey(0, n, N), 1e20); // same agent capacity, impossible
  p.couplings.set(couplingKey(2, 4 * n + 4, N), 1e20); // forbidden first cell
  p.couplings.set(couplingKey(0, 4 * n + 4, N), 0); // zero cross-factor cost
  const r = solve(p, limits);
  assert.equal(r.status, 'exact-factorized');
  assert.equal(r.componentCount, 2);
  assert.equal(r.ignoredHardZeroCouplings, 4);
  p.couplings.set(couplingKey(0, 4 * n + 4, N), -1);
  assert.equal(solve(p, limits).status, 'not-factorizable');
});
test('64 independently enumerated signed coupled small objectives agree with exact factorized witness and cardinality', () => {
  let seed = 27;
  const rng = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 8) % n;
  };
  for (let c = 0; c < 64; c++) {
    const p = paired(2 + rng(2)),
      n = p.agentIds.length,
      N = n * n;
    for (let t = 0; t < n; t++)
      for (let a = 0; a < n; a++)
        p.weights[t]![a] = rng(101) - 50 + (rng(2) ? Number.MIN_VALUE : 0);
    // All active couplings lie in original pairs; impossible terms may cross.
    for (let q = 0; q < N; q++)
      for (let v = q + 1; v < N; v++)
        if (rng(31) === 0) {
          const t = Math.floor(q / n),
            u = Math.floor(v / n),
            a = q % n,
            b = v % n;
          if (
            Math.floor(t / 2) === Math.floor(u / 2) ||
            p.ineligible[t]![a] ||
            p.ineligible[u]![b] ||
            a === b
          )
            p.couplings.set(couplingKey(q, v, N), rng(21) - 10);
        }
    let best: bigint | null = null,
      count = 0;
    const visit = (t: number, assignment: number[], used: Set<number>) => {
      if (t === n) {
        const value = exactPartialAssignmentWelfare(p, assignment);
        count++;
        if (best === null || value > best) best = value;
        return;
      }
      for (let a = 0; a < n; a++)
        if (!p.ineligible[t]![a] && !used.has(a)) {
          used.add(a);
          assignment.push(a);
          visit(t + 1, assignment, used);
          assignment.pop();
          used.delete(a);
        }
    };
    visit(0, [], new Set());
    const r = solve(p, limits);
    assert.equal(r.status, 'exact-factorized');
    assert.equal(r.optimumUnits, String(best));
    assert.equal(r.feasibleAssignmentCount, String(count));
    assert.equal(exactPartialAssignmentWelfare(p, r.assignment!), best);
  }
});
test('shared eligible agents merge capacity constraints even without objective edges; incomplete search has no global optimum', () => {
  const p = paired(2);
  p.ineligible[0]![2] = false;
  assert.equal(solve(p, limits).status, 'not-factorizable');
  const x = solve(paired(20), { maxNodes: 10, maxWork: 2_000_000 });
  assert.equal(x.status, 'budget-exhausted');
  assert.equal(x.optimumUnits, null);
  assert.equal(x.assignment, null);
});

test('production QPU bridge uses exact additive reference rather than an unavailable rounded global census', async () => {
  const p = paired(20),
    n = p.agentIds.length,
    m = p.taskIds.length;
  const result = await solveAssignmentOnBackend(p, {
    name: 'factorized-fixture',
    realHardware: false,
    isAvailable: () => true,
    solveIsing: async () => ({
      spins: [Array.from({ length: m * n }, (_, q) => (Math.floor(q / n) === q % n ? -1 : 1))],
      energies: [0],
      occurrences: [3],
      solver: 'fixture',
      realHardware: false,
    }),
  });
  assert.equal(result.welfareEvidence?.referenceStatus, 'exact-factorized');
  assert.equal(
    result.welfareEvidence?.factorization?.feasibleAssignmentCount,
    (1n << 20n).toString(),
  );
  assert.ok(result.welfareEvidence?.exactFactorizedOptimumUnits);
  assert.ok(result.optimality);
  assert.equal(result.totalReads, 3);
  assert.equal(result.realHardware, false);
});
test('production local scheduler reports exact factorized solver-local evidence without claiming batch-global quantum optimality', () => {
  const s = new QuantumScheduler({
    scheduling: {
      autoSchedule: false,
      quantumAlgorithm: 'quantum-qaoa',
      quantum: { subspaceCap: 256, layers: 1, shots: 16, seed: 4 },
    },
  });
  try {
    for (let i = 0; i < 16; i++)
      s.registerAgent({
        id: 'a' + i,
        name: 'a' + i,
        type: 'developer',
        capabilities: ['g' + Math.floor(i / 2)],
        state: 'idle',
        load: 0,
        position: { x: 0, y: 0, z: 0 },
        quantumEntanglement: [],
        lastHeartbeat: new Date(),
      });
    for (let i = 0; i < 16; i++)
      s.submitTask({
        name: 't' + i,
        type: 'batch',
        priority: 'high',
        requirements: [
          { type: 'capability', name: 'g' + Math.floor(i / 2), value: null, weight: 1 },
        ],
        dependencies: [],
        estimatedDuration: 100,
        actualDuration: 0,
        status: 'pending',
      });
    const r = s.scheduleBatchQuantum();
    assert.equal(r.assigned, 16);
    assert.equal(r.chunks, 1);
    assert.equal(r.subspace?.dimension, 256);
    const proof = r.solutions[0]?.solverObjectiveEvidence;
    assert.equal(proof?.referenceStatus, 'exact-factorized');
    assert.equal(proof?.factorization?.componentCount, 8);
    assert.equal(r.optimalityEvidence?.exactLocalSolverReferenceComplete, true);
    assert.equal(r.optimalityEvidence?.batchGlobalOptimalityProven, false);
  } finally {
    s.shutdown();
  }
});
