import assert from 'node:assert/strict';
import { test } from 'node:test';
import { optimizeCategoricalConfidenceWidthDesign } from '../src/research/categorical-confidence-width-design.js';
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
test('prospective exact width menu selects smallest certified shot count and withholds on work cap', () => {
  const p = optimizeCategoricalConfidenceWidthDesign(r);
  assert.equal(p.status, 'verified-categorical-confidence-width-design');
  if (!p.certificate) return;
  const rows = p.certificate.rows;
  assert.ok(rows[0]!.worstWidthUnits > rows.at(-1)!.worstWidthUnits);
  assert.equal(
    p.certificate.selectedShots,
    rows.find((x) => x.worstWidthUnits <= 180)?.shots ?? null,
  );
  assert.equal(
    optimizeCategoricalConfidenceWidthDesign({ ...r, maximumWork: 1 }).status,
    'categorical-confidence-width-design-withheld',
  );
  assert.equal(
    optimizeCategoricalConfidenceWidthDesign({ ...r, targetWidthUnits: 0 }).status,
    'categorical-confidence-width-target-unproved',
  );
});
