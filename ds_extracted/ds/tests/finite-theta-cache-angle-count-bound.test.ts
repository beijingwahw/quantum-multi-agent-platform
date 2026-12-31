import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyFiniteThetaCacheAngleCountBound } from '../src/research/finite-theta-cache-angle-count-bound.js';
import { verifyFiniteThetaCacheAngleCountBound } from '../src/research/finite-theta-cache-angle-count-bound-replay.js';
test('dyadic spectrum count excludes universal coverage below exact necessary boundary', () => {
  const r = { precisionBits: 30, proposedOnlineTCount: 5 },
    p = certifyFiniteThetaCacheAngleCountBound(r);
  assert.equal(p.certificate.spectralCountUpperPowerOfTwoExponent, '28');
  assert.equal(p.certificate.coveredAngleFractionUpperPowerOfTwoNegativeExponent, '2');
  assert.equal(p.certificate.necessaryWorstAngleOnlineTCountLowerBound, '6');
  assert.equal(p.certificate.universalAngleCoverageExcludedByCount, true);
  assert.equal(
    verifyFiniteThetaCacheAngleCountBound(r, p).status,
    'verified-dyadic-theta-cache-angle-count-bound',
  );
  const q = certifyFiniteThetaCacheAngleCountBound({ ...r, proposedOnlineTCount: 6 });
  assert.equal(q.certificate.universalAngleCoverageExcludedByCount, false);
  assert.equal(q.certificate.universalAngleCoverageSufficiencyEstablished, false);
  const bad = structuredClone(p);
  bad.certificate.necessaryWorstAngleOnlineTCountLowerBound = '7';
  assert.equal(verifyFiniteThetaCacheAngleCountBound(r, bad).status, 'proof-mismatch');
});
test('exact boundary agrees with brute integer counting across 1024 precision targets', () => {
  for (let precisionBits = 1; precisionBits <= 1024; precisionBits++) {
    let t = 0;
    while ((t * t + 5 * t + 6) / 2 < precisionBits) t++;
    const r = { precisionBits, proposedOnlineTCount: Math.max(0, t - 1) },
      p = certifyFiniteThetaCacheAngleCountBound(r);
    assert.equal(p.certificate.necessaryWorstAngleOnlineTCountLowerBound, String(t));
    assert.equal(
      verifyFiniteThetaCacheAngleCountBound(r, p).status,
      'verified-dyadic-theta-cache-angle-count-bound',
    );
  }
  const r = { precisionBits: 1000000000, proposedOnlineTCount: 1000000000 },
    p = certifyFiniteThetaCacheAngleCountBound(r);
  assert.equal(
    verifyFiniteThetaCacheAngleCountBound(r, p).status,
    'verified-dyadic-theta-cache-angle-count-bound',
  );
});
