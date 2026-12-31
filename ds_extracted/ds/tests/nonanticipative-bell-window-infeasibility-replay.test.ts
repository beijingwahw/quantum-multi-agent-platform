import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  planNonanticipativeBellWindowPolicy,
  type NonanticipativeBellWindowPolicyRequest,
} from '../src/research/nonanticipative-bell-window-policy.js';
import { verifyNonanticipativeBellWindowInfeasibility } from '../src/research/nonanticipative-bell-window-infeasibility-replay.js';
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
test('independent forward complete joint state exploration proves clairvoyant-only scenario matching infeasible', () => {
  const p = planNonanticipativeBellWindowPolicy(r),
    budget = { maximumFrontierStates: 100, maximumWork: 1000 };
  const e = verifyNonanticipativeBellWindowInfeasibility(r, p, budget);
  assert.equal(e.status, 'independently-verified-no-nonanticipative-window-policy');
  assert.deepEqual(e.certificate?.frontierPopulations, [1, 2, 0]);
  assert.equal(e.certificate?.firstEmptyDemandId, 'late');
  assert.equal(
    verifyNonanticipativeBellWindowInfeasibility(r, p, { ...budget, maximumFrontierStates: 1 })
      .status,
    'independent-infeasibility-budget-withheld',
  );
  const q = {
    ...r,
    scenarios: r.scenarios.map((s) => ({ ...s, windows: [...s.windows, w('C', 1)] })),
  };
  assert.equal(verifyNonanticipativeBellWindowInfeasibility(q, p, budget).status, 'proof-mismatch');
});
