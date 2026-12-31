import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  planProtectedBellPairBackfill,
  type ProtectedBellPairBackfillRequest,
} from '../src/research/protected-bell-pair-backfill.js';
import { verifyProtectedBellPairBackfill } from '../src/research/protected-bell-pair-backfill-replay.js';
test('protected fixed-time pair matching augments original assignment and refuses lower use of already protected perishable identities', () => {
  const r: ProtectedBellPairBackfillRequest = {
    windows: [
      { id: 'late-pair', channelId: 'C', availableAt: 0, expiresAt: 10 },
      { id: 'early-pair', channelId: 'C', availableAt: 0, expiresAt: 5 },
      { id: 'other', channelId: 'D', availableAt: 0, expiresAt: 5 },
    ],
    protectedDemands: [
      { id: 'H1', channelId: 'C', consumeTick: 4 },
      { id: 'H2', channelId: 'C', consumeTick: 7 },
    ],
    backfill: [
      { id: 'L1', demands: [{ id: 'low-c', channelId: 'C', consumeTick: 3 }] },
      { id: 'L2', demands: [{ id: 'low-d', channelId: 'D', consumeTick: 3 }] },
    ],
    maximumEdgeChecks: 1000,
    maximumMatchingWork: 10000,
  };
  const e = planProtectedBellPairBackfill(r);
  assert.deepEqual(e.certificate?.protectedResult.assignments, [
    { demandId: 'H1', pairId: 'early-pair' },
    { demandId: 'H2', pairId: 'late-pair' },
  ]);
  assert.deepEqual(e.certificate?.acceptedBackfillIds, ['L2']);
  assert.deepEqual(e.certificate?.rows[0]?.deficiency, {
    demandIds: ['low-c'],
    neighborPairIds: [],
  });
  assert.equal(
    verifyProtectedBellPairBackfill(r, e).status,
    'verified-protected-Bell-pair-backfill',
  );
  const blocked = { ...r, windows: r.windows.filter((x) => x.id !== 'early-pair') },
    d = planProtectedBellPairBackfill(blocked);
  assert.equal(d.certificate?.protectedResult.assignments, null);
  assert.deepEqual(d.certificate?.acceptedBackfillIds, []);
  assert.equal(
    verifyProtectedBellPairBackfill(blocked, d).status,
    'verified-protected-Bell-pair-backfill',
  );
  assert.equal(planProtectedBellPairBackfill({ ...r, maximumEdgeChecks: 1 }).certificate, null);
  assert.ok(e.certificate);
  const forged = {
    ...e,
    certificate: {
      ...e.certificate,
      protectedResult: {
        assignments: [
          { demandId: 'H1', pairId: 'late-pair' },
          { demandId: 'H2', pairId: 'late-pair' },
        ],
        deficiency: null,
      },
    },
  };
  assert.equal(verifyProtectedBellPairBackfill(r, forged).status, 'proof-mismatch');
});
