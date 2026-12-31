import assert from 'node:assert/strict';
import { test } from 'node:test';
import { auditMatrixProductPaperGf49Realizations } from '../src/research/matrix-product-paper-gf49-realization-audit.js';
test('explicit GF(49) generator dimensions are checked rather than silently copying table labels', () => {
  const actual = [
    ['G6', 42, 14],
    ['G7', 44, 16],
    ['G8', 44, 14],
  ] as const;
  for (const [example, n, k] of actual) {
    const p = auditMatrixProductPaperGf49Realizations(example);
    assert.equal(p.status, 'certified-published-GF49-generator-dimension-audit');
    assert.equal(p.certificate.quantumLength, n);
    assert.equal(p.certificate.quantumDimension, k);
    if (p.status !== 'certified-published-GF49-generator-dimension-audit')
      throw new Error('missing primitive realization');
    assert.equal(p.certificate.tableLengthAndDimensionMatch, false);
    assert.equal(p.certificate.realizations.filter((x) => x.contained).length, 1);
    assert.equal(p.certificate.quantumDistanceEstablished, false);
  }
});
