import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitOnlineBellInitialAction } from '../src/research/online-bell-initial-rollout.js';
import {
  replayOnlineBellDispatch,
  type OnlineBellModel,
  type OnlineBellOperation,
  type BellGenerationTapeEntry,
} from '../src/research/online-entanglement-dispatch.js';
function op(
  id: string,
  durationTicks: number,
  predecessors: readonly string[] = [],
  sets?: ReadonlyArray<readonly string[]>,
): OnlineBellOperation {
  return {
    id,
    durationTicks,
    predecessors,
    resources: [id],
    nominalStartTicks: 0,
    ...(sets === undefined ? {} : { bell: { permittedLinkSets: sets } }),
  };
}
const model: OnlineBellModel = {
  operations: [
    op('A', 1, [], [['l1']]),
    op('B', 1, [], [['l1', 'l2']]),
    op('C', 10, [], [['l2']]),
    op('tailA', 20, ['A']),
    op('tailB', 25, ['B']),
    op('tailC', 20, ['C']),
  ],
  links: ['l1', 'l2'],
  expiryTicks: 50,
  meanGenerationTicks: 2,
  lookaheadTicks: 10,
  maxCandidates: 9,
};
const tape = (b: number): BellGenerationTapeEntry[] => [
  { operationId: 'A', linkId: 'l1', generationDurations: [8] },
  { operationId: 'B', linkId: 'l1', generationDurations: [b] },
  { operationId: 'B', linkId: 'l2', generationDurations: [1] },
  { operationId: 'C', linkId: 'l2', generationDurations: [1] },
];
test('force only a causally offered first action while preserving the same priority policy and tape thereafter', () => {
  const original = replayOnlineBellDispatch(model, tape(1), 'critical-minus-holding'),
    forced = replayOnlineBellDispatch(model, tape(1), 'critical-minus-holding', 1000, 100000, 'A');
  assert.equal(original.decisions[0]?.selectedOperationId, 'B');
  assert.equal(forced.decisions[0]?.selectedOperationId, 'A');
  assert.equal(original.tapeDigest, forced.tapeDigest);
  assert.equal(forced.overrideApplied, true);
  assert.equal(original.overrideApplied, false);
  assert.equal(original.makespanTicks, 42);
  assert.equal(forced.makespanTicks, 38);
  assert.throws(
    () => replayOnlineBellDispatch(model, tape(1), 'critical-minus-holding', 1000, 100000, 'C'),
    /not causally offered/,
  );
});
test('fit selects one fixed action; held-out negative result cannot retroactively choose a different action', () => {
  const fit = [{ scenarioId: 'fit', tape: tape(1) }],
    holdout = [{ scenarioId: 'held', tape: tape(20) }];
  const r = fitOnlineBellInitialAction(model, fit, holdout);
  assert.equal(r.selectedAction, 'A');
  assert.deepEqual(
    r.candidateFit.map((x) => [x.action, x.totalMakespanTicks]),
    [
      ['A', 38],
      ['B', 42],
    ],
  );
  assert.equal(r.matchedHoldout[0]?.selected.makespanTicks, 55);
  assert.equal(r.matchedHoldout[0]?.reference.makespanTicks, 50);
  assert.equal(r.holdoutMeanReferenceMinusSelectedTicks, -5);
  assert.equal(r.confidenceClaimAllowed, false);
  assert.throws(
    () => fitOnlineBellInitialAction(model, fit, [{ scenarioId: 'different', tape: tape(1) }]),
    /overlap/,
  );
  assert.throws(
    () => fitOnlineBellInitialAction(model, fit, [{ scenarioId: 'fit', tape: tape(20) }]),
    /identity/,
  );
});
test('incomplete fit blocks ranking and incomplete held-out replay blocks mean', () => {
  const r = fitOnlineBellInitialAction(
    model,
    [{ scenarioId: 'fit', tape: [] }],
    [{ scenarioId: 'held', tape: tape(20) }],
  );
  assert.equal(r.selectedAction, null);
  assert.deepEqual(r.matchedHoldout, []);
  assert.equal(r.holdoutMeanReferenceMinusSelectedTicks, null);
  const h = fitOnlineBellInitialAction(
    model,
    [{ scenarioId: 'fit', tape: tape(1) }],
    [{ scenarioId: 'held', tape: [] }],
  );
  assert.equal(h.selectedAction, 'A');
  assert.equal(h.matchedHoldout[0]?.selected.status, 'tape-exhausted');
  assert.equal(h.holdoutMeanReferenceMinusSelectedTicks, null);
});
