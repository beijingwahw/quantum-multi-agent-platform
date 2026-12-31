import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeEnergies,
  qaoaSolve,
  type AssignmentProblem,
} from '../src/core/quantum-optimizer.js';
const problem = (): AssignmentProblem => ({
  taskIds: ['x'],
  agentIds: ['a', 'b'],
  weights: [[4, 1]],
  ineligible: [[false, false]],
  couplings: new Map(),
  penaltyOneHot: 5,
  penaltyCapacity: 5,
});
test('mutating a public cached spectrum cannot corrupt the private solver or the next public read', () => {
  const p = problem(),
    fresh = problem(),
    expected = qaoaSolve(fresh, { layers: 1, seed: 4, shots: 128 }),
    publicInfo = computeEnergies(p),
    correct = [...publicInfo.energies];
  publicInfo.energies.fill(0);
  publicInfo.min = 0;
  publicInfo.max = 0;
  publicInfo.nqubits = 1;
  publicInfo.dim = 2;
  publicInfo.objectiveModel = 'hardware-qubo';
  const actual = qaoaSolve(p, { layers: 1, seed: 4, shots: 128 });
  assert.deepEqual(actual, expected);
  const restored = computeEnergies(p);
  assert.deepEqual([...restored.energies], correct);
  assert.equal(restored.nqubits, 2);
  assert.equal(restored.dim, 4);
  assert.equal(restored.objectiveModel, 'legacy-filtered');
  assert.equal(computeEnergies(p), restored);
  assert.notEqual(restored, publicInfo);
});
test('detached or replaced public energy buffers are renewed without changing the source identity', () => {
  const p = problem(),
    e = computeEnergies(p),
    expected = [...e.energies];
  structuredClone(e.energies.buffer, { transfer: [e.energies.buffer as ArrayBuffer] });
  assert.equal(e.energies.length, 0);
  const fresh = computeEnergies(p);
  assert.deepEqual([...fresh.energies], expected);
  fresh.energies = new Float64Array([1]);
  assert.deepEqual([...computeEnergies(p).energies], expected);
});
