import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateHvecRepetition,
  type HvecPauliSite,
} from '../src/research/hvec-repetition-model.js';
const wt = (v: number) => {
  let n = 0;
  while (v) {
    v &= v - 1;
    n++;
  }
  return n;
};
const phaseReal = (e: number) => [1, 0, -1, 0][((e % 4) + 4) % 4]!;
function apply(word: readonly number[], state: number) {
  let out = state,
    phase = 0;
  for (const [q, p] of word.entries()) {
    const b = (state >> q) & 1;
    if (p === 1 || p === 2) out ^= 1 << q;
    if (p === 2) phase++;
    if (p === 2 || p === 3) phase += 2 * b;
  }
  return { state: out, phase };
}
function syndrome(state: number, n: number) {
  let s = 0;
  for (let q = 0; q < n - 1; q++) s |= (((state >> q) ^ (state >> (q + 1))) & 1) << q;
  return s;
}
function oracle(sites: readonly HvecPauliSite[], correctPhase: boolean) {
  const n = sites.length,
    all = (1 << n) - 1,
    matrix = Array.from({ length: 4 }, () => new Array<bigint>(4).fill(0n));
  const den = sites.reduce((a, s) => a * BigInt(s.denominator), 1n);
  const word = new Array<number>(n).fill(0);
  function visit(q: number, mass: bigint) {
    if (q < n) {
      const site = sites[q]!;
      for (const [k, v] of [site.i, site.x, site.y, site.z].entries())
        if (v > 0) {
          word[q] = k;
          visit(q + 1, mass * BigInt(v));
        }
      return;
    }
    // Build the two actual controlled-conjugation branches. The common
    // syndrome projector must survive on BOTH sides of the cross operator.
    const swap = word.map((p) => (p === 1 ? 3 : p === 3 ? 1 : p));
    const extra = 2 * word.filter((p) => p === 2).length;
    const s0 = syndrome(apply(word, 0).state, n),
      s1 = syndrome(apply(swap, 0).state, n);
    if (s0 !== s1) return;
    const candidates = Array.from({ length: all + 1 }, (_, i) => i)
      .filter((x) => syndrome(x, n) === s0)
      .sort((a, b) => wt(a) - wt(b));
    const k = candidates[0]!,
      correction = Array.from({ length: n }, (_, i) => ((k >> i) & 1 ? 2 : 0));
    const branches = [word, swap].map((w, branch) =>
      [0, all].map((input) => {
        const first = apply(w, input),
          last = apply(correction, first.state);
        assert.ok(last.state === 0 || last.state === all);
        return {
          state: last.state === all ? 1 : 0,
          phase: first.phase + last.phase + (branch === 1 ? extra : 0),
        };
      }),
    );
    const sign = correctPhase && wt(k) % 2 === 1 ? -1n : 1n;
    for (let col = 0; col < 4; col++)
      for (let row = 0; row < 4; row++) {
        let sum = 0;
        for (let j = 0; j < 2; j++) {
          const input = apply([col], j);
          for (const [a, b] of [
            [0, 1],
            [1, 0],
          ] as const) {
            const u = branches[a]![input.state]!,
              v = branches[b]![j]!;
            const out = apply([row], u.state);
            if (out.state === v.state)
              sum += phaseReal(input.phase + u.phase - v.phase + out.phase);
          }
        }
        matrix[row]![col]! += mass * sign * BigInt(sum);
      }
  }
  visit(0, 1n);
  return { matrix, den: 4n * den };
}
const site = (id: string, i: number, x: number, y: number, z: number) => ({
  id,
  i,
  x,
  y,
  z,
  denominator: i + x + y + z,
});
function eqFraction(r: { numerator: string; denominator: string }, n: bigint, d: bigint) {
  assert.equal(BigInt(r.numerator) * d, n * BigInt(r.denominator));
}
test('exact signed map agrees with independent physical Pauli-branch enumeration for heterogeneous odd codes and both phase policies', () => {
  let seed = 18;
  const next = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return ((seed >>> 8) % 17) + 1;
  };
  for (const n of [1, 3, 5])
    for (let trial = 0; trial < 6; trial++)
      for (const phaseCorrection of [false, true]) {
        const sites = Array.from({ length: n }, (_, i) =>
          site(String(i), next(), next(), next(), next()),
        );
        const ref = oracle(sites, phaseCorrection);
        const got = evaluateHvecRepetition({ sites, phaseCorrection, maxDenominatorBits: 128 });
        for (let row = 0; row < 4; row++)
          for (let col = 0; col < 4; col++)
            eqFraction(got.signedTransfer[row]![col]!, ref.matrix[row]![col]!, ref.den);
      }
});
test('three-site depolarizing benchmark retains exact signed residual including logical X/Z cross terms', () => {
  const sites = Array.from({ length: 3 }, (_, i) => site(String(i), 97, 1, 1, 1));
  const r = evaluateHvecRepetition({ sites, phaseCorrection: true, maxDenominatorBits: 128 });
  eqFraction(r.masses.correctablePureY, 940900n, 1_000_000n);
  eqFraction(r.masses.uncorrectablePureY, 292n, 1_000_000n);
  eqFraction(r.masses.logicalCross, 8n, 1_000_000n);
  eqFraction(r.signedNormalizer, 940608n, 1_000_000n);
  eqFraction(r.normalizedTransfer![3]![3]!, 941192n, 940608n);
  eqFraction(r.classical.bitMajorityFailure, 1184n, 1_000_000n);
  // The signed estimator can exceed a physical observable eigenvalue.
  assert.ok(
    BigInt(r.normalizedTransfer![3]![3]!.numerator) >
      BigInt(r.normalizedTransfer![3]![3]!.denominator),
  );
});
test('denominator collapse is refused, and removing syndrome phase increases overhead in a matched biased model', () => {
  const balanced = Array.from({ length: 3 }, (_, i) => site(String(i), 1, 0, 1, 0));
  const bad = evaluateHvecRepetition({
    sites: balanced,
    phaseCorrection: true,
    maxDenominatorBits: 128,
  });
  assert.equal(bad.status, 'nonpositive-signed-normalizer');
  assert.equal(bad.normalizedTransfer, null);
  assert.equal(bad.idealSquaredSamplingScale, null);
  const sites = Array.from({ length: 3 }, (_, i) => site(String(i), 9, 0, 1, 0));
  const good = evaluateHvecRepetition({ sites, phaseCorrection: true, maxDenominatorBits: 128 });
  const off = evaluateHvecRepetition({ sites, phaseCorrection: false, maxDenominatorBits: 128 });
  eqFraction(good.signedNormalizer, 944n, 1000n);
  eqFraction(off.signedNormalizer, 512n, 1000n);
  assert.notEqual(good.modelDigest, off.modelDigest);
});
test('odd distance, site identity, exact distribution and finite denominator budget are enforced', () => {
  const s = site('same', 1, 0, 0, 0);
  assert.throws(
    () => evaluateHvecRepetition({ sites: [s, s], phaseCorrection: true, maxDenominatorBits: 128 }),
    /odd/,
  );
  assert.throws(
    () =>
      evaluateHvecRepetition({ sites: [s, s, s], phaseCorrection: true, maxDenominatorBits: 128 }),
    /bounded/,
  );
  assert.throws(
    () =>
      evaluateHvecRepetition({
        sites: [{ ...s, denominator: 2 }],
        phaseCorrection: true,
        maxDenominatorBits: 128,
      }),
    /distribution/,
  );
  const huge = Array.from({ length: 3 }, (_, i) =>
    site(String(i), Number.MAX_SAFE_INTEGER, 0, 0, 0),
  );
  assert.throws(
    () => evaluateHvecRepetition({ sites: huge, phaseCorrection: true, maxDenominatorBits: 64 }),
    /budget/,
  );
});
