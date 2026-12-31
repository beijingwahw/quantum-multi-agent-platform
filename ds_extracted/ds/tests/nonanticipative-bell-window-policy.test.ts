import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  planNonanticipativeBellWindowPolicy,
  type NonanticipativeBellWindowPolicyRequest,
} from '../src/research/nonanticipative-bell-window-policy.js';
import { verifyNonanticipativeBellWindowPolicy } from '../src/research/nonanticipative-bell-window-policy-replay.js';
import { planProtectedBellPairBackfill } from '../src/research/protected-bell-pair-backfill.js';
const w = (id: string, expiresAt: number) => ({ id, channelId: 'C', availableAt: 0, expiresAt });
const r: NonanticipativeBellWindowPolicyRequest = {
  demands: [
    { id: 'early', channelId: 'C', consumeTick: 0 },
    { id: 'late', channelId: 'C', consumeTick: 2 },
  ],
  scenarios: [
    { id: 'one', windows: [w('A', 3), w('B', 1)] },
    { id: 'two', windows: [w('A', 1), w('B', 3)] },
  ],
  maximumSearchWork: 1000,
  maximumPolicyRows: 10,
};
test('clairvoyant per-scenario matching may be feasible while no nonanticipative common observation policy exists', () => {
  for (const s of r.scenarios)
    assert.ok(
      planProtectedBellPairBackfill({
        windows: s.windows,
        protectedDemands: r.demands,
        backfill: [],
        maximumEdgeChecks: 100,
        maximumMatchingWork: 1000,
      }).certificate?.protectedResult.assignments,
    );
  assert.equal(
    planNonanticipativeBellWindowPolicy(r).status,
    'no-declared-nonanticipative-window-policy',
  );
});
test('safe common first choice and later observed divergence produce independently verified nonanticipative one-use policy', () => {
  const q = {
    ...r,
    scenarios: r.scenarios.map((s) => ({ ...s, windows: [...s.windows, w('C', 1)] })),
  };
  const p = planNonanticipativeBellWindowPolicy(q);
  assert.ok(p.certificate);
  assert.equal(p.certificate.rows[0]!.chosenPairId, 'C');
  assert.deepEqual(
    p.certificate.rows.map((x) => [x.scenarioIds, x.chosenPairId]),
    [
      [['one', 'two'], 'C'],
      [['one'], 'A'],
      [['two'], 'B'],
    ],
  );
  assert.equal(
    verifyNonanticipativeBellWindowPolicy(q, p, 1000).status,
    'verified-declared-nonanticipative-Bell-window-policy',
  );
  const bad = structuredClone(p);
  bad.certificate.rows[0] = { ...bad.certificate.rows[0]!, chosenPairId: 'A' };
  assert.equal(verifyNonanticipativeBellWindowPolicy(q, bad, 1000).status, 'proof-mismatch');
  assert.equal(
    verifyNonanticipativeBellWindowPolicy(q, p, 1).status,
    'independent-nonanticipative-replay-work-withheld',
  );
  assert.equal(
    planNonanticipativeBellWindowPolicy({ ...q, maximumSearchWork: 1 }).status,
    'nonanticipative-Bell-search-work-withheld',
  );
});
