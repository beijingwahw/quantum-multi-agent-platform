import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluateExactRelaxationCollectionMemoryProfile } from '../src/research/exact-relaxation-collection-memory-profile.js';
import { verifyExactRelaxationCollectionMemoryProfile } from '../src/research/exact-relaxation-collection-memory-profile-replay.js';
test('rational worst-case cyclic channel matches sharp collection rank at every reset', () => {
  for (const D of [2, 3, 4, 8, 16, 32, 64]) {
    const r = {
      inaccessibleDimension: D,
      portDimension: 2,
      resets: 2 * D + 2,
      maximumProfileRows: 256,
    };
    const p = evaluateExactRelaxationCollectionMemoryProfile(r);
    assert.ok(p.certificate);
    assert.equal(p.certificate.rows[0]?.fullResetKrausRank, 2);
    assert.equal(p.certificate.rows[2 * D - 2]?.fullResetKrausRank, 2 * (D * D - D + 1));
    assert.equal(p.certificate.maximumCoherentMemoryDimension, 2 * (D * D - D + 1));
    assert.equal(p.certificate.minimumQubitCells, Math.ceil(Math.log2(2 * (D * D - D + 1))));
    assert.equal(
      verifyExactRelaxationCollectionMemoryProfile(r, p).status,
      'verified-exact-relaxation-collection-memory-profile',
    );
    const bad = structuredClone(p);
    bad.certificate.rows[0]!.reducedKrausRank = 0;
    assert.equal(verifyExactRelaxationCollectionMemoryProfile(r, bad).status, 'proof-mismatch');
  }
});
test('short trajectory requires less than saturation, and exact powers avoid numerical ceil', () => {
  const r = { inaccessibleDimension: 8, portDimension: 3, resets: 2, maximumProfileRows: 4 };
  const p = evaluateExactRelaxationCollectionMemoryProfile(r);
  assert.ok(p.certificate);
  assert.equal(p.certificate.maximumCoherentMemoryDimension, 6);
  assert.equal(p.certificate.minimumIdenticalPortCells, 2);
  assert.equal(p.certificate.saturationReached, false);
  assert.equal(
    verifyExactRelaxationCollectionMemoryProfile(r, p).status,
    'verified-exact-relaxation-collection-memory-profile',
  );
  assert.equal(
    evaluateExactRelaxationCollectionMemoryProfile({ ...r, maximumProfileRows: 1 }).status,
    'collection-memory-profile-work-withheld',
  );
});
test('full enumeration of actual rational Kraus words reproduces intermediate ranks for dimensions two through five', () => {
  const gcd = (a: bigint, b: bigint): bigint => {
    a = a < 0n ? -a : a;
    b = b < 0n ? -b : b;
    while (b) {
      const c = a % b;
      a = b;
      b = c;
    }
    return a;
  };
  const rank = (words: bigint[][]) => {
    const pivots = new Map<number, bigint[]>();
    for (const input of words) {
      let v = input.slice();
      for (const [i, base] of pivots) {
        if (v[i] === 0n) continue;
        const x = v[i]!,
          y = base[i]!;
        v = v.map((a, j) => a * y - x * base[j]!);
        const g = v.reduce(gcd, 0n);
        if (g > 1n) v = v.map((a) => a / g);
      }
      const index = v.findIndex((x) => x !== 0n);
      if (index >= 0) pivots.set(index, v);
    }
    return pivots.size;
  };
  for (const D of [2, 3, 4, 5]) {
    const r = {
        inaccessibleDimension: D,
        portDimension: 2,
        resets: 2 * D - 1,
        maximumProfileRows: 32,
      },
      p = evaluateExactRelaxationCollectionMemoryProfile(r);
    assert.ok(p.certificate);
    let words: bigint[][] = [
      Array.from({ length: D * D }, (_, i) => (Math.floor(i / D) === i % D ? 1n : 0n)),
    ];
    for (const row of p.certificate.rows) {
      assert.equal(rank(words), row.reducedKrausRank);
      const next: bigint[][] = [];
      for (const w of words) {
        const T = Array<bigint>(D * D).fill(0n),
          Q = Array<bigint>(D * D).fill(0n);
        for (let j = 0; j < D; j++) {
          T[j] = 3n * w[j]!;
          Q[j] = Q[D + j] = 2n * w[D + j]!;
          for (let i = 1; i < D; i++)
            T[(i === D - 1 ? 1 : i + 1) * D + j] = (i === 1 ? 1n : 3n) * w[i * D + j]!;
        }
        next.push(T, Q);
      }
      words = next;
    }
  }
});
