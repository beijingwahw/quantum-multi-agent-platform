import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  boundDecoderAuditHeadroom,
  type DecoderAuditCounts,
} from '../src/research/decoder-audit-confidence.js';
const f = (p: number, q: number) => ({ numerator: String(p), denominator: String(q) });
const base: DecoderAuditCounts = {
  planDigest: '0'.repeat(64),
  samplingModel: 'fixed-iid-simulated-faults-frozen-plan',
  attemptedShots: 10000,
  failures: 300,
  markedFailures: 300,
  alpha: f(1, 20),
  gridBits: 40,
};
const v = (p: { numerator: string; denominator: string }) =>
  Number(p.numerator) / Number(p.denominator);
test('all marked 300 failures provide the exact outward one-sided CP headroom endpoint', () => {
  const r = boundDecoderAuditHeadroom(base);
  assert.equal(r.informative, true);
  const ref = 1 - Math.pow(0.05, 1 / 300);
  assert.ok(v(r.upper) >= ref && v(r.upper) - ref < 2 ** -39);
  assert.ok(v(r.previousGridPoint!) < ref);
  assert.deepEqual(r.confidence, f(19, 20));
  assert.deepEqual(
    boundDecoderAuditHeadroom({ ...base, failures: 0, markedFailures: 0 }).upper,
    f(1, 1),
  );
  assert.deepEqual(boundDecoderAuditHeadroom({ ...base, markedFailures: 0 }).upper, f(1, 1));
});
test('outward exact binomial bracket has coverage using independent finite population grid enumeration', () => {
  for (let trial = 1; trial <= 10; trial++)
    for (let marked = 1; marked <= trial; marked++) {
      const r = boundDecoderAuditHeadroom({
        ...base,
        failures: trial,
        markedFailures: marked,
        gridBits: 16,
      });
      const p = v(r.upper),
        u = trial - marked;
      function cdf(q: number) {
        let total = 0;
        for (let mask = 0; mask < 2 ** trial; mask++) {
          const k = mask.toString(2).split('1').length - 1;
          if (k <= u) total += Math.pow(q, k) * Math.pow(1 - q, trial - k);
        }
        return total;
      }
      assert.ok(cdf(p) <= 0.05 + 1e-12);
      assert.ok(cdf(v(r.previousGridPoint!)) > 0.05 - 1e-12);
    }
  assert.throws(
    () => boundDecoderAuditHeadroom({ ...base, failures: 1, markedFailures: 2 }),
    /counts/,
  );
});

test('all marked 58 fails a 5% headroom target; 59 passes at one-sided 95%', () => {
  const at = (n: number) =>
    boundDecoderAuditHeadroom({ ...base, failures: n, markedFailures: n }).upper;
  assert.ok(v(at(58)) > 0.05);
  assert.ok(v(at(59)) < 0.05);
  const simultaneous = (n: number) =>
    boundDecoderAuditHeadroom({ ...base, failures: n, markedFailures: n, alpha: f(1, 400) }).upper;
  assert.ok(v(simultaneous(116)) > 0.05);
  assert.ok(v(simultaneous(117)) < 0.05);
});
