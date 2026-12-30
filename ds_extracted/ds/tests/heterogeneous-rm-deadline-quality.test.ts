import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyHeterogeneousRmDeadlineQuality,
  type HeterogeneousRmDeadlineQualityRequest,
} from '../src/research/heterogeneous-rm-deadline-quality.js';
const f = (n: number, d: number) => ({ numerator: String(n), denominator: String(d) });
const r: HeterogeneousRmDeadlineQualityRequest = {
  contextId: 'ideal-rm-cohort',
  factoryInputProfiles: [
    Array.from({ length: 15 }, () => f(0, 1)),
    Array.from({ length: 15 }, (_, i) => (i < 3 ? f(1, 10) : f(0, 1))),
  ],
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
  minimumJointSuccess: f(72, 100),
};
test('heterogeneous ideal RM profiles bind exact acceptance and worst accepted-output error to joint resource admission', () => {
  const e = certifyHeterogeneousRmDeadlineQuality(r);
  assert.equal(e.status, 'declared-deadline-and-quality-admitted');
  assert.deepEqual(e.worstConditionalOutputError, f(1, 730));
  assert.deepEqual(e.conditionalAllConsumedCorrectLower, f(364, 365));
  assert.deepEqual(e.probabilityDeadlinesAndNoConsumedLogicalErrorLower, f(91, 125));
  assert.equal(
    certifyHeterogeneousRmDeadlineQuality({ ...r, minimumJointSuccess: f(729, 1000) }).status,
    'declared-deadline-and-quality-not-admitted',
  );
  const impossible = certifyHeterogeneousRmDeadlineQuality({ ...r, firstAttemptTick: 1 });
  assert.equal(impossible.conditionalAllConsumedCorrectLower, null);
  assert.deepEqual(impossible.probabilityDeadlinesAndNoConsumedLogicalErrorLower, f(0, 1));
  assert.throws(
    () => certifyHeterogeneousRmDeadlineQuality({ ...r, initialStored: 1 }),
    /initial stock/,
  );
});
