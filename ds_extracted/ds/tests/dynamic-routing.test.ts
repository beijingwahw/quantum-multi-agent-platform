import assert from 'node:assert/strict';
import test from 'node:test';
import { validateControlFlowReconciliation } from '../src/research/dynamic-routing.js';

const stablePaths = [
  {
    pathId: 'then',
    mapping: [
      { logical: 'q0', physical: 'p0' },
      { logical: 'q1', physical: 'p1' },
    ],
  },
  {
    pathId: 'else',
    mapping: [
      { logical: 'q0', physical: 'p0' },
      { logical: 'q1', physical: 'p1' },
    ],
  },
] as const;

test('accepts a reconciled dynamic merge boundary', () => {
  assert.deepEqual(
    validateControlFlowReconciliation(stablePaths, [
      { boundaryId: 'merge-0', incomingPathIds: ['then', 'else'] },
    ]),
    { valid: true, reasons: [], mismatchedBoundaries: [] },
  );
});

test('reports path layout mismatch at a control-flow boundary', () => {
  const result = validateControlFlowReconciliation(
    [
      ...stablePaths,
      {
        pathId: 'loop',
        mapping: [
          { logical: 'q0', physical: 'p1' },
          { logical: 'q1', physical: 'p0' },
        ],
      },
    ],
    [{ boundaryId: 'loop-entry', incomingPathIds: ['then', 'loop'] }],
  );
  assert.equal(result.valid, false);
  assert.deepEqual(result.mismatchedBoundaries, ['loop-entry']);
  assert.deepEqual(result.reasons, ['unreconciled-boundary-layout']);
});

test('rejects duplicate or unknown path evidence', () => {
  assert.throws(
    () => validateControlFlowReconciliation([stablePaths[0], stablePaths[0]], []),
    /path IDs must be unique/,
  );
  const result = validateControlFlowReconciliation(stablePaths, [
    { boundaryId: 'merge-1', incomingPathIds: ['missing'] },
  ]);
  assert.equal(result.valid, false);
  assert.deepEqual(result.reasons, ['unknown-incoming-path:merge-1']);
});

test('rejects non-injective path layouts', () => {
  assert.throws(
    () =>
      validateControlFlowReconciliation(
        [
          {
            pathId: 'bad',
            mapping: [
              { logical: 'q0', physical: 'p0' },
              { logical: 'q1', physical: 'p0' },
            ],
          },
        ],
        [],
      ),
    /injective over physical labels/,
  );
});
