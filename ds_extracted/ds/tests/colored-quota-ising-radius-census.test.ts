import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyColoredQuotaIsingRadiusCensus,
  type ColoredQuotaIsingRadiusCensusRequest,
} from '../src/research/colored-quota-ising-radius-census.js';
import { certifyColoredQuotaIsingRobustness } from '../src/research/colored-quota-ising-robustness.js';
const r: ColoredQuotaIsingRadiusCensusRequest = {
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
  maxCensusStates: 100,
  maxCensusWork: 10000,
  declaredUniformRadius: 0.125,
};
test('exact fixed-reference expanded slack census gives stronger open radius than global sufficient envelope', () => {
  const conservative = certifyColoredQuotaIsingRobustness(r);
  assert.equal(conservative.status, 'declared-radius-not-certified');
  const precise = certifyColoredQuotaIsingRadiusCensus(r);
  assert.equal(precise.status, 'certified');
  assert.equal(precise.proof?.statesVisited, 8);
  assert.equal(precise.proof?.goodStates, 1);
  assert.equal(precise.proof?.badStates, 7);
  assert.deepEqual(precise.proof?.fixedReferenceBits, [0, 1, 1]);
  const c = precise.proof?.openRadiusCeiling;
  assert.ok(c);
  // Exact fixture minimum gap occurs for a one-unit constraint mismatch.
  assert.ok(BigInt(c.numerator) >= BigInt(c.denominator) * (1n << 1074n));
  assert.equal(
    certifyColoredQuotaIsingRadiusCensus({ ...r, declaredUniformRadius: 100 }).status,
    'declared-radius-not-certified',
  );
  assert.equal(
    certifyColoredQuotaIsingRadiusCensus({ ...r, maxCensusStates: 1 }).status,
    'census-budget-exhausted',
  );
});
