import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyHunterJointShotConfidenceProfileMenu } from '../src/research/hunter-joint-shot-confidence-profile-menu.js';
import { verifyHunterJointShotConfidenceProfileMenu } from '../src/research/hunter-joint-shot-confidence-profile-menu-replay.js';
const f = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
test('shared profile family confidence accounts for all compared endpoints before selecting strongest risk', () => {
  const base = {
    modelId: 'declared',
    eventIds: ['A', 'B', 'C'],
    shots: Array.from({ length: 1000 }, (_, i) => ({
      id: String(i),
      occurredEventIds: i < 100 ? ['A', 'B', 'C'] : [],
    })),
    gridBits: 12,
    targetRiskUpperUnits: 1000,
    maxIntegerBits: 20000,
    maximumWork: 1000000,
    assumption: 'fixed-iid-joint-event-outcome-shots' as const,
  };
  const r = {
    base,
    profiles: [
      { id: 'Boole', selectedPairs: [], alphaPerEndpoint: f(1, 100) },
      {
        id: 'tree',
        selectedPairs: [
          { firstEventId: 'A', secondEventId: 'B' },
          { firstEventId: 'B', secondEventId: 'C' },
        ],
        alphaPerEndpoint: f(1, 100),
      },
    ],
    maximumMenuAlpha: f(2, 25),
    maximumProfiles: 2,
    maximumAggregateWork: 2000000,
  };
  const p = certifyHunterJointShotConfidenceProfileMenu(r);
  assert.ok(p.certificate);
  assert.equal(p.certificate.selectedProfileId, 'tree');
  assert.deepEqual(p.certificate.simultaneousMenuConfidenceLower, f(23, 25));
  assert.equal(
    verifyHunterJointShotConfidenceProfileMenu(r, p).status,
    'verified-Hunter-joint-shot-profile-menu',
  );
  assert.throws(
    () => certifyHunterJointShotConfidenceProfileMenu({ ...r, maximumMenuAlpha: f(1, 20) }),
    /allocations exceed/,
  );
});
