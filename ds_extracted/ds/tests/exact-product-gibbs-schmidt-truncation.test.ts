import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluateExactProductGibbsSchmidtTruncation } from '../src/research/exact-product-gibbs-schmidt-truncation.js';
import { verifyExactProductGibbsSchmidtTruncation } from '../src/research/exact-product-gibbs-schmidt-truncation-replay.js';
test('finite exact Schmidt ranks match all enumerated product eigenvalue masses, partial shells and zero ratio', () => {
  for (let N = 1; N <= 8; N++)
    for (const a of [0, 1, 2, 3])
      for (const e of [0, 1, 3]) {
        const r = {
            crossingPairs: N,
            relativeAmplitudeNumerator: a,
            relativeAmplitudeDenominator: 3,
            maximumDiscardedWeightNumerator: e,
            maximumDiscardedWeightDenominator: 4,
            maximumIntegerBits: 1024,
          },
          p = evaluateExactProductGibbsSchmidtTruncation(r);
        assert.ok(p.certificate);
        assert.equal(
          verifyExactProductGibbsSchmidtTruncation(r, p).status,
          'verified-exact-product-Gibbs-Schmidt-truncation',
        );
        const weights = Array.from({ length: 2 ** N }, (_, i) => {
          let j = 0;
          while (i) {
            j += i & 1;
            i >>= 1;
          }
          return BigInt(a * a) ** BigInt(j) * 9n ** BigInt(N - j);
        }).sort((x, y) => (x > y ? -1 : x < y ? 1 : 0));
        const target = BigInt(a * a + 9) ** BigInt(N) * BigInt(4 - e);
        let sum = 0n,
          rank = 0;
        for (const w of weights) {
          rank++;
          sum += w;
          if (sum * 4n >= target) break;
        }
        assert.equal(p.certificate.minimumRetainedSchmidtRank, String(rank));
      }
});
