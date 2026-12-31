import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyHunterJointShotConfidence } from '../src/research/hunter-joint-shot-confidence.js';
import { verifyHunterJointShotConfidence } from '../src/research/hunter-joint-shot-confidence-replay.js';
const f = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
test('joint sampled perfectly correlated events yield a strictly tighter simultaneous Hunter confidence limit', () => {
  const r = {
    modelId: 'declared',
    eventIds: ['A', 'B', 'C'],
    shots: Array.from({ length: 1000 }, (_, i) => ({
      id: String(i),
      occurredEventIds: i < 100 ? ['A', 'B', 'C'] : [],
    })),
    selectedPairs: [
      { firstEventId: 'A', secondEventId: 'B' },
      { firstEventId: 'B', secondEventId: 'C' },
    ],
    alphaPerEndpoint: f(1, 100),
    maximumFamilyAlpha: f(1, 20),
    gridBits: 12,
    targetRiskUpperUnits: 1000,
    maxIntegerBits: 20000,
    maximumWork: 1000000,
    assumption: 'fixed-iid-joint-event-outcome-shots' as const,
  };
  const p = certifyHunterJointShotConfidence(r);
  assert.ok(p.certificate);
  assert.ok(p.certificate.hunterUpperUnits < p.certificate.booleUpperUnits);
  assert.deepEqual(p.certificate.simultaneousConfidenceLower, f(19, 20));
  assert.equal(
    verifyHunterJointShotConfidence(r, p).status,
    'verified-conditional-Hunter-joint-shot-confidence',
  );
  assert.equal(
    verifyHunterJointShotConfidence(r, {
      ...p,
      certificate: { ...p.certificate, hunterUpperUnits: 0 },
    }).status,
    'proof-mismatch',
  );
});
