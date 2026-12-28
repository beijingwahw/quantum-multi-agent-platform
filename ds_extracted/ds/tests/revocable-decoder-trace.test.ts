import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  digestRevocableDecoderRound,
  verifyRevocableDecoderTrace,
  type RevocableDecoderEvent,
  type RevocableDecoderTraceRequest,
} from '../src/research/revocable-decoder-trace.js';
const contextId = 'run',
  modelDigest = 'dem-sha';
const header = (tick: number) => ({ tick, modelDigest });
const a0 = digestRevocableDecoderRound(contextId, modelDigest, 1, [{ variableId: 'a', bit: 0 }]);
const a1 = digestRevocableDecoderRound(contextId, modelDigest, 1, [{ variableId: 'a', bit: 1 }]);
const first: RevocableDecoderEvent = {
  ...header(10),
  kind: 'proposal',
  attempt: 'initial',
  fromRound: 1,
  toRound: 1,
  accepted: true,
  decisions: [{ variableId: 'a', bit: 0 }],
};
const failed: RevocableDecoderEvent = {
  ...header(20),
  kind: 'proposal',
  attempt: 'initial',
  fromRound: 2,
  toRound: 2,
  accepted: false,
  decisions: [{ variableId: 'b', bit: 1 }],
};
const retry: RevocableDecoderEvent = {
  ...header(21),
  kind: 'proposal',
  attempt: 'retry',
  fromRound: 1,
  toRound: 2,
  accepted: true,
  decisions: [
    { variableId: 'a', bit: 1 },
    { variableId: 'b', bit: 1 },
  ],
};
const consume: RevocableDecoderEvent = {
  ...header(22),
  kind: 'consume',
  round: 1,
  consumerId: 'adaptive',
  decisionDigest: a1,
};
const final: RevocableDecoderEvent = {
  ...header(30),
  kind: 'proposal',
  attempt: 'initial',
  fromRound: 3,
  toRound: 3,
  accepted: true,
  decisions: [{ variableId: 'c', bit: 0 }],
};
const seal: RevocableDecoderEvent = { ...header(31), kind: 'seal' };
const fixture: RevocableDecoderTraceRequest = {
  contextId,
  modelDigest,
  roundReadyTicks: [10, 20, 30],
  variables: ['a', 'b', 'c'],
  checks: [
    { id: 'link', round: 1, variableIds: ['a', 'b'], parity: 0 },
    { id: 'next', round: 2, variableIds: ['b'], parity: 1 },
    { id: 'end', round: 3, variableIds: ['c'], parity: 0 },
  ],
  maxCoreRounds: 1,
  maxFeedbackLatencyTicks: 20,
  maxParityTerms: 100,
  events: [first, failed, retry, consume, final, seal],
};
test('reopens only the last tentative round when a retiring check fails and releases revised digest', () => {
  const r = verifyRevocableDecoderTrace(fixture);
  assert.equal(r.status, 'valid-complete');
  assert.equal(r.successfulRevisions, 1);
  assert.equal(r.irrevocableThrough, 3);
  assert.equal(r.roundDigests[0]!.digest, a1);
  assert.equal(r.maxConsumedLatencyTicks, 12);
});
test('rejects applying speculative or stale corrections, false commit acceptance and excess latency', () => {
  const speculative = verifyRevocableDecoderTrace({
    ...fixture,
    events: [first, { ...consume, tick: 11, decisionDigest: a0 }, failed, retry, final, seal],
  });
  assert.equal(speculative.reason, 'feedback-before-irrevocable');
  assert.equal(
    verifyRevocableDecoderTrace({
      ...fixture,
      events: [first, failed, retry, { ...consume, decisionDigest: a0 }, final, seal],
    }).reason,
    'stale-feedback-digest',
  );
  assert.equal(
    verifyRevocableDecoderTrace({
      ...fixture,
      events: [first, { ...failed, accepted: true }, retry, final, seal],
    }).reason,
    'retiring-check-disagrees-with-commit',
  );
  assert.equal(
    verifyRevocableDecoderTrace({ ...fixture, maxFeedbackLatencyTicks: 5 }).reason,
    'feedback-deadline',
  );
  assert.equal(
    verifyRevocableDecoderTrace({ ...fixture, maxParityTerms: 1 }).reason,
    'audit-budget-exceeded',
  );
});
test('a failed single retry is recorded as unsolved; a second retry or premature seal is invalid', () => {
  const retryFail: RevocableDecoderEvent = {
    ...retry,
    accepted: false,
    decisions: [
      { variableId: 'a', bit: 0 },
      { variableId: 'b', bit: 1 },
    ],
  };
  const abort: RevocableDecoderEvent = { ...header(22), kind: 'abort' };
  assert.equal(
    verifyRevocableDecoderTrace({ ...fixture, events: [first, failed, retryFail, abort] }).status,
    'valid-unsolved',
  );
  assert.equal(
    verifyRevocableDecoderTrace({
      ...fixture,
      events: [first, failed, retryFail, { ...retry, tick: 22 }, final, seal],
    }).reason,
    'invalid-proposal-range',
  );
  assert.equal(
    verifyRevocableDecoderTrace({ ...fixture, events: [first, { ...seal, tick: 11 }] }).reason,
    'incomplete-final-seal',
  );
});
