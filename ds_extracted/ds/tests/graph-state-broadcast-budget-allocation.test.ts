import test from 'node:test';
import assert from 'node:assert/strict';
import { optimizeGraphBroadcastBudgetAllocation as optimize } from '../src/research/graph-state-broadcast-budget-allocation.js';
import { searchGraphStateBroadcastWitness } from '../src/research/graph-state-broadcast-fidelity.js';
const adjacency = ['0100', '1010', '0101', '0010'],
  found = searchGraphStateBroadcastWitness({ adjacency, maxMasks: 16 });
const witness = {
  adjacency,
  charlieVertex: 1,
  vertexCover: found.vertexCover,
  cutSide: found.cutSide,
  copies: 1,
  maxIntegerBits: 128,
};
const base = {
  tasks: [
    { id: 'a', weight: 1, witness },
    { id: 'b', weight: 1, witness },
  ],
  totalQubitGhzStates: 3,
  totalOutgoingBits: 1,
  maxTransitions: 10000,
};
test('exact product-protocol allocation spends both dimensions only where they improve fidelity', () => {
  const result = optimize(base);
  assert.equal(result.status, 'optimal');
  if (result.status !== 'optimal') assert.fail();
  assert.equal(result.productSquaredFidelityDyadicExponent, -1);
  assert.equal(result.usedQubitGhzStates, 3);
  assert.equal(result.usedOutgoingBits, 1);
  const noBits = optimize({ ...base, totalQubitGhzStates: 4, totalOutgoingBits: 0 });
  if (noBits.status !== 'optimal') assert.fail();
  assert.equal(noBits.productSquaredFidelityDyadicExponent, -2);
  assert.equal(noBits.usedQubitGhzStates, 2);
});
test('weighted resource objective prioritizes a scarce GHZ and budget exhaustion certifies no plan', () => {
  const result = optimize({
    ...base,
    totalQubitGhzStates: 1,
    totalOutgoingBits: 0,
    tasks: [base.tasks[0]!, { ...base.tasks[1]!, weight: 3 }],
  });
  if (result.status !== 'optimal') assert.fail();
  assert.equal(result.allocations.find((x) => x.id === 'b')?.qubitGhzStates, 1);
  assert.equal(result.weightedNegativeLog2SquaredFidelity, '5');
  assert.equal(optimize({ ...base, maxTransitions: 1 }).status, 'budget-exhausted');
});
test('32 direct two-dimensional resource enumerations independently match weighted and product fidelity objectives', () => {
  let seed = 651;
  const random = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  for (let trial = 0; trial < 32; trial++) {
    const tasks = Array.from({ length: 3 }, (_, i) => ({
      id: String(i),
      weight: 1 + random(3),
      witness: { ...witness, copies: 1 + random(2) },
    }));
    const totalQubitGhzStates = random(6),
      totalOutgoingBits = random(5);
    const result = optimize({ ...base, tasks, totalQubitGhzStates, totalOutgoingBits });
    if (result.status !== 'optimal') assert.fail();
    let best = Infinity,
      unweighted = Infinity;
    function brute(i: number, g: number, b: number, loss: number, u: number) {
      if (i === tasks.length) {
        if (loss < best || (loss === best && u < unweighted)) {
          best = loss;
          unweighted = u;
        }
        return;
      }
      const R = 2 * tasks[i]!.witness.copies,
        C = tasks[i]!.witness.copies;
      for (let k = 0; k <= g; k++)
        for (let m = 0; m <= b; m++) {
          const d = Math.max(0, R - k, C - m);
          brute(i + 1, g - k, b - m, loss + d * tasks[i]!.weight, u + d);
        }
    }
    brute(0, totalQubitGhzStates, totalOutgoingBits, 0, 0);
    assert.equal(result.weightedNegativeLog2SquaredFidelity, String(best));
    assert.equal(result.productSquaredFidelityDyadicExponent, -unweighted);
  }
});
