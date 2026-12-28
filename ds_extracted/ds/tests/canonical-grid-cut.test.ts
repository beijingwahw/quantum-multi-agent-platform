import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  certifyCanonicalGridCut,
  sumCanonicalGridHistories,
} from '../src/research/canonical-grid-cut.js';
test('stationary and oscillating histories each select one sparse shift, preserving signed cancellation', () => {
  const stationary = certifyCanonicalGridCut({
    width: 3,
    mode: 'axis-only',
    paths: [Array.from({ length: 7 }, () => [0])],
  });
  const oscillating = certifyCanonicalGridCut({
    width: 3,
    mode: 'axis-only',
    paths: [Array.from({ length: 7 }, (_, i) => [i % 2])],
  });
  assert.equal(stationary.shift, 0);
  assert.equal(oscillating.shift, 1);
  assert.equal(stationary.selectedCrossings, '0');
  assert.equal(oscillating.selectedCrossings, '0');
  // Summing all sparse shifts gives +3-2=1, whereas one canonical
  // partition per labelled history gives +1-1=0.
  const count = (p: number[]) =>
    Array.from(
      { length: 3 },
      (_, u) =>
        p.slice(1).filter((x, i) => Math.floor((x - u - 1) / 3) !== Math.floor((p[i]! - u - 1) / 3))
          .length,
    ).filter((c) => c <= 2).length;
  assert.equal(
    count(Array<number>(7).fill(0)) - count(Array.from({ length: 7 }, (_, i) => i % 2)),
    1,
  );
  const result = sumCanonicalGridHistories({
    width: 3,
    mode: 'axis-only',
    amplitudeDenominator: '1',
    histories: [
      {
        id: 'stay',
        endpoint: 'same-full-configuration',
        positions: Array.from({ length: 7 }, () => [0]),
        real: '1',
        imag: '1',
      },
      {
        id: 'oscillate',
        endpoint: 'same-full-configuration',
        positions: Array.from({ length: 7 }, (_, i) => [i % 2]),
        real: '-1',
        imag: '-1',
      },
    ],
  });
  assert.equal(result.scaledSquaredAmplitudeSum, '0');
  assert.equal(result.negativeControlSeparateCutMass, '4');
  assert.equal(result.endpoints[0]!.byShift.length, 2);
});
test('simultaneous axes with the same residue count one crossing and only internal moves count', () => {
  const c = certifyCanonicalGridCut({
    width: 3,
    mode: 'coordinatewise',
    paths: [
      [
        [0, 0],
        [1, 1],
        [2, 2],
        [3, 3],
      ],
    ],
    box: { low: [0, 0], high: [2, 2] },
  });
  assert.equal(c.totalAcrossShifts, '2');
  assert.equal(c.crossingBudget, '2');
  assert.equal(c.selectedCrossings, '1');
});
test('120 seeded path tuples agree with independent floor-based crossing census and binary replay', () => {
  let s = 13;
  const rand = (n: number) => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) >>> 8) % n;
  for (let trial = 0; trial < 120; trial++) {
    const d = 1 + rand(3),
      w = 2 + rand(12),
      m = 1 + rand(18),
      b = 1 + rand(4);
    const paths = Array.from({ length: b }, () => {
      const p = [Array.from({ length: d }, () => rand(9) - 4)];
      for (let i = 0; i < m; i++) p.push(p[i]!.map((x) => x + rand(3) - 1));
      return p;
    });
    const counts = Array.from({ length: w }, (_, u) =>
      paths.reduce(
        (sum, p) =>
          sum +
          p
            .slice(1)
            .filter((v, i) =>
              v.some((x, j) => Math.floor((x - u - 1) / w) !== Math.floor((p[i]![j]! - u - 1) / w)),
            ).length,
        0,
      ),
    );
    const cut = certifyCanonicalGridCut({ width: w, mode: 'coordinatewise', paths });
    assert.equal(
      Number(cut.totalAcrossShifts),
      counts.reduce((a, c) => a + c, 0),
    );
    assert.equal(Number(cut.selectedCrossings), counts[cut.shift]);
    let l = 0,
      h = w;
    while (h - l > 1) {
      const mid = l + Math.floor((h - l) / 2),
        left = counts.slice(l, mid).reduce((a, c) => a + c, 0);
      if (w * left <= b * d * m * (mid - l)) h = mid;
      else l = mid;
    }
    assert.equal(cut.shift, l);
    assert.ok(cut.decisions.length <= Math.ceil(Math.log2(w)));
  }
});
test('huge width needs only logarithmic tests; strict validation rejects invalid steps', () => {
  const a = certifyCanonicalGridCut({
    width: Number.MAX_SAFE_INTEGER,
    mode: 'axis-only',
    paths: [[[-1], [0], [1]]],
  });
  assert.ok(a.decisions.length <= 53);
  assert.equal(a.selectedCrossings, '0');
  assert.throws(
    () =>
      certifyCanonicalGridCut({
        width: 2,
        mode: 'axis-only',
        paths: [
          [
            [0, 0],
            [1, 1],
          ],
        ],
      }),
    /axis/,
  );
  assert.throws(
    () => certifyCanonicalGridCut({ width: 2, mode: 'axis-only', paths: [[[0], [2]]] }),
    /Nonlocal/,
  );
  assert.throws(
    () => certifyCanonicalGridCut({ width: 2, mode: 'axis-only', paths: [[[0]], [[0], [1]]] }),
    /horizon/,
  );
});
test('distinct labels and full basis endpoints retain complex interference across canonical partitions', () => {
  let s = 31;
  const rand = (n: number) => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) >>> 8) % n;
  const histories = Array.from({ length: 64 }, (_, i) => {
    const positions = [[0]];
    for (let t = 0; t < 8; t++) positions.push([positions[t]![0]! + rand(3) - 1]);
    return {
      id: String(i),
      endpoint: 'state-' + rand(7),
      positions,
      real: String(rand(7) - 3),
      imag: String(rand(7) - 3),
    };
  });
  const expected = new Map<string, [bigint, bigint]>();
  for (const h of histories) {
    const a = expected.get(h.endpoint) ?? [0n, 0n];
    expected.set(h.endpoint, [a[0] + BigInt(h.real), a[1] + BigInt(h.imag)]);
  }
  const target = [...expected.values()].reduce((sum, [a, b]) => sum + a * a + b * b, 0n);
  for (const width of [2, 3, 7, 13]) {
    const out = sumCanonicalGridHistories({
      width,
      mode: 'axis-only',
      histories,
      amplitudeDenominator: '11',
    });
    assert.equal(out.scaledSquaredAmplitudeSum, target.toString());
    assert.equal(out.squaredAmplitudeDenominator, '121');
  }
  assert.throws(
    () =>
      sumCanonicalGridHistories({
        width: 3,
        mode: 'axis-only',
        histories: [histories[0]!, histories[0]!],
        amplitudeDenominator: '1',
      }),
    /Duplicate/,
  );
});
