import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defaultPenalties, type AssignmentProblem } from '../src/core/quantum-optimizer.js';
import { certifyDirectCliqueObstruction } from '../src/core/qpu/direct-embedding-obstruction.js';
function problem(n: number): AssignmentProblem {
  const p: AssignmentProblem = {
    taskIds: ['t'],
    agentIds: Array.from({ length: n }, (_, i) => 'a' + i),
    weights: [Array.from({ length: n }, () => 1)],
    ineligible: [Array.from({ length: n }, () => false)],
    couplings: new Map(),
    penaltyOneHot: 0,
    penaltyCapacity: 0,
  };
  const penalty = defaultPenalties(p);
  p.penaltyOneHot = penalty.oneHot;
  p.penaltyCapacity = penalty.capacity;
  return p;
}
function topology(n: number, edge: (a: number, b: number) => boolean) {
  const orderedQubits = Array.from({ length: n }, (_, i) => i);
  const orderedCouplers = orderedQubits.flatMap((a) =>
    orderedQubits.filter((b) => b > a && edge(a, b)).map((b) => [a, b] as const),
  );
  return { solverName: 'declared', graphId: 'g', numVariables: n, orderedQubits, orderedCouplers };
}
test('one-hot K5 cannot be directly mapped into a declared four-partite graph; a K5 is not a whole-model proof', () => {
  const p = problem(5),
    clique = [0, 1, 2, 3, 4];
  const four = topology(12, (a, b) => a % 4 !== b % 4);
  assert.equal(
    certifyDirectCliqueObstruction(p, four, clique, 10000).status,
    'direct-placement-impossible',
  );
  const yes = certifyDirectCliqueObstruction(
    p,
    topology(6, () => true),
    clique,
    10000,
  );
  assert.equal(yes.status, 'physical-clique-found');
  assert.equal(yes.physicalClique?.length, 5);
  assert.equal(certifyDirectCliqueObstruction(p, four, clique, 1).status, 'budget-exhausted');
  assert.throws(() => certifyDirectCliqueObstruction(p, four, [1, 7], 100), /outside/);
});
test('48 small graph cases independently agree with full subset enumeration', () => {
  let state = 332;
  const draw = (n: number) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return (state >>> 16) % n;
  };
  for (let trial = 0; trial < 48; trial++) {
    const n = 5 + draw(4),
      k = 2 + draw(4);
    const t = topology(n, () => draw(2) === 0);
    const edges = new Set(t.orderedCouplers.map(([a, b]) => a + ':' + b));
    let found = false;
    for (let mask = 0; mask < 1 << n; mask++) {
      const v = t.orderedQubits.filter((i) => mask & (1 << i));
      if (v.length !== k) continue;
      if (v.every((a, i) => v.slice(i + 1).every((b) => edges.has(a + ':' + b)))) found = true;
    }
    const r = certifyDirectCliqueObstruction(
      problem(k),
      t,
      Array.from({ length: k }, (_, i) => i),
      10000,
    );
    assert.equal(r.status, found ? 'physical-clique-found' : 'direct-placement-impossible');
  }
});
