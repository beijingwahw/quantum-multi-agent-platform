import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyShorDecodeFirstCoherentFaultAudit } from '../src/research/shor-decode-first-coherent-fault-audit.js';
test('exact Bell-channel coherent Shor terminal recovery corrects all 28 external cases but has nonzero internal fault sensitivity', () => {
  const p = certifyShorDecodeFirstCoherentFaultAudit({
    maxFaultPatterns: 381,
    maxIntegerBits: 128,
  });
  assert.equal(p.status, 'certified-Shor-coherent-terminal-fault-audit');
  assert.equal(p.certificate?.preexistingErrorPatterns, 28);
  assert.equal(p.certificate?.totalFaultPatterns, 381);
  assert.equal(p.certificate?.internalSingleFaultSensitivityDetected, true);
  assert.equal(p.certificate?.repeatedCycleFaultToleranceEstablished, false);
  assert.equal(p.certificate?.rawLogicalFailureCount, 208);
  assert.deepEqual(p.certificate?.firstOrderUniformLocationFaultCoefficient, {
    numerator: '856',
    denominator: '105',
  });
  assert.equal(
    certifyShorDecodeFirstCoherentFaultAudit({ maxFaultPatterns: 380, maxIntegerBits: 128 }).status,
    'Shor-coherent-fault-population-budget-withheld',
  );
});
