import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileFiniteRepeatedParityFrameLaw } from '../src/research/finite-repeated-parity-frame-law.js';
import { certifyFiniteBinaryFrameMessageProfile } from '../src/research/finite-binary-frame-message-profile.js';
import { verifyFiniteBinaryFrameMessageProfile } from '../src/research/finite-binary-frame-message-profile-replay.js';
test('independent full message profile replay rejects a false lower budget', () => {
  const law = compileFiniteRepeatedParityFrameLaw().certificate.law,
    r = {
      law,
      maxBitBudget: 2,
      coverage: { numerator: '9', denominator: '10' },
      riskTarget: { numerator: '1', denominator: '100' },
      maxEncoderEvaluations: 64,
      maxTotalPosteriorWork: 10000,
      maxCurvePoints: 1000,
    },
    p = certifyFiniteBinaryFrameMessageProfile(r),
    q = verifyFiniteBinaryFrameMessageProfile(r, p, 1000);
  assert.equal(q.status, 'verified-exact-finite-message-profile');
  assert.equal(q.certificate?.minimumFeasibleBits, 2);
  const bad = structuredClone(p);
  if (!bad.certificate) throw new Error('missing profile');
  bad.certificate.minimumFeasibleBits = 1;
  assert.equal(verifyFiniteBinaryFrameMessageProfile(r, bad, 1000).status, 'proof-mismatch');
});
