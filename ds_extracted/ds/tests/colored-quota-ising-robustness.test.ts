import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyColoredQuotaIsingRobustness,
  type ColoredQuotaIsingRobustnessRequest,
} from '../src/research/colored-quota-ising-robustness.js';
const r: ColoredQuotaIsingRobustnessRequest = {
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
  declaredUniformRadius: 0.0625,
};
test('strict declared box radius includes even omitted couplers and withholds boundary-violating uncertainty', () => {
  const good = certifyColoredQuotaIsingRobustness(r);
  assert.equal(good.status, 'certified');
  assert.equal(good.proof?.allPotentialNonconstantFeatures, 6);
  assert.equal(good.proof?.openRadiusCeiling.denominator, '12');
  assert.ok(BigInt(good.proof.remainingPairwiseOrderMarginNumerator) > 0n);
  const bad = certifyColoredQuotaIsingRobustness({ ...r, declaredUniformRadius: 0.125 });
  assert.equal(bad.status, 'declared-radius-not-certified');
  assert.equal(bad.model, null);
  assert.equal(bad.proof?.sourceRoundedModelDigest, good.model?.digest);
  assert.throws(
    () => certifyColoredQuotaIsingRobustness({ ...r, declaredUniformRadius: -1 }),
    /radius/,
  );
});
