import assert from 'node:assert/strict';
import { test } from 'node:test';
import { shorConventionalCoherentCircuit } from '../src/research/shor-conventional-coherent-circuit.js';
test('literal conventional Shor MF source and explicit Hadamard cancellation retain distinct fault populations', () => {
  const raw = shorConventionalCoherentCircuit({ cancelAdjacentOuterHadamards: false }),
    simple = shorConventionalCoherentCircuit({ cancelAdjacentOuterHadamards: true });
  assert.deepEqual(raw.counts, { cx: 40, ccx: 12, h: 9, x: 16, 'prepare-zero': 8 });
  assert.equal(raw.sourceFaultPatterns, 1455);
  assert.deepEqual(simple.counts, { cx: 40, ccx: 12, h: 3, x: 16, 'prepare-zero': 8 });
  assert.equal(simple.sourceFaultPatterns, 1437);
  assert.equal(raw.allocatedCircuitQubits, 17);
});
