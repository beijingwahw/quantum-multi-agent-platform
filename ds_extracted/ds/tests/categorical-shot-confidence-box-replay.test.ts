import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyCategoricalShotConfidenceBox } from '../src/research/categorical-shot-confidence-box.js';
import { verifyCategoricalShotConfidenceBox } from '../src/research/categorical-shot-confidence-box-replay.js';
const r = {
  modelId: 'branch-population',
  outcomes: ['a', 'b', 'c'],
  shots: Array.from({ length: 12 }, (_, i) => ({ id: String(i), outcomeId: i < 8 ? 'a' : 'b' })),
  assumption: 'fixed-iid-categorical-outcome-shots' as const,
  alphaPerEndpoint: { numerator: '1', denominator: '120' },
  maximumFamilyAlpha: { numerator: '1', denominator: '20' },
  gridBits: 8,
  maxIntegerBits: 10000,
  maximumWork: 100000,
};
test('independent direct binomial sums authenticate all endpoints including unobserved categories', () => {
  const p = certifyCategoricalShotConfidenceBox(r);
  assert.equal(
    verifyCategoricalShotConfidenceBox(r, p, 1000).status,
    'verified-categorical-shot-confidence-box',
  );
  assert.equal(
    verifyCategoricalShotConfidenceBox(r, p, 1).status,
    'independent-categorical-shot-confidence-term-cap-withheld',
  );
  if (!p.certificate) return;
  const c = p.certificate;
  assert.equal(
    verifyCategoricalShotConfidenceBox(
      r,
      {
        ...p,
        certificate: {
          ...c,
          rows: c.rows.map((x, i) =>
            i === 0 ? { ...x, lowerNumerator: x.lowerNumerator + 1 } : x,
          ),
        },
      },
      1000,
    ).status,
    'proof-mismatch',
  );
  const changed = { ...r, shots: r.shots.map((x, i) => (i === 0 ? { ...x, outcomeId: 'c' } : x)) };
  assert.equal(verifyCategoricalShotConfidenceBox(changed, p, 1000).status, 'proof-mismatch');
});
