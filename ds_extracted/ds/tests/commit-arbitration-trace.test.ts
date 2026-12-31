import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  digestCommitArbitrationPolicy,
  digestCommitSyndromeRecords,
  digestCommitEstimate,
  verifyCommitArbitrationTrace,
  type CommitArbitrationPolicy,
  type CommitArbitrationEvent,
  type CommitArbitrationRequest,
} from '../src/research/commit-arbitration-trace.js';
const policy: CommitArbitrationPolicy = {
  policyId: 'fixed-arbitration',
  modelDigest: 'device-model',
  fastDecoderId: 'fast-v1',
  slowDecoderId: 'slow-v1',
  allowFastFallback: true,
  deadlineBehavior: 'fail-closed',
  timingOrigin: 'final-readout-start',
  dependentActionEndpoint: 'basis-selector',
  tickUnit: 'cycle',
  deadlineTicks: 5,
};
const base: CommitArbitrationRequest = {
  executionId: 'run-1',
  decisionId: 'commit-1',
  originTick: 10,
  policy,
  requiredRecords: [
    { id: 'b', readyTick: 12, contentDigest: 'second' },
    { id: 'a', readyTick: 11, contentDigest: 'first' },
  ],
  events: [],
};
function estimate(path: 'fast' | 'slow', tick: number, bit: 0 | 1, revision = 1, r = base) {
  return {
    kind: 'estimate' as const,
    path,
    tick,
    bit,
    revision,
    decoderId: path === 'fast' ? r.policy.fastDecoderId : r.policy.slowDecoderId,
    syndromeDigest: digestCommitSyndromeRecords(r.requiredRecords),
    policyDigest: digestCommitArbitrationPolicy(r.policy),
  };
}
function dispatch(e: ReturnType<typeof estimate>, tick: number, r = base) {
  return {
    kind: 'dispatch' as const,
    tick,
    dispatchedBit: e.bit,
    selectedEstimateDigest: digestCommitEstimate(r.executionId, r.decisionId, e),
  };
}
test('same-tick event order freezes actual action; later slow disagreement is diagnostic only', () => {
  const fast = estimate('fast', 12, 0),
    slow = estimate('slow', 15, 1);
  const trace = verifyCommitArbitrationTrace({ ...base, events: [fast, dispatch(fast, 15), slow] });
  assert.equal(trace.status, 'committed-on-time');
  assert.equal(trace.selectedPath, 'fast');
  assert.equal(trace.selectedBit, 0);
  assert.equal(trace.postCommitDisagreements, 1);
  assert.equal(trace.deadlineMiss, false);
  assert.throws(
    () => verifyCommitArbitrationTrace({ ...base, events: [fast, slow, dispatch(fast, 15)] }),
    /selection policy/,
  );
  const slowTrace = verifyCommitArbitrationTrace({
    ...base,
    events: [fast, slow, dispatch(slow, 15)],
  });
  assert.equal(slowTrace.selectedPath, 'slow');
  assert.equal(slowTrace.postCommitDisagreements, 0);
  assert.throws(
    () =>
      verifyCommitArbitrationTrace({
        ...base,
        events: [fast, dispatch(fast, 14), slow, dispatch(slow, 15)],
      }),
    /already terminal/,
  );
});
test('invalid provenance, not-ready syndrome and stale estimate revision are refused', () => {
  const fast = estimate('fast', 12, 0),
    refined = estimate('fast', 13, 1, 2);
  const actual = verifyCommitArbitrationTrace({
    ...base,
    events: [fast, refined, dispatch(refined, 14)],
  });
  assert.equal(actual.revisions, 1);
  assert.throws(
    () => verifyCommitArbitrationTrace({ ...base, events: [estimate('fast', 11, 0)] }),
    /causality/,
  );
  assert.throws(
    () =>
      verifyCommitArbitrationTrace({ ...base, events: [{ ...fast, syndromeDigest: 'foreign' }] }),
    /identity/,
  );
  assert.throws(
    () => verifyCommitArbitrationTrace({ ...base, events: [{ ...fast, decoderId: 'other' }] }),
    /identity/,
  );
  assert.throws(() => verifyCommitArbitrationTrace({ ...base, events: [refined] }), /revision/);
  assert.throws(
    () => verifyCommitArbitrationTrace({ ...base, events: [fast, refined, dispatch(fast, 14)] }),
    /selection policy/,
  );
  assert.throws(
    () =>
      verifyCommitArbitrationTrace({
        ...base,
        executionId: 'foreign-run',
        events: [fast, dispatch(fast, 14)],
      }),
    /selection policy/,
  );
});
test('missing and aborted decisions are misses; fast policy and deadline behavior are frozen', () => {
  const noFast = { ...base, policy: { ...policy, allowFastFallback: false } };
  const fast = estimate('fast', 12, 0, 1, noFast);
  assert.throws(
    () => verifyCommitArbitrationTrace({ ...noFast, events: [fast, dispatch(fast, 15, noFast)] }),
    /selection policy/,
  );
  for (const events of [[], [fast], [fast, { kind: 'abort' as const, tick: 15 }]]) {
    const r = verifyCommitArbitrationTrace({ ...noFast, events });
    assert.equal(r.deadlineMiss, true);
    assert.equal(r.timing.actionTick, null);
  }
  const late = {
    ...base,
    policy: { ...policy, deadlineBehavior: 'allow-late-with-miss' as const },
  };
  const slow = estimate('slow', 16, 1, 1, late);
  const r = verifyCommitArbitrationTrace({ ...late, events: [slow, dispatch(slow, 16, late)] });
  assert.equal(r.status, 'committed-late');
  assert.equal(r.latencyTicks, 6);
  const strict = estimate('slow', 16, 1);
  assert.throws(
    () => verifyCommitArbitrationTrace({ ...base, events: [strict, dispatch(strict, 16)] }),
    /Late physical action/,
  );
});
test('record digest is order-invariant but binds readiness and content; policy binds timing endpoint', () => {
  assert.equal(
    digestCommitSyndromeRecords(base.requiredRecords),
    digestCommitSyndromeRecords([...base.requiredRecords].reverse()),
  );
  assert.notEqual(
    digestCommitSyndromeRecords(base.requiredRecords),
    digestCommitSyndromeRecords([
      { ...base.requiredRecords[0]!, readyTick: 13 },
      base.requiredRecords[1]!,
    ]),
  );
  assert.throws(
    () => digestCommitSyndromeRecords([base.requiredRecords[0]!, base.requiredRecords[0]!]),
    /syndrome/,
  );
  assert.notEqual(
    digestCommitArbitrationPolicy(policy),
    digestCommitArbitrationPolicy({ ...policy, dependentActionEndpoint: 'other' }),
  );
});
test('36 timing-policy combinations agree with independent causal selection oracle', () => {
  let checked = 0;
  for (const fastTick of [12, 13, 14])
    for (const slowTick of [12, 14, 16])
      for (const actionTick of [13, 15])
        for (const fastAllowed of [false, true]) {
          const r = { ...base, policy: { ...policy, allowFastFallback: fastAllowed } };
          const fast = estimate('fast', fastTick, 0, 1, r),
            slow = estimate('slow', slowTick, 1, 1, r);
          const prior = [fast, slow]
            .filter((e) => e.tick <= actionTick)
            .sort((a, b) => a.tick - b.tick);
          const later = [fast, slow]
            .filter((e) => e.tick > actionTick)
            .sort((a, b) => a.tick - b.tick);
          const expected =
            slowTick <= actionTick ? slow : fastAllowed && fastTick <= actionTick ? fast : null;
          const events: CommitArbitrationEvent[] = [
            ...prior,
            expected ? dispatch(expected, actionTick, r) : { kind: 'abort', tick: actionTick },
            ...later,
          ];
          const report = verifyCommitArbitrationTrace({ ...r, events });
          assert.equal(report.selectedPath, expected?.path ?? null);
          assert.equal(report.deadlineMiss, expected === null);
          checked++;
        }
  assert.equal(checked, 36);
});
