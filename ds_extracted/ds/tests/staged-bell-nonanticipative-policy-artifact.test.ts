import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  compileStagedBellNonanticipativePolicyArtifact,
  type StagedBellNonanticipativePolicyArtifactRequest,
} from '../src/core/qpu/staged-bell-nonanticipative-policy-artifact.js';
import { verifyStagedBellNonanticipativePolicyArtifact } from '../src/core/qpu/staged-bell-nonanticipative-policy-artifact-replay.js';
const source = (a: number, b: number, includeC: boolean) => ({
  communicationQubit: 'channel',
  horizonTicks: 3,
  trace: {
    lanes: 3,
    backgroundSlots: 2,
    finalAdmissionLimit: 1,
    attemptNumerator: 0,
    attemptDenominator: 1,
    decisionTickets: [],
    events: [
      { id: 'A', expiresAt: a },
      { id: 'B', expiresAt: b },
      ...(includeC ? [{ id: 'C', expiresAt: 1 }] : []),
    ].map((pair, lane) => ({ kind: 'arrival' as const, tick: 0, lane, slot: 0, pair })),
    maxWork: 1000,
  },
});
const r: StagedBellNonanticipativePolicyArtifactRequest = {
  model: {
    demands: [
      { id: 'early', channelId: 'channel', consumeTick: 0 },
      { id: 'late', channelId: 'channel', consumeTick: 2 },
    ],
    maximumSearchWork: 10000,
    maximumPolicyRows: 20,
  },
  scenarios: [
    { id: 'one', sources: [source(3, 1, true)] },
    { id: 'two', sources: [source(1, 3, true)] },
  ],
  maximumAggregateSourceWork: 2000,
  maximumIndependentPolicyWork: 10000,
};
test('bind real staged trace-window scenarios to common safe initial observation choice', () => {
  const p = compileStagedBellNonanticipativePolicyArtifact(r);
  assert.ok(p.certificate);
  assert.equal(
    p.certificate.policy.certificate?.rows[0]!.chosenPairId,
    JSON.stringify(['channel', 'C']),
  );
  assert.equal(
    verifyStagedBellNonanticipativePolicyArtifact(r, p).status,
    'verified-staged-nonanticipative-Bell-policy-artifact',
  );
  const bad = structuredClone(p);
  bad.certificate.model.scenarios[0]!.windows[0]!.expiresAt = 9;
  assert.equal(verifyStagedBellNonanticipativePolicyArtifact(r, bad).status, 'proof-mismatch');
  const unsafe = {
    ...r,
    scenarios: [
      { id: 'one', sources: [source(3, 1, false)] },
      { id: 'two', sources: [source(1, 3, false)] },
    ],
  };
  assert.equal(
    compileStagedBellNonanticipativePolicyArtifact(unsafe).status,
    'staged-nonanticipative-policy-proof-withheld',
  );
});
