import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyFiniteCommonModeCollapseTail } from '../src/research/finite-common-mode-collapse-tail.js';
import { verifyFiniteCommonModeCollapseTail } from '../src/research/finite-common-mode-collapse-tail-replay.js';
const f = (n: number, d: number) => ({ numerator: String(n), denominator: String(d) });
test('independent residual rank threshold replay for common-mode risk across a grid', () => {
  for (const beta of [f(0, 1), f(1, 3), f(1, 1)])
    for (const collapseThreshold of [1, 2, 3]) {
      const r = {
        qubitFailureUpperBounds: [f(1, 5), f(1, 10), f(1, 4)],
        beta,
        collapseThreshold,
        maxIntegerBits: 128,
        maxProbabilityCellUpdates: 1000,
      };
      const p = certifyFiniteCommonModeCollapseTail(r);
      assert.equal(
        verifyFiniteCommonModeCollapseTail(r, p, 8).status,
        'verified-exact-finite-common-mode-collapse-tail',
      );
      assert.equal(
        verifyFiniteCommonModeCollapseTail(r, p, 7).status,
        'common-mode-replay-pattern-budget-exhausted',
      );
      const bad = structuredClone(p);
      if (!bad.certificate) throw new Error('missing risk');
      bad.certificate.exactCollapseRisk = f(0, 1);
      assert.equal(verifyFiniteCommonModeCollapseTail(r, bad, 8).status, 'proof-mismatch');
    }
});
