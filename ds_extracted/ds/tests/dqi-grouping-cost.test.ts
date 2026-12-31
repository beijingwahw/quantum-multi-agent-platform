import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  planDqiGroupingCost,
  type DqiGroupingCostRequest,
} from '../src/research/dqi-grouping-cost.js';
const r: DqiGroupingCostRequest = {
  coordinates: 3,
  diagonalConstant: 1,
  parities: ['100', '010', '110', '001'].map((s) => ({ support: s, coefficient: 1 })),
  polynomial: [0, 1],
  maxArithmeticWork: 100000,
  maxTerms: 1000,
  projectedGatesPerAttempt: 30,
  groupedGatesPerCopy: 13,
};
const num = (x: { numerator: string; denominator: string }) =>
  Number(x.numerator) / Number(x.denominator);
test('injective degree-one support has optional reversible decoding, but projection still costs half', () => {
  const a = planDqiGroupingCost(r);
  assert.equal(a.rank, 3);
  assert.equal(a.kernelDimension, 1);
  assert.equal(a.formalTerms, 5);
  assert.equal(a.groupedTerms, 5);
  assert.equal(a.uniquePreimageOnActualSupport, true);
  assert.equal(num(a.projectionAcceptance), 0.5);
  assert.equal(num(a.projectedExpectedGatesPerCopy!), 60);
  assert.equal(a.winner, 'direct-grouping');
  assert.equal(a.completeLabelReplayCount, 8);
  const b = planDqiGroupingCost({ ...r, polynomial: [0, 0, 1] });
  assert.equal(b.uniquePreimageOnActualSupport, false);
  assert.ok(num(b.projectionAcceptance) > 0.5 && num(b.projectionAcceptance) <= 1);
});
test('exact destructive grouping may give a zero target rather than infinite retries disguised as preparation', () => {
  const a = planDqiGroupingCost({
    ...r,
    diagonalConstant: 0,
    parities: [
      { support: '100', coefficient: 1 },
      { support: '100', coefficient: -1 },
    ],
  });
  assert.equal(a.groupedNormSquared, '0');
  assert.equal(num(a.projectionAcceptance), 0);
  assert.equal(a.projectedExpectedGatesPerCopy, null);
  assert.equal(a.winner, 'no-nonzero-target');
});

test('32 independent exhaustive formal and grouped Parseval references match projection probability', () => {
  let seed = 47;
  const rand = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 8) % n;
  };
  for (let i = 0; i < 32; i++) {
    const t = 3 + (i % 5),
      q = 2 + (i % 3);
    const masks = Array.from({ length: t }, () => 1 + rand((1 << q) - 1)),
      cs = masks.map(() => rand(5) - 2 || 1);
    const polynomial = [1, rand(5) - 2, rand(3) - 1],
      c0 = rand(5) - 2;
    const a = planDqiGroupingCost({
      ...r,
      coordinates: q,
      diagonalConstant: c0,
      parities: masks.map((m, j) => ({
        support: m.toString(2).padStart(q, '0'),
        coefficient: cs[j]!,
      })),
      polynomial,
    });
    const p = (v: number) => BigInt(polynomial[0]! + polynomial[1]! * v + polynomial[2]! * v * v);
    let formal = 0n,
      grouped = 0n;
    const images = new Set<number>();
    for (let y = 0; y < 1 << t; y++) {
      let diag = c0,
        k = 0;
      for (let j = 0; j < t; j++) {
        const bit = (y >>> j) & 1;
        diag += (bit ? -1 : 1) * cs[j]!;
        if (bit) k ^= masks[j]!;
      }
      const v = p(diag);
      formal += v * v;
      images.add(k);
    }
    for (let x = 0; x < 1 << q; x++) {
      const diag = masks.reduce(
        (sum, m, j) => sum + (((m & x).toString(2).split('1').length - 1) % 2 ? -1 : 1) * cs[j]!,
        c0,
      );
      const v = p(diag);
      grouped += v * v;
    }
    formal /= 1n << BigInt(t);
    grouped /= 1n << BigInt(q);
    assert.equal(BigInt(a.rawNormSquared), formal);
    assert.equal(BigInt(a.groupedNormSquared), grouped);
    assert.equal(a.rank, Math.log2(images.size));
    assert.equal(
      BigInt(a.projectionAcceptance.numerator) * (1n << BigInt(t - a.rank)) * formal,
      BigInt(a.projectionAcceptance.denominator) * grouped,
    );
  }
});
