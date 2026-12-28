import assert from 'node:assert/strict';
import { test } from 'node:test';
import { classifyAffineZStabilizerAction } from '../src/research/affine-z-stabilizer.js';
import type { AffineZPhaseTerm, AffineZSupport } from '../src/research/affine-z-phase.js';
const term = (id: string, zMask: string, quarterTurns = 1): AffineZPhaseTerm => ({
  id,
  zMask,
  quarterTurns,
});
const full = (n: number): AffineZSupport => ({
  offset: '0'.repeat(n),
  generators: Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => (i === j ? '1' : '0')).join(''),
  ),
});
const allNonzero = (n: number) =>
  Array.from({ length: 2 ** n - 1 }, (_, i) =>
    term(String(i + 1), Array.from({ length: n }, (_, j) => String(((i + 1) >> j) & 1)).join('')),
  );

test('certifies scalar and Clifford-only actions without exponential enumeration', () => {
  const support = { offset: '01', generators: ['11'] };
  const global = classifyAffineZStabilizerAction(support, [term('a', '10'), term('b', '01')], 1);
  assert.equal(global.status, 'stabilizer-preserving');
  assert.equal(global.restriction.status, 'global-only');
  const clifford = classifyAffineZStabilizerAction(
    full(128),
    [term('wide', '1'.repeat(128), 2)],
    1,
  );
  assert.equal(clifford.status, 'stabilizer-preserving');
  assert.equal(clifford.proof, 'even-rotations');
  assert.equal(clifford.checkedMonomialUpdates, 0);
  assert.equal(clifford.restriction.plannedSupportStates, (1n << 128n).toString());
});

test('reports exact linear, quadratic, and cubic obstructions, not merely non-global phase', () => {
  const linear = classifyAffineZStabilizerAction(full(1), allNonzero(1), 100);
  assert.deepEqual(linear.witness, {
    freeIndices: [0],
    coefficientModulo16: 14,
    requiredDivisor: 4,
  });
  const quadratic = classifyAffineZStabilizerAction(full(2), allNonzero(2), 100);
  assert.deepEqual(quadratic.witness, {
    freeIndices: [0, 1],
    coefficientModulo16: 4,
    requiredDivisor: 8,
  });
  const cubic = classifyAffineZStabilizerAction(full(3), allNonzero(3), 100);
  assert.deepEqual(cubic.witness, {
    freeIndices: [0, 1, 2],
    coefficientModulo16: 8,
    requiredDivisor: 16,
  });
  for (const result of [linear, quadratic, cubic])
    assert.equal(result.status, 'nonstabilizer-generating');
});

test('certifies cancellations between odd rotations even when individual rotations are non-Clifford', () => {
  const result = classifyAffineZStabilizerAction(full(4), allNonzero(4), 100);
  assert.equal(result.status, 'stabilizer-preserving');
  assert.equal(result.proof, 'modular-polynomial');
  assert.equal(result.checkedMonomialUpdates, 64);
  assert.equal(result.plannedMonomialUpdates, '64');
  const budget = classifyAffineZStabilizerAction(full(4), allNonzero(4), 63);
  assert.equal(budget.status, 'undetermined-budget');
  assert.equal(budget.checkedMonomialUpdates, 0);
  assert.throws(() => classifyAffineZStabilizerAction(full(4), allNonzero(4), 0), /budget/);
});

/** Independent amplitude test: characterize stabilizer phases by single-bit ratios
 * and pair coefficients, then compare every enumerated free word. */
function directStabilizer(support: AffineZSupport, terms: readonly AffineZPhaseTerm[]): boolean {
  const n = support.generators.length;
  const mod16 = (x: number) => ((x % 16) + 16) % 16;
  const parity = (mask: string, word: number) =>
    [...mask].reduce((p, v, i) => p ^ (Number(v) & ((word >> i) & 1)), 0);
  const maskOf = (row: string) => [...row].reduce((v, bit, i) => v | (Number(bit) << i), 0);
  const phase = (word: number) => {
    let physical = maskOf(support.offset);
    support.generators.forEach((row, i) => {
      if ((word >> i) & 1) physical ^= maskOf(row);
    });
    return mod16(
      terms.reduce((p, t) => p + (parity(t.zMask, physical) ? -t.quarterTurns : t.quarterTurns), 0),
    );
  };
  const relative = Array.from({ length: 2 ** n }, (_, word) => mod16(phase(word) - phase(0)));
  if (relative.some((v) => v % 4 !== 0)) return false;
  const linear = Array.from({ length: n }, (_, i) => relative[1 << i]!);
  const pairs: Array<{ i: number; j: number; value: number }> = [];
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++) {
      const value = mod16(relative[(1 << i) | (1 << j)]! - linear[i]! - linear[j]!);
      if (value % 8 !== 0) return false;
      pairs.push({ i, j, value });
    }
  return relative.every(
    (value, word) =>
      value ===
      mod16(
        linear.reduce((p, c, i) => p + ((word >> i) & 1) * c, 0) +
          pairs.reduce((p, c) => p + ((word >> c.i) & (word >> c.j) & 1 ? c.value : 0), 0),
      ),
  );
}

test('cross-checks polynomial certificates against every amplitude of deterministic small instances', () => {
  let rng = 17;
  const choice = (n: number) => {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
    return Math.floor((rng / 2 ** 32) * n);
  };
  for (let trial = 0; trial < 80; trial++) {
    const n = 1 + (trial % 5);
    const support =
      trial % 2 === 0
        ? full(n)
        : {
            offset: Array.from({ length: n + 2 }, () => String(choice(2))).join(''),
            generators: full(n).generators.map(
              (row) => row + String(choice(2)) + String(choice(2)),
            ),
          };
    const terms = Array.from({ length: 1 + (trial % 11) }, (_, i) =>
      term(
        String(i),
        Array.from({ length: support.offset.length }, () => String(choice(2))).join(''),
        choice(31) - 15,
      ),
    );
    const result = classifyAffineZStabilizerAction(support, terms, 1000);
    assert.equal(result.status === 'stabilizer-preserving', directStabilizer(support, terms));
    assert.notEqual(result.status, 'undetermined-budget');
  }
});

test('finds a one-coordinate obstruction on a 128-dimensional affine support without visiting 2^128 words', () => {
  const result = classifyAffineZStabilizerAction(
    full(128),
    [term('local', '1' + '0'.repeat(127), 1)],
    1,
  );
  assert.equal(result.status, 'nonstabilizer-generating');
  assert.equal(result.checkedMonomialUpdates, 1);
  assert.equal(result.restriction.checkedSupportStates, 0);
  assert.deepEqual(result.witness, {
    freeIndices: [0],
    coefficientModulo16: 14,
    requiredDivisor: 4,
  });
});
