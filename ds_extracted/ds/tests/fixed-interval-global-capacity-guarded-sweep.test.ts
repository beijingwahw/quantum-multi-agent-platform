import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyFixedIntervalGlobalCapacityGuardedSweep } from '../src/research/fixed-interval-global-capacity-guarded-sweep.js';
const r = {
  resources: ['0', '1', '2'],
  tasks: Array.from({ length: 3 }, (_, i) => ({
    id: String(i),
    start: 0,
    end: 2,
    eligible: [{ resource: String(i), value: i + 1 }],
  })),
  maxConcurrent: 2,
  maxPairChecks: 1000,
  maxConflicts: 1000,
  maxExpandedVariables: 20,
  maxExpandedTerms: 1000,
  maxBuildWork: 10000,
  maxBaseReplayWork: 1000,
  maxPolynomialReplayWork: 1000,
  maxStates: 1000,
  maxTransitions: 1000,
  order: [0, 1, 2],
  maxSweepWork: 100000,
};
test('higher-order capacity guarded fair sweep preserves all seven feasible states without slack qubits', () => {
  const a = certifyFixedIntervalGlobalCapacityGuardedSweep(r),
    b = certifyFixedIntervalGlobalCapacityGuardedSweep({ ...r, order: [1, 2, 0] });
  assert.equal(a.status, 'certified-exact');
  assert.equal(a.certificate?.variables, 3);
  assert.equal(a.certificate?.expandedQuboVariables, 5);
  assert.equal(a.certificate?.feasibleStates, 7);
  assert.equal(a.certificate?.optimum, '5');
  assert.equal(a.certificate?.denominator, '8');
  assert.equal(a.certificate?.optimalProbabilityNumerator, '1');
  assert.equal(b.certificate?.optimalProbabilityNumerator, '2');
  assert.ok(
    a.certificate.population.every((x) => x.mask !== 7 && BigInt(x.probabilityNumerator) > 0n),
  );
  const zero = certifyFixedIntervalGlobalCapacityGuardedSweep({ ...r, maxConcurrent: 0 });
  assert.equal(zero.certificate?.feasibleStates, 1);
  assert.equal(zero.certificate?.optimalProbabilityNumerator, '8');
});
