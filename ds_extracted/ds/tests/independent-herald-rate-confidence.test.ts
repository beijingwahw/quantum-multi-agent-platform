import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyHeraldRateConfidence,
  type HeraldRateConfidenceRequest,
} from '../src/research/independent-herald-rate-confidence.js';
const f = (p: number, q: number) => ({ numerator: String(p), denominator: String(q) });
const r: HeraldRateConfidenceRequest = {
  contextId: 'fixed-rate-profiles',
  evidenceOrigin: 'simulated',
  samplingModel: 'fixed-n-iid-bernoulli-per-declared-profile',
  profiles: [
    { checkId: 'a', populationId: 'a-fixed', trials: 100, successes: 100, alpha: f(1, 40) },
    { checkId: 'b', populationId: 'b-fixed', trials: 100, successes: 0, alpha: f(1, 40) },
  ],
  maximumFamilyAlpha: f(1, 20),
  gridBits: 12,
  maxIntegerBits: 4096,
  maxWork: 100000,
};
test('simultaneous exact herald-rate lower bounds retain zero success profile and explicit family allocation', () => {
  const e = certifyHeraldRateConfidence(r);
  assert.equal(e.status, 'certified');
  assert.ok(e.certificate);
  assert.deepEqual(e.certificate.simultaneousConfidenceLower, f(19, 20));
  const a = e.certificate.rows[0]!,
    b = e.certificate.rows[1]!;
  assert.ok(BigInt(a.lowerRate.numerator) * 10n > 9n * BigInt(a.lowerRate.denominator));
  assert.deepEqual(b.lowerRate, f(0, 1));
  assert.equal(e.certificate.empiricalHardwareClaimAllowed, false);
  assert.equal(
    certifyHeraldRateConfidence({ ...r, maxWork: 1 }).status,
    'confidence-budget-exhausted',
  );
  assert.throws(
    () => certifyHeraldRateConfidence({ ...r, maximumFamilyAlpha: f(1, 40) }),
    /exceed/,
  );
  assert.throws(
    () =>
      certifyHeraldRateConfidence({
        ...r,
        profiles: [r.profiles[0]!, { ...r.profiles[1]!, populationId: 'a-fixed' }],
      }),
    /duplicate/,
  );
});
