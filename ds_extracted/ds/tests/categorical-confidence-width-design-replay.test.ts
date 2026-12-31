import assert from 'node:assert/strict';
import { test } from 'node:test';
import { optimizeCategoricalConfidenceWidthDesign } from '../src/research/categorical-confidence-width-design.js';
import { verifyCategoricalConfidenceWidthDesign } from '../src/research/categorical-confidence-width-design-replay.js';
const r = {
  outcomeCount: 3,
  candidateShotCounts: [4, 8, 16, 32],
  alphaPerEndpoint: { numerator: '1', denominator: '30' },
  maximumFamilyAlpha: { numerator: '1', denominator: '5' },
  gridBits: 8,
  maxIntegerBits: 10000,
  maximumWork: 100000,
  targetWidthUnits: 180,
};
test('independent prospective exact width census verifies all counts and rejects altered worst width', () => {
  const p = optimizeCategoricalConfidenceWidthDesign(r);
  assert.equal(
    verifyCategoricalConfidenceWidthDesign(r, p, 100000).status,
    'verified-categorical-confidence-width-design-replay',
  );
  assert.equal(
    verifyCategoricalConfidenceWidthDesign(r, p, 1).status,
    'independent-categorical-width-design-term-cap-withheld',
  );
  if (!p.certificate) return;
  const c = p.certificate;
  assert.equal(
    verifyCategoricalConfidenceWidthDesign(
      r,
      {
        ...p,
        certificate: {
          ...c,
          rows: c.rows.map((x, i) => (i === 0 ? { ...x, worstWidthUnits: 0 } : x)),
        },
      },
      100000,
    ).status,
    'proof-mismatch',
  );
});
