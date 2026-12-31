import assert from 'node:assert/strict';
import { test } from 'node:test';
import { QuantumStateVector } from '../src/core/quantum-optimizer.js';
import {
  applyIntervalGuardedXRotation,
  simulateFixedIntervalGuardedSweep,
} from '../src/research/fixed-interval-guarded-sweep-simulation.js';
const r = {
  resources: ['a', 'b'],
  tasks: [
    {
      id: 'A',
      start: 0,
      end: 3,
      eligible: [
        { resource: 'a', value: 4 },
        { resource: 'b', value: 3 },
      ],
    },
    { id: 'B', start: 1, end: 3, eligible: [{ resource: 'a', value: 7 }] },
    { id: 'C', start: 3, end: 4, eligible: [{ resource: 'b', value: -3 }] },
  ],
  order: [0, 1, 2, 3],
  maxPairChecks: 100,
  maxConflicts: 100,
  maxReplayWork: 100,
  maxStateWork: 10000,
  maxStates: 100,
  maxTransitions: 100,
  maxSimulatorWork: 10000,
};
test('actual statevector fair guarded sweep matches each exact dyadic basis probability across permutations', () => {
  for (const order of [
    [0, 1, 2, 3],
    [2, 0, 3, 1],
    [3, 2, 1, 0],
  ]) {
    const p = simulateFixedIntervalGuardedSweep({ ...r, order });
    assert.equal(p.status, 'verified-numerical');
    assert.equal(p.certificate?.numericalInvalidProbability, 0);
    assert.ok(p.certificate.maxAbsoluteProbabilityError < 1e-12);
  }
  assert.equal(simulateFixedIntervalGuardedSweep({ ...r, maxSimulatorWork: 1 }).certificate, null);
});
test('guarded unitary rotates only active pair, preserves norm and reversibility on arbitrary superposition', () => {
  const s = new QuantumStateVector(3);
  s.setUniformSuperposition();
  const before = s.clone();
  applyIntervalGuardedXRotation(s, 0, 2, 0.34);
  for (const k of [2, 3, 6, 7]) {
    assert.equal(s.re[k], before.re[k]);
    assert.equal(s.im[k], before.im[k]);
  }
  assert.ok(Math.abs(s.norm() - 1) < 1e-12);
  applyIntervalGuardedXRotation(s, 0, 2, -0.34);
  for (let k = 0; k < s.dim; k++) {
    assert.ok(Math.abs(s.re[k]! - before.re[k]!) < 1e-12);
    assert.ok(Math.abs(s.im[k]! - before.im[k]!) < 1e-12);
  }
  assert.throws(() => applyIntervalGuardedXRotation(s, 0, 1, 0.5), /Invalid/);
});
