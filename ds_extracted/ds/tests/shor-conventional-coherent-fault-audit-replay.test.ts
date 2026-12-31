import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyShorConventionalCoherentFaultAudit } from '../src/research/shor-conventional-coherent-fault-audit.js';
import { verifyShorConventionalCoherentFaultAudit } from '../src/research/shor-conventional-coherent-fault-audit-replay.js';
test('independent two-logical-branch replay reproduces both literal and simplified fault coefficients', () => {
  for (const cancelAdjacentOuterHadamards of [false, true]) {
    const r = { cancelAdjacentOuterHadamards, maxFaultPatterns: 1455, maxIntegerBits: 128 },
      p = certifyShorConventionalCoherentFaultAudit(r),
      v = verifyShorConventionalCoherentFaultAudit(r, p);
    assert.equal(v.status, 'verified-conventional-Shor-source-fault-audit');
    assert.equal(v.certificate?.rawLogicalFailureCount, cancelAdjacentOuterHadamards ? 428 : 442);
    assert.deepEqual(v.certificate?.firstOrderUniformLocationFaultCoefficient, {
      numerator: cancelAdjacentOuterHadamards ? '6836' : '8306',
      denominator: '315',
    });
    const bad = structuredClone(p);
    bad.certificate!.rawLogicalFailureCount++;
    assert.equal(verifyShorConventionalCoherentFaultAudit(r, bad).status, 'proof-mismatch');
  }
});
