import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  gaussianMatchingOverlapMoment as overlap,
  certifyGaussianMatchingWindowMoments as cert,
} from '../src/research/gaussian-matching-window-moments.js';
const f = (numerator: number, denominator = 1) => ({ numerator, denominator });
const r = (numerator: string, denominator = '1') => ({ numerator, denominator });
test('unequal permanent and hafnian overlap covariance is nonzero only where matching edges are shared', () => {
  assert.equal(
    overlap({ kind: 'permanent', firstPairs: 1, secondPairs: 2, overlap: 1, columnOverlap: 1 })
      .crossSquaredMoment,
    '4',
  );
  assert.equal(
    overlap({ kind: 'permanent', firstPairs: 2, secondPairs: 2, overlap: 2, columnOverlap: 2 })
      .crossSquaredMoment,
    '24',
  );
  assert.equal(
    overlap({ kind: 'hafnian', firstPairs: 1, secondPairs: 2, overlap: 2 }).crossSquaredMoment,
    '5',
  );
  assert.equal(
    overlap({ kind: 'hafnian', firstPairs: 1, secondPairs: 2, overlap: 1 }).covariance,
    '0',
  );
  assert.equal(
    overlap({ kind: 'hafnian', firstPairs: 2, secondPairs: 2, overlap: 4 }).crossSquaredMoment,
    '45',
  );
});
test('full weighted window variance includes cross-size covariance instead of treating hidden sizes as independent', () => {
  const o = {
    spinsPerGroup: 2,
    weights: [
      { pairs: 1, weight: f(1) },
      { pairs: 2, weight: f(1) },
    ],
    thresholdFraction: f(1, 2),
  };
  const p = cert({ ...o, kind: 'permanent' });
  assert.deepEqual(p.covariance, [
    ['8', '8'],
    ['8', '20'],
  ]);
  assert.deepEqual(p.weightedMean, r('6'));
  assert.deepEqual(p.weightedVariance, r('44'));
  assert.deepEqual(p.diagonalOnlyIndependenceVariance, r('28'));
  assert.deepEqual(p.crossSizeCovarianceContribution, r('16'));
  const h = cert({ ...o, kind: 'hafnian' });
  assert.deepEqual(h.covariance, [
    ['12', '12'],
    ['12', '36'],
  ]);
  assert.deepEqual(h.weightedMean, r('9'));
  assert.deepEqual(h.weightedVariance, r('72'));
  assert.equal(h.actualQuantumOutputWindowCertified, false);
  assert.throws(
    () => cert({ ...o, kind: 'hafnian', weights: [{ pairs: 1, weight: f(0) }] }),
    /Positive/,
  );
});
type Match = string[];
function permutations(v: number[]): number[][] {
  if (!v.length) return [[]];
  return v.flatMap((x, i) => permutations(v.filter((_, j) => i !== j)).map((t) => [x, ...t]));
}
function permanentMatches(rows: number[], cols: number[]): Match[] {
  return permutations(cols).map((c) => rows.map((x, i) => x + ',' + c[i]));
}
function hafnianMatches(v: number[]): Match[] {
  if (!v.length) return [[]];
  const x = v[0]!;
  return v
    .slice(1)
    .flatMap((y) =>
      hafnianMatches(v.filter((q) => q !== x && q !== y)).map((t) => [
        Math.min(x, y) + ',' + Math.max(x, y),
        ...t,
      ]),
    );
}
function wick(a: Match[], b: Match[]): bigint {
  let s = 0n;
  for (const p1 of a)
    for (const p2 of a)
      for (const p3 of b)
        for (const p4 of b) {
          const counts = new Map<string, number>();
          for (const e of [...p1, ...p2, ...p3, ...p4]) counts.set(e, (counts.get(e) ?? 0) + 1);
          let v = 1n;
          for (const c of counts.values()) {
            if (c % 2) {
              v = 0n;
              break;
            }
            if (c === 4) v *= 3n;
          }
          s += v;
        }
  return s;
}
const seq = (n: number, start = 0) => Array.from({ length: n }, (_, i) => i + start);
test('independent enumeration of Gaussian Wick moments covers unequal target sizes and all overlap classes up to three pairs', () => {
  for (let m = 1; m <= 3; m++)
    for (let l = 1; l <= 3; l++) {
      for (let j = 0; j <= Math.min(m, l); j++)
        for (let k = 0; k <= Math.min(m, l); k++) {
          const a = permanentMatches(seq(m), seq(m)),
            b = permanentMatches([...seq(j), ...seq(l - j, m)], [...seq(k), ...seq(l - k, m)]);
          assert.equal(
            overlap({
              kind: 'permanent',
              firstPairs: m,
              secondPairs: l,
              overlap: j,
              columnOverlap: k,
            }).crossSquaredMoment,
            wick(a, b).toString(),
          );
        }
      for (let j = 0; j <= 2 * Math.min(m, l); j++) {
        const a = hafnianMatches(seq(2 * m)),
          b = hafnianMatches([...seq(j), ...seq(2 * l - j, 2 * m)]);
        assert.equal(
          overlap({ kind: 'hafnian', firstPairs: m, secondPairs: l, overlap: j })
            .crossSquaredMoment,
          wick(a, b).toString(),
        );
      }
    }
});

test('independent explicit overlap-count sums agree with the cross-size Vandermonde reduction', () => {
  const choose = (n: number, k: number) => {
    if (k < 0 || k > n) return 0n;
    let v = 1n;
    for (let i = 1; i <= k; i++) v = (v * BigInt(n - i + 1)) / BigInt(i);
    return v;
  };
  for (let n = 2; n <= 6; n++)
    for (let m = 0; m < n; m++)
      for (let l = m + 1; l <= n; l++) {
        for (const kind of ['permanent', 'hafnian'] as const) {
          const result = cert({
            kind,
            spinsPerGroup: n,
            weights: [
              { pairs: m, weight: f(1) },
              { pairs: l, weight: f(1) },
            ],
            thresholdFraction: f(1, 2),
          });
          let expected = 0n;
          if (kind === 'permanent') {
            for (let j = 0; j <= m; j++)
              for (let k = 0; k <= m; k++) {
                expected +=
                  choose(n, m) ** 2n *
                  choose(m, j) *
                  choose(n - m, l - j) *
                  choose(m, k) *
                  choose(n - m, l - k) *
                  BigInt(
                    overlap({ kind, firstPairs: m, secondPairs: l, overlap: j, columnOverlap: k })
                      .covariance,
                  );
              }
          } else
            for (let j = 0; j <= 2 * m; j++) {
              expected +=
                choose(2 * n, 2 * m) *
                choose(2 * m, j) *
                choose(2 * n - 2 * m, 2 * l - j) *
                BigInt(overlap({ kind, firstPairs: m, secondPairs: l, overlap: j }).covariance);
            }
          assert.equal(result.covariance[0]?.[1], expected.toString());
        }
      }
});
