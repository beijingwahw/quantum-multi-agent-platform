import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileFiniteBellPatchFrameLaw } from '../src/research/finite-bell-patch-frame-law.js';
import { certifyFiniteBinaryFrameOneBitSupportingLine } from '../src/research/finite-binary-frame-one-bit-supporting-line.js';
import { verifyFiniteBinaryFrameOneBitSupportingLine } from '../src/research/finite-binary-frame-one-bit-converse-replay.js';
test('independent binary subset DP replays all 32768 Bell-patch encoder supporting lines and attained optimum', () => {
  const patch = compileFiniteBellPatchFrameLaw({
    width: 3,
    height: 3,
    ownership: 'bell-shared',
    bitFlip: { numerator: '1', denominator: '10' },
    maxFaultShareEvaluations: 100_000,
    maxIntegerBits: 256,
  });
  if (!patch.certificate) throw new Error('missing patch law');
  const r = {
      law: patch.certificate.law,
      coverage: { numerator: '9', denominator: '10' },
      slope: { numerator: '658157', denominator: '1528730' },
      maxMasks: 32768,
      maxCellEvaluations: 2_000_000,
      maxAttainmentChecks: 128,
    },
    p = certifyFiniteBinaryFrameOneBitSupportingLine(r),
    a = verifyFiniteBinaryFrameOneBitSupportingLine(r, p, 2_000_000);
  assert.equal(a.status, 'verified-complete-one-bit-public-mixture-converse');
  assert.equal(a.certificate?.masks, 32768);
  assert.equal(a.certificate?.attainmentVerified, true);
  assert.equal(
    verifyFiniteBinaryFrameOneBitSupportingLine(r, p, 1).status,
    'converse-replay-budget-exhausted',
  );
  const f = structuredClone(p);
  if (!f.certificate) throw new Error('missing proof');
  f.certificate.minimumDualNumerator = '0';
  assert.equal(
    verifyFiniteBinaryFrameOneBitSupportingLine(r, f, 2_000_000).status,
    'proof-mismatch',
  );
});
