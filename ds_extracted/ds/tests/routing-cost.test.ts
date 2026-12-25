import test from 'node:test';
import assert from 'node:assert/strict';
import { estimateRoutingSwapLowerBound } from '../src/research/routing-cost.js';

test('computes a topology-aware swap lower bound', () => {
  const result = estimateRoutingSwapLowerBound(
    [
      { logical: 'q0', physical: 'p0' },
      { logical: 'q1', physical: 'p2' },
      { logical: 'q2', physical: 'p3' },
    ],
    [
      ['p0', 'p1'],
      ['p1', 'p2'],
      ['p2', 'p3'],
    ],
    [
      { logicalA: 'q0', logicalB: 'q1' },
      { logicalA: 'q1', logicalB: 'q2' },
    ],
  );
  assert.deepEqual(result.perOperationSwapLowerBound, [1, 0]);
  assert.equal(result.totalSwapLowerBound, 1);
  assert.deepEqual(result.unreachableOperationIndices, []);
  assert.deepEqual(result.unmappedOperationIndices, []);
  assert.deepEqual(result.disconnectedOperationIndices, []);
});

test('reports unmapped and disconnected operations without inventing a cost', () => {
  const result = estimateRoutingSwapLowerBound(
    [{ logical: 'q0', physical: 'p0' }],
    [
      ['p0', 'p1'],
      ['p2', 'p3'],
    ],
    [
      { logicalA: 'q0', logicalB: 'q1' },
      { logicalA: 'q0', logicalB: 'q2' },
    ],
  );
  assert.deepEqual(result.unreachableOperationIndices, [0, 1]);
  assert.deepEqual(result.perOperationSwapLowerBound, [0, 0]);
  assert.deepEqual(result.unmappedOperationIndices, [0, 1]);
  assert.deepEqual(result.disconnectedOperationIndices, []);
});

test('rejects aliasing and malformed coupling edges', () => {
  assert.throws(
    () =>
      estimateRoutingSwapLowerBound(
        [
          { logical: 'q0', physical: 'p0' },
          { logical: 'q1', physical: 'p0' },
        ],
        [],
        [],
      ),
    /injective over physical labels/,
  );
  assert.throws(
    () => estimateRoutingSwapLowerBound([], [['p0', 'p0']], []),
    /coupling edges must be distinct labels/,
  );
});

test('separates mapped-but-disconnected operations from unmapped ones', () => {
  const result = estimateRoutingSwapLowerBound(
    [
      { logical: 'q0', physical: 'p0' },
      { logical: 'q1', physical: 'p2' },
    ],
    [
      ['p0', 'p1'],
      ['p2', 'p3'],
    ],
    [{ logicalA: 'q0', logicalB: 'q1' }],
  );
  assert.deepEqual(result.unreachableOperationIndices, [0]);
  assert.deepEqual(result.unmappedOperationIndices, []);
  assert.deepEqual(result.disconnectedOperationIndices, [0]);
});
