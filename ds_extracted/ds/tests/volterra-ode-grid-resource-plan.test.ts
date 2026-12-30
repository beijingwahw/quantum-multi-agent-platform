import assert from 'node:assert/strict';
import { test } from 'node:test';
import { planVolterraOdeGridResources } from '../src/research/volterra-ode-grid-resource-plan.js';
const f = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
test('Eq54 exact rational threshold rounds up to a power of two without hiding resource cap', () => {
  const r = {
      totalTime: f(1),
      matrixNormUpper: f(1),
      totalVariationUpper: f(0),
      propagatorNormUpper: f(1),
      solutionNormUpper: f(1),
      terminalNormLower: f(1),
      epsilon: f(1, 10),
      maxSampleCount: '500',
      maxIntegerBits: 128,
    },
    p = planVolterraOdeGridResources(r);
  assert.equal(p.certificate?.segments, '7');
  assert.deepEqual(p.certificate?.minimumSamplesPerSegment, { numerator: '320', denominator: '7' });
  assert.equal(p.certificate?.samplesPerSegment, '64');
  assert.equal(p.certificate?.sampleCount, '448');
  assert.equal(p.certificate?.sampleIndexBits, 9);
  assert.equal(
    planVolterraOdeGridResources({ ...r, maxSampleCount: '447' }).status,
    'certified-Volterra-grid-resource-cap-exceeded',
  );
});
