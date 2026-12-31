import test from 'node:test';
import assert from 'node:assert/strict';
import {
  estimateRoutingSwapLowerBound,
  evaluateRoutingSwapGap,
} from '../src/research/routing-cost.js';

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

test('reports a comparable routing gap without overstating optimality', () => {
  const estimate = estimateRoutingSwapLowerBound(
    [
      { logical: 'q0', physical: 'p0' },
      { logical: 'q1', physical: 'p2' },
    ],
    [
      ['p0', 'p1'],
      ['p1', 'p2'],
    ],
    [{ logicalA: 'q0', logicalB: 'q1' }],
  );
  assert.deepEqual(evaluateRoutingSwapGap(estimate, 2), {
    valid: true,
    reasons: [],
    lowerBound: 1,
    observedSwaps: 2,
    additiveGap: 1,
    observedToLowerBoundRatio: 2,
    meetsLowerBound: true,
  });
  assert.equal(evaluateRoutingSwapGap(estimate, 0).valid, false);
  assert.deepEqual(evaluateRoutingSwapGap(estimate, 0).reasons, ['observed-below-lower-bound']);
});

test('does not compare a routed count with incomplete topology evidence', () => {
  const estimate = estimateRoutingSwapLowerBound(
    [{ logical: 'q0', physical: 'p0' }],
    [['p0', 'p1']],
    [{ logicalA: 'q0', logicalB: 'q1' }],
  );
  const gap = evaluateRoutingSwapGap(estimate, 0);
  assert.equal(gap.valid, false);
  assert.deepEqual(gap.reasons, ['unmapped-operations']);
  assert.equal(gap.additiveGap, null);
  assert.equal(gap.observedToLowerBoundRatio, null);
});

test('rejects invalid observed SWAP counts', () => {
  const estimate = estimateRoutingSwapLowerBound([], [], []);
  assert.throws(() => evaluateRoutingSwapGap(estimate, -1), /non-negative integer/);
  assert.throws(() => evaluateRoutingSwapGap(estimate, 1.5), /non-negative integer/);
});

test('counts a shared routing SWAP only once in the global lower bound', () => {
  const mapping = [0, 1, 2, 3].map((i) => ({ logical: `q${i}`, physical: `p${i}` }));
  const edges = [
    ['p0', 'p1'],
    ['p1', 'p2'],
    ['p2', 'p3'],
  ] as const;
  const estimate = estimateRoutingSwapLowerBound(mapping, edges, [
    { logicalA: 'q0', logicalB: 'q2' },
    { logicalA: 'q1', logicalB: 'q3' },
    { logicalA: 'q0', logicalB: 'q2' },
  ]);
  assert.deepEqual(estimate.perOperationSwapLowerBound, [1, 1, 1]);
  assert.equal(estimate.totalSwapLowerBound, 1);
  // Swapping p1/p2 makes both pairs adjacent, including the repeated gate.
  assert.equal(evaluateRoutingSwapGap(estimate, 1).valid, true);
  assert.equal(evaluateRoutingSwapGap(estimate, 0).valid, false);
  assert.equal(estimateRoutingSwapLowerBound(mapping, edges, []).totalSwapLowerBound, 0);
});

test('distinct coupling tuple IDs preserve connectivity even with embedded separators', () => {
  const estimate = estimateRoutingSwapLowerBound(
    [
      { logical: 'left', physical: 'a\0b' },
      { logical: 'right', physical: 'c' },
    ],
    [
      ['a', 'b\0c'],
      ['a\0b', 'c'],
    ],
    [{ logicalA: 'left', logicalB: 'right' }],
  );
  assert.equal(estimate.totalSwapLowerBound, 0);
  assert.deepEqual(estimate.unreachableOperationIndices, []);
});

test('imported routing-bound evidence cannot hide unreachable operations or lower-bound inflation', () => {
  const good = {
    totalSwapLowerBound: 1,
    perOperationSwapLowerBound: [1, 0],
    unreachableOperationIndices: [1],
    unmappedOperationIndices: [1],
    disconnectedOperationIndices: [],
  };
  assert.equal(evaluateRoutingSwapGap(good, 1).valid, false);
  assert.throws(
    () => evaluateRoutingSwapGap({ ...good, unmappedOperationIndices: [] }, 1),
    /partition/,
  );
  assert.throws(() => evaluateRoutingSwapGap({ ...good, totalSwapLowerBound: 0 }, 1), /maximum/);
  assert.throws(
    () => evaluateRoutingSwapGap({ ...good, unreachableOperationIndices: [1, 1] }, 1),
    /unique/,
  );
  assert.throws(
    () => evaluateRoutingSwapGap({ ...good, disconnectedOperationIndices: [1] }, 1),
    /partition/,
  );
  const malformed = new Array<number>(2);
  malformed[0] = 1;
  assert.throws(
    () => evaluateRoutingSwapGap({ ...good, perOperationSwapLowerBound: malformed }, 1),
    /operation bounds/,
  );
});
