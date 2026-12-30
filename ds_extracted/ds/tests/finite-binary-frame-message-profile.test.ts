import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileFiniteRepeatedParityFrameLaw } from '../src/research/finite-repeated-parity-frame-law.js';
import { certifyFiniteBinaryFrameMessageProfile } from '../src/research/finite-binary-frame-message-profile.js';
test('complete repeated parity public-coin risk profile at 90 percent coverage', () => {
  const law = compileFiniteRepeatedParityFrameLaw().certificate.law,
    p = certifyFiniteBinaryFrameMessageProfile({
      law,
      maxBitBudget: 2,
      coverage: { numerator: '9', denominator: '10' },
      riskTarget: { numerator: '1', denominator: '100' },
      maxEncoderEvaluations: 64,
      maxTotalPosteriorWork: 10000,
      maxCurvePoints: 1000,
    });
  assert.equal(p.status, 'certified-exact-finite-message-profile');
  assert.equal(p.certificate?.minimumFeasibleBits, 2);
  assert.deepEqual(
    p.certificate?.rows.map((x) => x.result.certificate?.selectiveRisk),
    [
      { numerator: '74', denominator: '1485' },
      { numerator: '3937661', denominator: '300810240' },
      { numerator: '367955', denominator: '66825216' },
    ],
  );
  assert.equal(p.certificate?.rows[1]?.result.certificate?.strictPublicMixtureImprovement, true);
});
