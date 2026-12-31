import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluateExactHybridTraceSpeedMetrology } from '../src/research/exact-hybrid-trace-speed-metrology.js';
import { verifyExactHybridTraceSpeedMetrology } from '../src/research/exact-hybrid-trace-speed-metrology-replay.js';
const f = (numerator: number, denominator = 1) => ({ numerator, denominator });
test('exact hybrid density, product and Bell POVMs agree at the known operating point, including rank boundary and negative signs', () => {
  for (const mu of [0, 1, 2, 3])
    for (const g of [-3, -1, 0, 1, 3])
      for (const d of [-3, -1, 0, 1, 3]) {
        const r = {
            bellWeight: f(mu, 3),
            amplitudeSurvival: f(g, 3),
            dephasingFactor: f(d, 3),
            maximumRationalBits: 256,
          },
          p = evaluateExactHybridTraceSpeedMetrology(r);
        assert.equal(
          verifyExactHybridTraceSpeedMetrology(r, p).status,
          'verified-exact-hybrid-trace-speed-metrology',
        );
      }
});
test('separable Bell mixture distinguishes measurement resource from metrologically entangled probe', () => {
  const r = {
      bellWeight: f(1, 3),
      amplitudeSurvival: f(1),
      dephasingFactor: f(1),
      maximumRationalBits: 256,
    },
    p = evaluateExactHybridTraceSpeedMetrology(r);
  assert.equal(p.certificate.probePptEntangled, false);
  assert.equal(p.certificate.strictJointReadoutGain, true);
  assert.deepEqual(p.certificate.qfi, { numerator: '1', denominator: '6' });
  assert.deepEqual(p.certificate.singleCopySeparableAndUnassistedLoccCfiCeiling, {
    numerator: '1',
    denominator: '9',
  });
  const r2 = { ...r, bellWeight: f(1), amplitudeSurvival: f(2, 3) },
    z = evaluateExactHybridTraceSpeedMetrology(r2);
  assert.equal(z.certificate.strictMetrologicalJointOnlyWindow, true);
  assert.deepEqual(z.certificate.qfi, { numerator: '8', denominator: '13' });
  assert.equal(
    verifyExactHybridTraceSpeedMetrology(r2, {
      ...z,
      certificate: { ...z.certificate, hardwareMeasurementExecuted: true as false },
    }).status,
    'proof-mismatch',
  );
});
