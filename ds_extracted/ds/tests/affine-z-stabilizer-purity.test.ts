import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  evaluateAffineZStabilizerPurity,
  evaluateStabilizerTableauZPurity,
  type AffineZPurityBudget,
  type ExactStabilizerPurity,
} from '../src/research/affine-z-stabilizer-purity.js';
import type { AffineZSupport, AffineZPhaseTerm } from '../src/research/affine-z-phase.js';
const budget: AffineZPurityBudget = {
  maxMonomialUpdates: 10000,
  maxFreeStates: 64,
  maxPhaseTermChecks: 10000,
  maxWalshButterflies: 10000,
  maxPauliMoments: 4096,
};
const full = (n: number): AffineZSupport => ({
  offset: '0'.repeat(n),
  generators: Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => (i === j ? '1' : '0')).join(''),
  ),
});
const term = (id: string, zMask: string, quarterTurns = 1): AffineZPhaseTerm => ({
  id,
  zMask,
  quarterTurns,
});
function exactRational(value: ExactStabilizerPurity | null, p: bigint, q: bigint) {
  assert.ok(value);
  assert.equal(value.sqrt2Numerator, '0');
  assert.equal(BigInt(value.rationalNumerator) * q, BigInt(value.denominator) * p);
}

test('exact symbolic purity for one and two independent pi/8 Z rotations', () => {
  const one = evaluateAffineZStabilizerPurity(full(1), [term('t', '1')], budget);
  assert.equal(one.status, 'exact-symbolic');
  assert.equal(one.method, 'integer-walsh');
  exactRational(one.exactPurity, 3n, 4n);
  assert.ok(Math.abs(one.approximateM2! - Math.log2(4 / 3)) < 1e-12);
  const two = evaluateAffineZStabilizerPurity(full(2), [term('a', '10'), term('b', '01')], budget);
  exactRational(two.exactPurity, 9n, 16n);
  assert.ok(Math.abs(two.approximateM2! - 2 * Math.log2(4 / 3)) < 1e-12);
  const parity = evaluateAffineZStabilizerPurity(full(2), [term('zz', '11')], {
    ...budget,
    maxMonomialUpdates: 1,
  });
  assert.equal(parity.action.status, 'undetermined-budget');
  exactRational(parity.exactPurity, 3n, 4n);
});

test('uses exact signed Bell tableau support and bypasses exponential work only with valid stabilizer proof', () => {
  const generators = [
    { xMask: '11', zMask: '00', phaseExponent: 0 },
    { xMask: '11', zMask: '11', phaseExponent: 2 },
  ];
  const nontrivial = evaluateStabilizerTableauZPurity(2, generators, [term('z', '10')], budget);
  assert.deepEqual(nontrivial.initialState.support, { offset: '01', generators: ['11'] });
  exactRational(nontrivial.purity.exactPurity, 3n, 4n);
  const global = evaluateStabilizerTableauZPurity(2, generators, [term('zz', '11', 4)], budget);
  assert.equal(global.purity.method, 'stabilizer-proof');
  exactRational(global.purity.exactPurity, 1n, 1n);
  assert.equal(global.purity.approximateM2, 0);
  const large = evaluateAffineZStabilizerPurity(full(128), [term('wide', '1'.repeat(128), 2)], {
    ...budget,
    maxFreeStates: 1,
  });
  assert.equal(large.method, 'stabilizer-proof');
  assert.equal(large.plan.freeStates, (1n << 128n).toString());
});

test('declines insufficient independent phase, butterfly or moment budgets without fabricating purity', () => {
  const terms = [term('a', '10'), term('b', '01')];
  for (const b of [
    { ...budget, maxFreeStates: 3 },
    { ...budget, maxPauliMoments: 15 },
    { ...budget, maxWalshButterflies: 15 },
    { ...budget, maxPhaseTermChecks: 7 },
  ]) {
    const result = evaluateAffineZStabilizerPurity(full(2), terms, b);
    assert.equal(result.status, 'budget-exceeded');
    assert.equal(result.exactPurity, null);
    assert.equal(result.approximateM2, null);
  }
  assert.throws(
    () => evaluateAffineZStabilizerPurity(full(1), terms, { ...budget, maxFreeStates: 0 }),
    /work budget/,
  );
});

/** Independent direct Pauli correlation sum on small free-coordinate states. */
function directPurity(support: AffineZSupport, terms: readonly AffineZPhaseTerm[]): number {
  const n = support.generators.length,
    d = 2 ** n;
  const parity = (v: string, w: string) =>
    [...v].reduce((p, b, i) => p ^ (Number(b) & Number(w[i])), 0);
  const phases = Array.from({ length: d }, (_, y) => {
    const x = [...support.offset]
      .map((b, i) =>
        String(
          support.generators.reduce((v, g, j) => v ^ ((y >> j) & 1 & Number(g[i])), Number(b)),
        ),
      )
      .join('');
    return (
      (terms.reduce((q, t) => q + (parity(x, t.zMask) ? -t.quarterTurns : t.quarterTurns), 0) *
        Math.PI) /
      8
    );
  });
  let total = 0;
  for (let a = 0; a < d; a++)
    for (let b = 0; b < d; b++) {
      let re = 0,
        im = 0;
      for (let y = 0; y < d; y++) {
        let odd = 0;
        for (let j = 0; j < n; j++) odd ^= (b >> j) & (y >> j) & 1;
        const angle = phases[y ^ a]! - phases[y]!,
          sign = odd ? -1 : 1;
        re += sign * Math.cos(angle);
        im += sign * Math.sin(angle);
      }
      total += ((re / d) ** 2 + (im / d) ** 2) ** 2;
    }
  return total / d;
}

test('cross-checks integer Walsh moments against independent direct Pauli expectations on affine supports', () => {
  let random = 123;
  const choice = (n: number) => {
    random = (Math.imul(random, 1664525) + 1013904223) >>> 0;
    return Math.floor((random * n) / 2 ** 32);
  };
  for (let trial = 0; trial < 18; trial++) {
    const n = 1 + (trial % 4);
    const support =
      trial % 2 === 0
        ? full(n)
        : {
            offset: Array.from({ length: n + 1 }, () => String(choice(2))).join(''),
            generators: full(n).generators.map((g) => g + String(choice(2))),
          };
    const terms = Array.from({ length: 1 + (trial % 9) }, (_, i) =>
      term(
        String(i),
        Array.from({ length: support.offset.length }, () => String(choice(2))).join(''),
        choice(31) - 15,
      ),
    );
    const result = evaluateAffineZStabilizerPurity(support, terms, budget);
    assert.equal(result.status, 'exact-symbolic');
    assert.ok(result.exactPurity);
    assert.equal(result.exactPurity.sqrt2Numerator, '0');
    const direct = directPurity(support, terms);
    assert.ok(
      Math.abs(result.approximatePurity! - direct) < 1e-10,
      `${result.approximatePurity} vs ${direct}`,
    );
    const exact =
      (Number(result.exactPurity.rationalNumerator) +
        Math.SQRT2 * Number(result.exactPurity.sqrt2Numerator)) /
      Number(result.exactPurity.denominator);
    assert.ok(Math.abs(exact - direct) < 1e-10);
  }
});

test('Galois tripling of quarter turns preserves purity because the added doubled rotations are Clifford', () => {
  const support = full(3);
  const terms = [
    term('a', '110', 1),
    term('b', '011', 3),
    term('c', '111', -5),
    term('d', '010', 2),
  ];
  const original = evaluateAffineZStabilizerPurity(support, terms, budget);
  const tripled = evaluateAffineZStabilizerPurity(
    support,
    terms.map((t) => ({ ...t, quarterTurns: 3 * t.quarterTurns })),
    budget,
  );
  assert.equal(original.method, 'integer-walsh');
  assert.deepEqual(original.exactPurity, tripled.exactPurity);
  assert.equal(original.exactPurity?.sqrt2Numerator, '0');
});
