import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyCategoricalShotConfidenceBox } from '../src/research/categorical-shot-confidence-box.js';
const r = {
  modelId: 'branch-population',
  outcomes: ['a', 'b', 'c'],
  shots: Array.from({ length: 12 }, (_, i) => ({
    id: String(i),
    outcomeId: i < 8 ? 'a' : i < 12 ? 'b' : 'c',
  })),
  assumption: 'fixed-iid-categorical-outcome-shots' as const,
  alphaPerEndpoint: { numerator: '1', denominator: '120' },
  maximumFamilyAlpha: { numerator: '1', denominator: '20' },
  gridBits: 8,
  maxIntegerBits: 10000,
  maximumWork: 100000,
};
test('simultaneous exact categorical confidence includes zero-count outcomes and rejects family over-allocation', () => {
  const p = certifyCategoricalShotConfidenceBox(r);
  assert.equal(p.status, 'certified-categorical-shot-confidence-box');
  if (!p.certificate) return;
  assert.deepEqual(
    p.certificate.rows.map((x) => x.count),
    [8, 4, 0],
  );
  assert.equal(p.certificate.box.outcomes[2]?.lowerNumerator, 0);
  assert.ok((p.certificate.box.outcomes[2]?.upperNumerator ?? 0) > 0);
  assert.throws(
    () =>
      certifyCategoricalShotConfidenceBox({
        ...r,
        alphaPerEndpoint: { numerator: '1', denominator: '100' },
      }),
    /family confidence budget/,
  );
  assert.equal(
    certifyCategoricalShotConfidenceBox({ ...r, maximumWork: 1 }).status,
    'categorical-shot-confidence-work-withheld',
  );
});
