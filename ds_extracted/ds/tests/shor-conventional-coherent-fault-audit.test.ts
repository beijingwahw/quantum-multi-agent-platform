import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyShorConventionalCoherentFaultAudit } from '../src/research/shor-conventional-coherent-fault-audit.js';
test('conventional literal and simplified source both correct external Pauli errors without conflating internal audit populations', () => {
  const raw = certifyShorConventionalCoherentFaultAudit({
    cancelAdjacentOuterHadamards: false,
    maxFaultPatterns: 1455,
    maxIntegerBits: 128,
  });
  const simple = certifyShorConventionalCoherentFaultAudit({
    cancelAdjacentOuterHadamards: true,
    maxFaultPatterns: 1437,
    maxIntegerBits: 128,
  });
  assert.equal(raw.status, 'certified-conventional-Shor-source-fault-audit');
  assert.equal(simple.status, 'certified-conventional-Shor-source-fault-audit');
  assert.equal(raw.certificate?.totalFaultPatterns, 1455);
  assert.equal(simple.certificate?.totalFaultPatterns, 1437);
  assert.equal(raw.certificate?.preexistingErrorPatterns, 28);
  assert.equal(simple.certificate?.preexistingErrorPatterns, 28);
  assert.equal(raw.certificate?.reproducesPublishedFaultPopulation, false);
  assert.equal(simple.certificate?.reproducesPublishedFaultPopulation, false);
  assert.equal(raw.certificate?.internalSingleFaultSensitivityDetected, true);
  assert.equal(raw.certificate?.rawLogicalFailureCount, 442);
  assert.deepEqual(raw.certificate?.firstOrderUniformLocationFaultCoefficient, {
    numerator: '8306',
    denominator: '315',
  });
  assert.equal(simple.certificate?.rawLogicalFailureCount, 428);
  assert.deepEqual(simple.certificate?.firstOrderUniformLocationFaultCoefficient, {
    numerator: '6836',
    denominator: '315',
  });
});
