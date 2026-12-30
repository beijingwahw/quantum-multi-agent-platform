import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  evaluateExactRmFifoJointQuality,
  type ExactRmFifoJointQualityRequest,
} from '../src/research/exact-rm-fifo-joint-quality.js';
const f = (n: number, d: number) => ({ numerator: String(n), denominator: String(d) });
const clean = Array.from({ length: 15 }, () => f(0, 1)),
  triple = Array.from({ length: 15 }, (_, i) => (i < 3 ? f(1, 10) : f(0, 1)));
const r: ExactRmFifoJointQualityRequest = {
  contextId: 'exact-quality',
  factoryInputProfiles: [clean, triple],
  firstAttemptTick: 0,
  periodTicks: 1,
  bufferCapacity: 0,
  initialStored: 0,
  demands: [{ id: 'both', releaseTick: 0, deadlineTick: 0, states: 2 }],
  minimumSuccessNumerator: 7,
  minimumSuccessDenominator: 10,
  maxIntegerBits: 256,
  maxDpStates: 100,
  maxTransitions: 1000,
  minimumJointSuccess: f(729, 1000),
  maxJointStates: 100,
  maxJointTransitions: 1000,
};
test('exact labeled FIFO joint model tightens conservative RM deadline/quality bound and retains declared simultaneous order', () => {
  const e = evaluateExactRmFifoJointQuality(r);
  assert.equal(e.status, 'exact-joint-census');
  assert.equal(e.proof?.eligible, true);
  assert.deepEqual(e.proof?.probabilityDeadlinesAndNoConsumedLogicalError, f(729, 1000));
  assert.deepEqual(e.proof?.conservativeLower, f(91, 125));
  const single = { ...r, demands: [{ id: 'one', releaseTick: 0, deadlineTick: 0, states: 1 }] };
  assert.deepEqual(
    evaluateExactRmFifoJointQuality(single).proof?.probabilityDeadlinesAndNoConsumedLogicalError,
    f(1, 1),
  );
  assert.deepEqual(
    evaluateExactRmFifoJointQuality({ ...single, factoryInputProfiles: [triple, clean] }).proof
      ?.probabilityDeadlinesAndNoConsumedLogicalError,
    f(999, 1000),
  );
  assert.equal(
    evaluateExactRmFifoJointQuality({ ...r, maxJointTransitions: 1 }).status,
    'joint-census-budget-exhausted',
  );
});
