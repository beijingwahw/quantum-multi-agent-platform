import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluateFiniteBellPatchColumnParityRule } from '../src/research/finite-bell-patch-column-parity-rule.js';
test('actual two-bit column-XOR Bell patch packet reproduces Appendix B.1 exact selective risk', () => {
  const p = evaluateFiniteBellPatchColumnParityRule({
    patch: {
      width: 3,
      height: 3,
      ownership: 'bell-shared',
      bitFlip: { numerator: '1', denominator: '10' },
      maxFaultShareEvaluations: 100_000,
      maxIntegerBits: 256,
    },
    coverage: { numerator: '9', denominator: '10' },
  });
  assert.equal(p.status, 'verified-finite-Bell-column-parity-rule');
  assert.equal(p.certificate?.transmittedBits, 2);
  assert.deepEqual(p.certificate?.selectiveRisk, {
    numerator: '1510530169',
    denominator: '13619531250',
  });
});
