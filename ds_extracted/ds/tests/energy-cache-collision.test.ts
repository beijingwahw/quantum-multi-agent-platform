import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  computeEnergies,
  couplingKey,
  type AssignmentProblem,
} from '../src/core/quantum-optimizer.js';
function fixture(): AssignmentProblem {
  return {
    taskIds: ['t'],
    agentIds: ['a'],
    weights: [[1]],
    ineligible: [[false]],
    couplings: new Map(),
    penaltyOneHot: 2,
    penaltyCapacity: 2,
  };
}
function collision(): number {
  const view = new DataView(new ArrayBuffer(8));
  view.setUint32(0, 0x40000000);
  view.setUint32(4, 0x7ff00000);
  return view.getFloat64(0);
}
test('same 32-bit word-XOR does not allow stale cached energy after a weight mutation', () => {
  const p = fixture(),
    before = computeEnergies(p),
    colliding = collision();
  p.weights[0]![0] = colliding;
  const after = computeEnergies(p),
    fresh = computeEnergies({ ...p, weights: [p.weights[0]!.slice()] });
  assert.notEqual(before, after);
  assert.equal(after.energies[1], -colliding);
  assert.deepEqual(after.energies, fresh.energies);
  assert.equal(computeEnergies(p), after);
});
test('same hash collision in couplings and signed zero cannot masquerade as an unchanged snapshot', () => {
  const p: AssignmentProblem = {
    taskIds: ['x'],
    agentIds: ['a', 'b'],
    weights: [[0, 0]],
    ineligible: [[false, false]],
    couplings: new Map([[couplingKey(0, 1, 2), 1]]),
    penaltyOneHot: 2,
    penaltyCapacity: 2,
  };
  const before = computeEnergies(p);
  p.couplings.set(couplingKey(0, 1, 2), collision());
  const after = computeEnergies(p);
  assert.notEqual(before, after);
  assert.notEqual(before.energies[3], after.energies[3]);
  p.weights[0]![0] = -0;
  assert.notEqual(computeEnergies(p), after);
});
test('mode, dimensions, all mask positions and coupling insertion order are exact cache identity', () => {
  const p: AssignmentProblem = {
    taskIds: ['x', 'y'],
    agentIds: ['a', 'b'],
    weights: [
      [1, 2],
      [3, 4],
    ],
    ineligible: [
      [false, false],
      [false, false],
    ],
    couplings: new Map([
      [couplingKey(0, 3, 4), 0.2],
      [couplingKey(1, 2, 4), 0.3],
    ]),
    penaltyOneHot: 2,
    penaltyCapacity: 2,
  };
  const a = computeEnergies(p, 'hardware-qubo');
  p.ineligible[1]![1] = true;
  const b = computeEnergies(p, 'hardware-qubo');
  assert.notEqual(a, b);
  assert.equal(b.energies[8]! - a.energies[8]!, 4);
  const first = [...p.couplings.entries()][0]!;
  p.couplings.delete(first[0]);
  p.couplings.set(...first);
  const c = computeEnergies(p, 'hardware-qubo');
  assert.notEqual(b, c);
  assert.equal(computeEnergies(p, 'hardware-qubo'), c);
  const d = computeEnergies(p);
  assert.notEqual(c, d);
  assert.equal(d.objectiveModel, 'legacy-filtered');
});
