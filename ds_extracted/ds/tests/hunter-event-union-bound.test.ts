import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyHunterEventUnionBound } from '../src/research/hunter-event-union-bound.js';
import { verifyHunterEventUnionBound } from '../src/research/hunter-event-union-bound-replay.js';
test('exact joint event population tree improves Boole 3% to 2% without independence', () => {
  const r = {
    modelId: 'fixed-route',
    denominator: 1000,
    events: ['A', 'B', 'C'].map((id) => ({ id, marginalUpperUnits: 10 })),
    jointPopulation: [
      { id: 'A', massUnits: 4, occurredEventIds: ['A'] },
      { id: 'C', massUnits: 6, occurredEventIds: ['C'] },
      { id: 'AB', massUnits: 6, occurredEventIds: ['A', 'B'] },
      { id: 'BC', massUnits: 4, occurredEventIds: ['B', 'C'] },
      { id: 'none', massUnits: 980, occurredEventIds: [] },
    ],
    pairLowerBounds: [
      { firstEventId: 'A', secondEventId: 'B', lowerUnits: 6 },
      { firstEventId: 'B', secondEventId: 'C', lowerUnits: 4 },
    ],
    targetRiskUpperUnits: 25,
    maximumWork: 1000,
  };
  const p = certifyHunterEventUnionBound(r);
  assert.ok(p.certificate);
  assert.equal(p.certificate.booleUpperUnits, 30);
  assert.equal(p.certificate.hunterUpperUnits, 20);
  assert.equal(p.certificate.jointPopulationUnionUnits, 20);
  assert.equal(p.certificate.targetEstablished, true);
  assert.equal(verifyHunterEventUnionBound(r, p).status, 'verified-Hunter-event-union-upper-bound');
  const noPairs = certifyHunterEventUnionBound({ ...r, pairLowerBounds: [] });
  assert.equal(noPairs.certificate?.hunterUpperUnits, 30);
  assert.equal(noPairs.certificate?.targetEstablished, false);
  assert.equal(
    certifyHunterEventUnionBound({
      modelId: r.modelId,
      denominator: r.denominator,
      events: r.events,
      pairLowerBounds: r.pairLowerBounds,
      targetRiskUpperUnits: r.targetRiskUpperUnits,
      maximumWork: r.maximumWork,
    }).status,
    'Hunter-joint-intersection-evidence-withheld',
  );
  assert.equal(
    verifyHunterEventUnionBound(r, {
      ...p,
      certificate: {
        ...p.certificate,
        tree: [
          ...p.certificate.tree,
          { firstEventId: 'A', secondEventId: 'C', intersectionLowerUnits: 0 },
        ],
      },
    }).status,
    'proof-mismatch',
  );
});
