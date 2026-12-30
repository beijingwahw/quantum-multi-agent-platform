import assert from 'node:assert/strict';
import { test } from 'node:test';
import { planVolterraOdeGridResources } from '../src/research/volterra-ode-grid-resource-plan.js';
import { verifyVolterraOdeGridResources } from '../src/research/volterra-ode-grid-resource-plan-replay.js';
const f = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
test('exact grid ceiling replay rejects fabricated smaller power-of-two grid', () => {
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
  assert.equal(verifyVolterraOdeGridResources(r, p).status, 'verified-Volterra-grid-resource-plan');
  const bad = structuredClone(p);
  if (!bad.certificate) throw new Error('missing grid');
  bad.certificate.samplesPerSegment = '32';
  assert.equal(verifyVolterraOdeGridResources(r, bad).status, 'proof-mismatch');
});
