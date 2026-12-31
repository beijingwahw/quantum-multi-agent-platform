import assert from 'node:assert/strict';
import { test } from 'node:test';
import { optimizeRobustCorrelatedExposureEchoes } from '../src/research/robust-correlated-exposure-echo-optimization.js';
import { verifyRobustCorrelatedExposureEchoes } from '../src/research/robust-correlated-exposure-echo-optimization-replay.js';
const f = (numerator: number, denominator = 1) => ({ numerator, denominator });
const r = {
  exposures: [
    { qubitId: 'q', tick: 0, scaledPosition: 0, rail: 0 },
    { qubitId: 'q', tick: 1, scaledPosition: 0, rail: 0 },
  ],
  contrast: [{ qubitId: 'q', weight: 1 }],
  scenarios: [
    {
      id: 'positive',
      rhoPosition: f(1),
      rhoRail: f(1),
      rhoTime: f(1, 2),
      stationarySampleVariance: f(1),
    },
    {
      id: 'negative',
      rhoPosition: f(1),
      rhoRail: f(1),
      rhoTime: f(-1, 2),
      stationarySampleVariance: f(1),
    },
  ],
  eligibleToggles: [{ qubitId: 'q', tick: 1 }],
  maximumTotalEchoes: 1,
  maximumEchoesPerQubit: 1,
  maximumSelections: 10,
  maximumWork: 10000,
  maxRationalBits: 256,
};
test('opposite stationary correlation scenarios have opposing echo gains and common robust tie favors fewer toggles', () => {
  const p = optimizeRobustCorrelatedExposureEchoes(r);
  assert.ok(p.certificate);
  assert.deepEqual(p.certificate.selectedToggles, []);
  assert.deepEqual(p.certificate.minimumWorstVariance, { numerator: '3', denominator: '1' });
  assert.equal(
    verifyRobustCorrelatedExposureEchoes(r, p, 10000).status,
    'verified-optimal-declared-robust-exposure-echo-signs',
  );
  const q = {
      ...r,
      scenarios: [r.scenarios[0]!, { ...r.scenarios[1]!, stationarySampleVariance: f(1, 2) }],
    },
    v = optimizeRobustCorrelatedExposureEchoes(q);
  assert.deepEqual(v.certificate?.selectedIndices, [0]);
  assert.deepEqual(v.certificate?.minimumWorstVariance, { numerator: '3', denominator: '2' });
  assert.equal(
    verifyRobustCorrelatedExposureEchoes(q, v, 10000).status,
    'verified-optimal-declared-robust-exposure-echo-signs',
  );
  const bad = structuredClone(p);
  bad.certificate.selectedIndices = [0];
  assert.equal(verifyRobustCorrelatedExposureEchoes(r, bad, 10000).status, 'proof-mismatch');
});
