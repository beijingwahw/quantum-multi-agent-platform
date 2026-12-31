import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  boundDecoderAuditSimultaneousConfidence,
  type DecoderAuditSimultaneousConfidenceRequest,
} from '../src/research/decoder-audit-simultaneous-confidence.js';
const alpha = { numerator: 1, denominator: 60 };
const r: DecoderAuditSimultaneousConfidenceRequest = {
  planDigest: 'a'.repeat(64),
  samplingModel: 'fixed-iid-simulated-faults-frozen-plan',
  attemptedShots: 100,
  failures: 20,
  markedFailures: 18,
  gridBits: 24,
  alphaDecoderUpper: alpha,
  alphaOptimalLower: alpha,
  alphaConditionalHeadroom: alpha,
  maximumFamilyAlpha: { numerator: 1, denominator: 20 },
  maxIntegerBits: 4096,
  maxWork: 100000,
};
test('simultaneous decoder-rate and headroom bounds share explicit family confidence', () => {
  const e = boundDecoderAuditSimultaneousConfidence(r);
  assert.equal(e.status, 'certified');
  const c = e.certificate;
  assert.ok(c);
  assert.deepEqual(c.simultaneousConfidenceLower, { numerator: '19', denominator: '20' });
  const h = c.headroomUpper,
    x = c.conditionalHeadroomUpper,
    y = c.ratioHeadroomUpper;
  assert.ok(
    BigInt(h.numerator) * BigInt(x.denominator) <= BigInt(x.numerator) * BigInt(h.denominator),
  );
  assert.ok(
    BigInt(h.numerator) * BigInt(y.denominator) <= BigInt(y.numerator) * BigInt(h.denominator),
  );
  assert.equal(
    boundDecoderAuditSimultaneousConfidence({ ...r, maxWork: 1 }).status,
    'confidence-budget-exhausted',
  );
  assert.throws(
    () =>
      boundDecoderAuditSimultaneousConfidence({
        ...r,
        maximumFamilyAlpha: { numerator: 1, denominator: 25 },
      }),
    /family budget/,
  );
});
test('finite exact multinomial grid checks simultaneous coverage without assuming independent endpoints', () => {
  const n = 6,
    total = 4n ** BigInt(n);
  const fact = (x: number) =>
    Array.from({ length: x }, (_, i) => BigInt(i + 1)).reduce((a, b) => a * b, 1n);
  let fail = 0n;
  // True probabilities marked 1/4, unmarked failure 1/4, decoder correct 1/2.
  // Choose compatible worst-case true R*=1/4, R=1/2, H=1/2.
  for (let m = 0; m <= n; m++)
    for (let u = 0; m + u <= n; u++) {
      const e = boundDecoderAuditSimultaneousConfidence({
        ...r,
        attemptedShots: n,
        failures: m + u,
        markedFailures: m,
        gridBits: 12,
      }).certificate!;
      const lo = e.optimalLogicalErrorInterval.lower,
        hi = e.optimalLogicalErrorInterval.upper,
        h = e.headroomUpper;
      if (
        4n * BigInt(lo.numerator) > BigInt(lo.denominator) ||
        2n * BigInt(hi.numerator) < BigInt(hi.denominator) ||
        2n * BigInt(h.numerator) < BigInt(h.denominator)
      )
        fail += (fact(n) / (fact(m) * fact(u) * fact(n - m - u))) * 2n ** BigInt(n - m - u);
    }
  assert.ok(20n * fail <= total);
});
