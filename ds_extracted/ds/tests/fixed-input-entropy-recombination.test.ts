import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  certifyFixedEntropyRecombination as certify,
  type FixedEntropyRecombinationRequest,
} from '../src/research/fixed-input-entropy-recombination.js';
const p = (numerator: number, denominator = 1) => ({ numerator, denominator });
const e = (n: number, d = 1) => ({ lower: p(n, d), upper: p(n, d) });
const s = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
const make = (n: number): FixedEntropyRecombinationRequest => ({
  contextId: 'fixed',
  blockProduction: Array.from({ length: n }, () => e(1)),
  relativeEntropy: Array.from({ length: n }, (_, start) =>
    Array.from({ length: n - start }, (_, j) => ({ start, end: start + j, value: e(j + 1) })),
  ).flat(),
  lambda0: p(1),
  beta: p(1, 4),
  maxRationalBits: 4096,
});
test('one overlap pair and disjoint averaged witnesses transfer exact scalar rates', () => {
  const a = certify(make(3));
  assert.deepEqual(a.rootRateLowerBound, s(3, 8));
  const b = certify(make(8));
  assert.equal(b.status, 'fixed-input-certified');
  assert.ok(b.verifiedMerges > 0);
  for (const v of b.intervalWitnesses) {
    const last = [...v.pairs].sort((a, b) => a.overlapStart - b.overlapStart);
    for (let i = 1; i < last.length; i++)
      assert.ok(last[i - 1]!.overlapEnd < last[i]!.overlapStart);
  }
});
test('a failed directed interval comparison cannot promote a fabricated rate', () => {
  const r = make(3);
  const a = certify({
    ...r,
    relativeEntropy: r.relativeEntropy.map((v) =>
      v.start === 0 && v.end === 2 ? { ...v, value: e(100) } : v,
    ),
  });
  assert.equal(a.status, 'not-certified');
  assert.equal(a.rootRateLowerBound, null);
  const q = certify({ ...r, blockProduction: [e(0), e(0), e(0)] });
  assert.equal(q.status, 'not-certified');
});
test('dynamic disjoint overlap selection matches brute subset enumeration for n<=6', () => {
  for (let n = 3; n <= 6; n++) {
    const result = certify(make(n));
    const map = new Map<string, number>();
    const value = (p: { numerator: string; denominator: string }) =>
      Number(p.numerator) / Number(p.denominator);
    for (let len = 1; len <= n; len++)
      for (let a = 0; a + len <= n; a++) {
        const b = a + len - 1;
        if (len <= 2) {
          map.set(`${a},${b}`, 1);
          continue;
        }
        const pairs: Array<{ i: number; j: number; w: number }> = [];
        for (let i = a + 1; i < b; i++)
          for (let j = i; j < b; j++)
            pairs.push({
              i,
              j,
              w: (1 - 0.25 / (j - i + 1)) * Math.min(map.get(`${a},${j}`)!, map.get(`${i},${b}`)!),
            });
        let best = 0;
        for (let mask = 1; mask < 1 << pairs.length; mask++) {
          const chosen = pairs.filter((_, i) => mask & (1 << i)).sort((x, y) => x.i - y.i);
          if (chosen.some((x, i) => i > 0 && chosen[i - 1]!.j >= x.i)) continue;
          best = Math.max(best, chosen.reduce((v, p) => v + p.w, 0) / (chosen.length + 1));
        }
        map.set(`${a},${b}`, best);
      }
    assert.ok(Math.abs(value(result.rootRateLowerBound!) - map.get(`0,${n - 1}`)!) < 1e-14);
  }
});
