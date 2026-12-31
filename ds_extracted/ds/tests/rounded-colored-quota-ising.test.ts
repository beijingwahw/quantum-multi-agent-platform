import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyRoundedColoredQuotaIsing } from '../src/research/rounded-colored-quota-ising.js';
import type { ExactColoredQuotaQuboRequest } from '../src/research/exact-colored-quota-qubo.js';
import { exactBinary64Units } from '../src/utils/exact-binary64.js';
const r: ExactColoredQuotaQuboRequest = {
  problem: {
    taskIds: ['t'],
    agentIds: ['a', 'b'],
    weights: [[5, 1]],
    ineligible: [[false, false]],
    couplings: new Map<number, number>(),
    penaltyOneHot: 0,
    penaltyCapacity: 0,
  },
  labels: [[null, { color: 'reserve', units: 2 }]],
  quotas: [{ color: 'reserve', minimumUnits: 1 }],
  objective: 'strict-quotas',
  maxNodes: 100,
  maxWork: 1000,
  maxVariables: 16,
  maxCompileWork: 10000,
};
test('rounded physical Ising numerical certificate retains strict feasible exact welfare optimum for all spin states', () => {
  const result = certifyRoundedColoredQuotaIsing(r);
  assert.equal(result.status, 'certified');
  const model = result.model,
    proof = result.proof;
  assert.ok(model && proof);
  assert.equal(proof.pairwiseRoundingErrorUpperNumerator, '0');
  let best: bigint | null = null,
    optimal: number[] = [];
  for (let mask = 0; mask < 2 ** model.variables; mask++) {
    const z = Array.from({ length: model.variables }, (_, i) => 1 - 2 * ((mask >> i) & 1));
    const e =
      model.h.reduce(
        (s, v, i) => s + exactBinary64Units(v) * BigInt(z[i]!),
        exactBinary64Units(model.offset),
      ) +
      model.j.reduce(
        (s, j) => s + exactBinary64Units(j.value) * BigInt(z[j.left]! * z[j.right]!),
        0n,
      );
    if (best === null || e < best) {
      best = e;
      optimal = [mask];
    } else if (e === best) optimal.push(mask);
  }
  assert.deepEqual(optimal, [6]);
  assert.equal(proof.exactWelfareOptimalityPreserved, true);
});
test('large dynamic range with indivisible welfare unit withholds unsupported rounded order proof', () => {
  const result = certifyRoundedColoredQuotaIsing({
    ...r,
    problem: { ...r.problem, weights: [[1e16, 1]] },
  });
  assert.equal(result.status, 'rounding-order-not-certified');
  assert.equal(result.model, null);
  assert.equal(result.proof?.exactWelfareOptimalityPreserved, false);
});
