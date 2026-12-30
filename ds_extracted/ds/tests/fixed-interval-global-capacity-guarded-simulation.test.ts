import assert from 'node:assert/strict';
import { test } from 'node:test';
import { QuantumStateVector } from '../src/core/quantum-optimizer.js';
import {
  applyGlobalIntervalGuardedXRotation,
  simulateFixedIntervalGlobalCapacityGuardedSweep,
} from '../src/research/fixed-interval-global-capacity-guarded-simulation.js';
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
  order: [1, 2, 0],
  maxSweepWork: 100000,
  maxSimulatorWork: 100000,
};
test('actual higher-order guarded numerical sweep verifies exact dyadic population and zero global overflow', () => {
  const p = simulateFixedIntervalGlobalCapacityGuardedSweep(r);
  assert.equal(p.status, 'verified-numerical');
  assert.equal(p.certificate?.numericalInvalidMass, 0);
  assert.ok(Math.abs(p.certificate.numericalOptimalMass - 1 / 4) < 1e-12);
  assert.ok(p.certificate.maxAbsoluteProbabilityError < 1e-12);
  assert.equal(
    simulateFixedIntervalGlobalCapacityGuardedSweep({ ...r, maxSimulatorWork: 1 }).status,
    'simulation-work-budget-exhausted',
  );
});
test('higher-order guard acts symmetrically on a saturated pair and is reversible on full arbitrary superposition', () => {
  const x = new QuantumStateVector(3);
  x.setUniformSuperposition();
  const original = x.clone();
  applyGlobalIntervalGuardedXRotation(x, 0, 0, [7], 2, 0.37);
  for (const k of [6, 7]) {
    assert.equal(x.re[k], original.re[k]);
    assert.equal(x.im[k], original.im[k]);
  }
  applyGlobalIntervalGuardedXRotation(x, 0, 0, [7], 2, -0.37);
  assert.ok(Math.abs(x.norm() - 1) < 1e-12);
  for (let k = 0; k < x.dim; k++) {
    assert.ok(Math.abs(x.re[k]! - original.re[k]!) < 1e-12);
    assert.ok(Math.abs(x.im[k]! - original.im[k]!) < 1e-12);
  }
});
