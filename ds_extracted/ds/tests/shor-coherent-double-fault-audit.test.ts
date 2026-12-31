import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyShorCoherentDoubleFaultAudit } from '../src/research/shor-coherent-double-fault-audit.js';
test('complete exact distinct-operation double faults have 105 location pairs and 63729 Pauli-product patterns', () => {
  const p = certifyShorCoherentDoubleFaultAudit({ maxPairPatterns: 63729, maxIntegerBits: 128 });
  assert.equal(p.status, 'certified-Shor-coherent-double-fault-audit');
  assert.equal(p.certificate?.locationPairs, 105);
  assert.equal(p.certificate?.totalPairPatterns, 63729);
  assert.equal(
    certifyShorCoherentDoubleFaultAudit({ maxPairPatterns: 63728, maxIntegerBits: 128 }).status,
    'Shor-double-fault-population-budget-withheld',
  );
  assert.equal(p.certificate?.rawLogicalFailureCount, 42726);
  assert.deepEqual(p.certificate?.sumPairConditionalInfidelities, {
    numerator: '109618',
    denominator: '1575',
  });
});
