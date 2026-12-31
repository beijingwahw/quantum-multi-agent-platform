import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  verifyMatchingPartition,
  matchingLowerBound,
  type LayerGroup,
  type CouplingEdge,
} from '../src/core/qpu/commutation-ft.js';
const group = (
  couplings: readonly CouplingEdge[],
  fieldQubits: readonly number[] = [],
): LayerGroup => ({ couplings, fieldQubits });
test('duplicate expected edges cannot disappear into set-based witness equality', () => {
  const a: CouplingEdge = [0, 1],
    b: CouplingEdge = [0, 2];
  const groups = [group([a]), group([b]), group([], [2])];
  assert.equal(verifyMatchingPartition(3, [a, a, b], [2], groups).valid, false);
  assert.equal(verifyMatchingPartition(3, [a, b], [2, 2], groups).valid, false);
});
test('out-of-range self and malformed edges and group payloads are refused', () => {
  for (const a of [[0, 9], [1, 1], [1, 0], [0, 1, 2], [0]]) {
    const edge = a as unknown as CouplingEdge;
    assert.equal(verifyMatchingPartition(3, [edge], [], [group([edge])]).valid, false);
  }
  assert.equal(verifyMatchingPartition(3, [], [9], [group([], [9])]).valid, false);
  assert.equal(verifyMatchingPartition(3, [], [], [null as never]).valid, false);
  assert.equal(
    verifyMatchingPartition(3, [], [], [{ couplings: null, fieldQubits: [] } as never]).valid,
    false,
  );
});
test('sparse matching lower bound handles a large declared idle register', () => {
  const n = Number.MAX_SAFE_INTEGER;
  const a: CouplingEdge = [0, n - 1];
  assert.equal(matchingLowerBound({ nqubits: n, couplings: [a], fieldQubits: [0] }), 2);
  assert.equal(verifyMatchingPartition(n, [a], [0], [group([a]), group([], [0])]).valid, true);
});
