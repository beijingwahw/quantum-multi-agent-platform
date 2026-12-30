import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  compileExactColoredQuotaQubo,
  type ExactColoredQuotaQuboRequest,
} from '../src/research/exact-colored-quota-qubo.js';
import { couplingKey } from '../src/core/quantum-optimizer.js';
const r: ExactColoredQuotaQuboRequest = {
  problem: {
    taskIds: ['t0', 't1'],
    agentIds: ['a0', 'a1'],
    weights: [
      [5, 1],
      [1, 5],
    ],
    ineligible: [
      [false, false],
      [false, false],
    ],
    couplings: new Map([[couplingKey(1, 2, 4), -3]]),
    penaltyOneHot: 0,
    penaltyCapacity: 0,
  },
  labels: [
    [null, { color: 'reserve', units: 2 }],
    [{ color: 'reserve', units: 1 }, null],
  ],
  quotas: [{ color: 'reserve', minimumUnits: 1 }],
  objective: 'strict-quotas',
  maxNodes: 100,
  maxWork: 1000,
  maxVariables: 16,
  maxCompileWork: 10000,
};
test('all exact symbolic quota-QUBO ground states enforce hard injection and strict quota including slack', () => {
  const result = compileExactColoredQuotaQubo(r);
  assert.equal(result.status, 'certified');
  const model = result.model,
    proof = result.proof;
  assert.ok(model && proof);
  assert.equal(model.variables, 6);
  let best: bigint | null = null,
    bestMasks: number[] = [];
  const energies: bigint[] = [];
  for (let mask = 0; mask < 2 ** model.variables; mask++) {
    const energy =
      BigInt(model.offsetNumerator) +
      model.linearNumerators.reduce((s, x, i) => s + BigInt(x) * BigInt((mask >> i) & 1), 0n) +
      model.quadratic.reduce(
        (s, e) =>
          s + BigInt(e.numerator) * BigInt(((mask >> e.left) & 1) * ((mask >> e.right) & 1)),
        0n,
      );
    energies.push(energy);
    if (best === null || energy < best) {
      best = energy;
      bestMasks = [mask];
    } else if (energy === best) bestMasks.push(mask);
  }
  assert.ok(best !== null);
  const exactBest = best;
  assert.equal(exactBest.toString(), proof.exactOptimumEnergyNumerator);
  assert.equal(proof.exactStrictOptimumWelfareNumerator, (-1n << 1074n).toString());
  assert.ok(bestMasks.every((mask) => (mask & 15) === 6));
  const invalid = energies.filter(
    (_, mask) =>
      (mask & 15) !== 6 ||
      model.slack[0]!.terms.reduce((s, e) => s + e.weight * ((mask >> e.index) & 1), 0) !== 2,
  );
  assert.ok(
    invalid.every(
      (e) => e - exactBest >= BigInt(proof.infeasibleMinusEveryFeasibleEnergyLowerNumerator),
    ),
  );
  assert.equal(
    compileExactColoredQuotaQubo({ ...r, maxVariables: 4 }).status,
    'compile-budget-exhausted',
  );
  assert.equal(
    compileExactColoredQuotaQubo({ ...r, quotas: [{ color: 'reserve', minimumUnits: 4 }] }).status,
    'strict-quota-infeasible',
  );
});
