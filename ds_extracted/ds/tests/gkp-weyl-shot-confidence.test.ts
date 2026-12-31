import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyGkpWeylShotConfidence } from '../src/research/gkp-weyl-shot-confidence.js';
import { verifyGkpWeylShotConfidence } from '../src/research/gkp-weyl-shot-confidence-replay.js';
const theta = { lower: 1, upper: 1, denominator: 1, failureNumerator: 0, failureDenominator: 1 };
const group = (settingId: string) => ({
  settingId,
  sampleScale: 10,
  quantizationErrorUnits: 0,
  samplingRadiusNumerator: 1,
  samplingRadiusDenominator: 5,
  samples: Array.from({ length: 1000 }, (_, i) => ({
    id: settingId + i,
    realUnits: 10,
    imagUnits: 0,
  })),
});
test('exact rational Hoeffding union bound tightens identical finite Weyl shot boxes', () => {
  const r = {
    shots: {
      contextId: 'declared',
      assumption:
        'iid-within-each-separate-true-unit-circle-ensemble-and-declared-quantization' as const,
      thetaAOverPi: theta,
      thetaBOverPi: theta,
      first: group('A'),
      second: group('B'),
    },
    exponentialRationalPower: 64,
  };
  const p = certifyGkpWeylShotConfidence(r);
  assert.equal(p.certificate.first.selectedMethod, 'coordinate-hoeffding-union');
  assert.ok(p.certificate.first.box.failureNumerator < p.certificate.base.first.failureNumerator);
  assert.equal(p.certificate.witness.entanglementCertified, true);
  assert.equal(
    verifyGkpWeylShotConfidence(r, p).status,
    'verified-GKP-Weyl-shot-strengthened-confidence',
  );
  assert.equal(
    verifyGkpWeylShotConfidence(r, {
      ...p,
      certificate: {
        ...p.certificate,
        first: { ...p.certificate.first, box: { ...p.certificate.first.box, failureNumerator: 0 } },
      },
    }).status,
    'proof-mismatch',
  );
});
