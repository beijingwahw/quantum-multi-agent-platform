import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyEventUnionDualMenu } from '../src/research/event-union-dual-menu.js';
import { verifyEventUnionDualMenu } from '../src/research/event-union-dual-menu-replay.js';
const f = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
test('pointwise dual replay accepts tree majorizer and rejects subtracting cyclic pair credits', () => {
  const request = {
    modelId: 'declared',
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
  const tree = {
    id: 'tree',
    constant: f(0),
    marginalMultipliers: ['A', 'B', 'C'].map((eventId) => ({ eventId, weight: f(1) })),
    pairMultipliers: [
      { firstEventId: 'A', secondEventId: 'B', weight: f(1) },
      { firstEventId: 'B', secondEventId: 'C', weight: f(1) },
    ],
  };
  const r = {
    evidence: { kind: 'exact-declared-population' as const, request },
    candidates: [
      tree,
      {
        ...tree,
        id: 'invalid-cycle',
        pairMultipliers: [
          ...tree.pairMultipliers,
          { firstEventId: 'A', secondEventId: 'C', weight: f(1) },
        ],
      },
    ],
    maximumPatterns: 8,
    maximumWork: 1000,
    maxRationalBits: 128,
  };
  const p = certifyEventUnionDualMenu(r);
  assert.ok(p.certificate);
  assert.deepEqual(p.certificate.strongestCertifiedUpperBound, f(1, 50));
  assert.equal(p.certificate.rows[0]?.valid, true);
  assert.equal(p.certificate.rows[1]?.violatingPattern, 7);
  assert.equal(verifyEventUnionDualMenu(r, p).status, 'verified-finite-event-union-dual-menu');
});
