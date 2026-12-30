import assert from 'node:assert/strict';
import { test } from 'node:test';
import { auditMatrixProductPaperGf49Realizations } from '../src/research/matrix-product-paper-gf49-realization-audit.js';
import { verifyMatrixProductPaperGf49RealizationAudit } from '../src/research/matrix-product-paper-gf49-realization-audit-replay.js';
test('independent selected GF49 Hermitian generator dimension audits distinguish printed row labels', () => {
  for (const example of ['G6', 'G7', 'G8'] as const) {
    const p = auditMatrixProductPaperGf49Realizations(example),
      a = verifyMatrixProductPaperGf49RealizationAudit(p);
    assert.equal(a.status, 'verified-published-GF49-selected-generator-dimension-audit');
    assert.equal(a.certificate?.tableLengthAndDimensionMatch, false);
  }
});
