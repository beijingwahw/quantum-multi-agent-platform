import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  simulateCertifiedQuotaIsingQaoa,
  type CertifiedQuotaIsingSimulatorRequest,
} from '../src/research/certified-quota-ising-simulator.js';
const r: CertifiedQuotaIsingSimulatorRequest = {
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
  gamma: [0.3],
  beta: [0.6],
  seed: 919,
  shots: 128,
  maxSimulatorWork: 10000,
};
test('actual fixed-angle expanded-slack simulator reports deterministic raw full-population outcomes and exact optimum accounting', () => {
  const first = simulateCertifiedQuotaIsingQaoa(r),
    second = simulateCertifiedQuotaIsingQaoa(r);
  assert.equal(first.status, 'simulated');
  assert.deepEqual(first, second);
  const e = first.evidence;
  assert.ok(e);
  assert.equal(e.exactNominalGroundStates, 1);
  assert.equal(
    e.outcomes.reduce((s, x) => s + x.count, 0),
    128,
  );
  assert.ok(e.outcomes.every((x) => x.bits.length === 3));
  assert.equal(
    e.hardFeasibleShots,
    e.outcomes
      .filter((x) => x.bits.startsWith('01') || x.bits.startsWith('10'))
      .reduce((s, x) => s + x.count, 0),
  );
  assert.equal(
    e.strictQuotaShots,
    e.outcomes.filter((x) => x.bits.startsWith('01')).reduce((s, x) => s + x.count, 0),
  );
  assert.equal(e.encodedExactOptimalShots, e.outcomes.find((x) => x.bits === '011')?.count ?? 0);
  assert.equal(e.encodedExactOptimalShots, e.exactRoundedGroundShots);
  assert.equal(e.quantumAdvantageClaimAllowed, false);
  assert.equal(
    simulateCertifiedQuotaIsingQaoa({ ...r, maxSimulatorWork: 1 }).status,
    'simulation-work-budget-exhausted',
  );
});
