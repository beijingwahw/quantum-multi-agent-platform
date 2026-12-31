import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileFiniteBellPatchFrameLaw } from '../src/research/finite-bell-patch-frame-law.js';
import { certifyFiniteBinaryFrameOneBitSupportingLine } from '../src/research/finite-binary-frame-one-bit-supporting-line.js';
test('reproduce exact Appendix B.1 one-bit Bell patch converse and attained optimum at 90% coverage', () => {
  const p = compileFiniteBellPatchFrameLaw({
    width: 3,
    height: 3,
    ownership: 'bell-shared',
    bitFlip: { numerator: '1', denominator: '10' },
    maxFaultShareEvaluations: 100_000,
    maxIntegerBits: 256,
  });
  if (!p.certificate) throw new Error('missing patch law');
  const r = certifyFiniteBinaryFrameOneBitSupportingLine({
    law: p.certificate.law,
    coverage: { numerator: '9', denominator: '10' },
    slope: { numerator: '658157', denominator: '1528730' },
    maxMasks: 32768,
    maxCellEvaluations: 2_000_000,
    maxAttainmentChecks: 128,
  });
  assert.equal(r.status, 'certified-exact-one-bit-public-mixture-optimum');
  assert.equal(r.certificate?.masksEnumerated, 32768);
  assert.deepEqual(r.certificate?.riskLowerBound, {
    numerator: '1386295200659',
    denominator: '8957402343750',
  });
  assert.equal(r.certificate?.publicCoinMixturesBounded, true);
});
