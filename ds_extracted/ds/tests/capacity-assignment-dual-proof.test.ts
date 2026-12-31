import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  verifyCapacityAssignmentDual,
  verifyCapacityAdmissionExtension,
} from '../src/research/capacity-assignment-dual-proof.js';
const model = {
  agentIds: ['a', 'b'],
  capacities: [1, 1],
  taskIds: ['t1', 't2'],
  scores: [
    [5, 4],
    [3, null],
  ],
};
const witness = { assignment: [1, 0], agentPrices: [1, 0], taskPrices: [4, 2] };
test('exact feasible primal and dual equality verify optimal welfare and generate admission report', () => {
  const r = verifyCapacityAssignmentDual(model, witness);
  assert.equal(r.status, 'proven-optimal');
  assert.equal(r.welfareApprox, 7);
  assert.equal(r.upperApprox, 7);
  assert.equal(r.exactGapNumerator, '0');
  assert.deepEqual(r.report?.agents, [
    { agentId: 'a', shadowPrice: 1, saturated: true },
    { agentId: 'b', shadowPrice: 0, saturated: true },
  ]);
  assert.equal(r.report?.dualCertified, true);
  const ext = verifyCapacityAdmissionExtension(model, witness, {
    taskId: 't3',
    scores: [
      { agentId: 'a', score: 1 },
      { agentId: 'b', score: 0 },
    ],
  });
  assert.equal(ext.status, 'proven-zero-incremental-welfare');
  const unresolved = verifyCapacityAdmissionExtension(model, witness, {
    taskId: 't3',
    scores: [{ agentId: 'a', score: 2 }],
  });
  assert.equal(unresolved.status, 'unresolved');
  assert.equal(unresolved.incrementalWelfareUpperNumerator, null);
});
test('feasible gap is not a certificate; suboptimal or malformed primal/dual witnesses rejected', () => {
  const r = verifyCapacityAssignmentDual(model, { ...witness, agentPrices: [2, 0] });
  assert.equal(r.status, 'feasible-gap');
  assert.equal(r.report, null);
  assert.equal(r.upperApprox, 8);
  assert.throws(
    () =>
      verifyCapacityAdmissionExtension(
        model,
        { ...witness, agentPrices: [2, 0] },
        { taskId: 't3', scores: [] },
      ),
    /equality/,
  );
  assert.throws(
    () => verifyCapacityAssignmentDual(model, { ...witness, assignment: [0, 0] }),
    /capacity/,
  );
  assert.throws(
    () => verifyCapacityAssignmentDual(model, { ...witness, assignment: [0, 1] }),
    /forbidden/,
  );
  assert.throws(
    () => verifyCapacityAssignmentDual(model, { ...witness, agentPrices: [0, 0] }),
    /inequality/,
  );
  assert.throws(
    () => verifyCapacityAssignmentDual(model, { ...witness, taskPrices: [4, NaN] }),
    /nonnegative/,
  );
  assert.throws(
    () => verifyCapacityAdmissionExtension(model, witness, { taskId: 't1', scores: [] }),
    /candidate identity/,
  );
});
test('sub-ULP score residual is not hidden by binary64 addition or display', () => {
  const m = { agentIds: ['a'], capacities: [1], taskIds: ['t'], scores: [[1]] };
  assert.throws(
    () =>
      verifyCapacityAssignmentDual(m, {
        assignment: [0],
        agentPrices: [1 - 2 ** -53],
        taskPrices: [2 ** -54],
      }),
    /inequality/,
  );
  const r = verifyCapacityAssignmentDual(m, {
    assignment: [0],
    agentPrices: [1],
    taskPrices: [Number.MIN_VALUE],
  });
  assert.equal(r.upperApprox, 1);
  assert.equal(r.exactGapNumerator, '1');
  assert.equal(r.status, 'feasible-gap');
});
test('empty tasks certify zero-cost released capacity, positive new score cannot be zero-gain certified', () => {
  const m = { agentIds: ['a'], capacities: [1], taskIds: [], scores: [] };
  const w = { assignment: [], agentPrices: [0], taskPrices: [] };
  const r = verifyCapacityAssignmentDual(m, w);
  assert.equal(r.status, 'proven-optimal');
  assert.equal(r.report?.agents[0]?.saturated, false);
  assert.equal(
    verifyCapacityAdmissionExtension(m, w, { taskId: 't', scores: [{ agentId: 'a', score: 3 }] })
      .status,
    'unresolved',
  );
});
