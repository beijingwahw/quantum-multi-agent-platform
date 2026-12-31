import assert from 'node:assert/strict';
import { test } from 'node:test';
import { freezeDecoderAuditMarker } from '../src/research/frozen-decoder-audit-marker.js';
import type {
  DecoderAuditModel,
  DecoderAuditPlan,
} from '../src/research/decoder-found-mass-audit.js';
const f = (p: number, q: number) => ({ numerator: String(p), denominator: String(q) });
const model: DecoderAuditModel = {
  contextId: 'leakage-control',
  syndromeBits: 0,
  maxRationalBits: 128,
  groups: [
    {
      id: 'exclusive',
      outcomes: [
        { id: 'A1', probability: f(2, 5), syndrome: '', logical: 0 },
        { id: 'A2', probability: f(2, 5), syndrome: '', logical: 0 },
        { id: 'B', probability: f(1, 5), syndrome: '', logical: 1 },
      ],
    },
  ],
};
test('fault-blind frozen found set marks 1/5, not the leaked 2/5, and caller mutation cannot change membership', () => {
  const found = [['A1'], ['B']];
  const plans: DecoderAuditPlan[] = [{ syndrome: '', prediction: 1, foundConfigurations: found }];
  const audit = freezeDecoderAuditMarker(model, plans, 10);
  // The candidate set must be decided without the true fault. Deliberate
  // mutation after freeze cannot transform the not-found A2 into a mark.
  found[0] = ['A2'];
  let mass = 0;
  for (const [id, weight] of [
    ['A1', 2],
    ['A2', 2],
    ['B', 1],
  ] as const)
    for (const j of [1, 2]) {
      const result = audit.mark({ configuration: [id], prediction: 1, ticket: f(j, 2) });
      if (result.marked) mass += weight;
      assert.equal(result.planDigest, audit.artifact.planDigest);
      if (id === 'A2') assert.equal(result.found, false);
      if (id === 'B') assert.equal(result.failure, false);
    }
  // over 5*2 elementary outcomes, marked mass=2/10=1/5.
  assert.equal(mass, 2);
  assert.deepEqual(audit.artifact.optimalLogicalFailureLowerBound, f(1, 5));
  assert.throws(
    () => audit.mark({ configuration: ['A1'], prediction: 0, ticket: f(1, 2) }),
    /contradicts/,
  );
  assert.throws(
    () => audit.mark({ configuration: ['A1'], prediction: 1, ticket: f(0, 2) }),
    /ticket/,
  );
  assert.throws(
    () => audit.mark({ configuration: ['unknown'], prediction: 1, ticket: f(1, 2) }),
    /unknown/,
  );
});
test('discrete tickets round marking down, and unsearched syndromes produce no marks', () => {
  const audit = freezeDecoderAuditMarker(
    model,
    [{ syndrome: '', prediction: 1, foundConfigurations: [['A1'], ['B']] }],
    10,
  );
  const marks = [1, 2, 3].filter(
    (j) => audit.mark({ configuration: ['A1'], prediction: 1, ticket: f(j, 3) }).marked,
  );
  assert.deepEqual(marks, [1]); // 1/3 <= continuous 1/2
  const empty = freezeDecoderAuditMarker(model, [], 0);
  assert.equal(empty.mark({ configuration: ['A1'], prediction: 1, ticket: f(1, 3) }).marked, false);
});
