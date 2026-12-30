import assert from 'node:assert/strict';
import { test } from 'node:test';
import { simulateFixedIntervalGlobalCapacityQaoa } from '../src/research/fixed-interval-global-capacity-qaoa-simulation.js';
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
  gamma: [0],
  beta: [0],
  maxSimulatorWork: 100000,
};
test('actual expanded slack statevector distinguishes raw base feasibility and optimum from exact full ground mass', () => {
  const p = simulateFixedIntervalGlobalCapacityQaoa(r);
  assert.equal(p.status, 'simulated-exact-reference');
  const c = p.certificate;
  assert.equal(c.exactClassicalOptimum, '5');
  assert.equal(c.groundEnergy, '-5');
  assert.equal(c.expandedVariables, 5);
  assert.equal(c.groundStates, 1);
  assert.ok(Math.abs(c.numericalRawFeasibleMass - 7 / 8) < 1e-12);
  assert.ok(Math.abs(c.numericalRawOptimalMass - 1 / 8) < 1e-12);
  assert.ok(Math.abs(c.numericalExpandedGroundMass - 1 / 32) < 1e-12);
  const rotated = simulateFixedIntervalGlobalCapacityQaoa({
    ...r,
    gamma: [0.6, 0.3],
    beta: [0.25, 0.4],
  });
  assert.equal(rotated.status, 'simulated-exact-reference');
  assert.ok(Math.abs(rotated.certificate.numericalTotalMass - 1) < 1e-12);
  assert.ok(
    rotated.certificate.numericalExpandedGroundMass <=
      rotated.certificate.numericalRawOptimalMass + 1e-12,
  );
  assert.equal(
    simulateFixedIntervalGlobalCapacityQaoa({ ...r, maxSimulatorWork: 1 }).status,
    'simulation-work-budget-exhausted',
  );
});
