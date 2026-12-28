import assert from 'node:assert/strict';
import { test } from 'node:test';
import { reduceAffineZPhases } from '../src/research/affine-z-phase.js';
const budget = { maxSupportStates: 32, maxParityChecks: 1024 };
const term = (id: string, zMask: string, quarterTurns: number) => ({ id, zMask, quarterTurns });
const mod = (x: number) => ((x % 16) + 16) % 16;

test('Bell-pair support merges equal characters and removes constant interactions', () => {
  const r = reduceAffineZPhases(
    { offset: '00', generators: ['11'] },
    [term('a', '10', 1), term('b', '01', -1), term('c', '11', 3)],
    budget,
  );
  assert.equal(r.status, 'global-only');
  assert.equal(r.effectiveGlobalQuarterTurns, 3);
  assert.deepEqual(r.restrictedRotations, []);
  assert.equal(r.checkedSupportStates, 0);
  const shifted = reduceAffineZPhases(
    { offset: '01', generators: ['11'] },
    [term('a', '10', 5), term('b', '01', 5), term('c', '11', 3)],
    budget,
  );
  assert.equal(shifted.status, 'global-only');
  assert.equal(shifted.effectiveGlobalQuarterTurns, 13);
  assert.deepEqual(
    shifted.terms.map((x) => x.signedQuarterTurns),
    [5, 11, 13],
  );
});

test('checks modular cancellations across different characters, not only matching masks', () => {
  const support = { offset: '00', generators: ['10', '01'] };
  const terms = [term('a', '10', 4), term('b', '01', 4), term('c', '11', 4)];
  const r = reduceAffineZPhases(support, terms, budget);
  assert.equal(r.restrictedRotations.length, 3);
  assert.equal(r.status, 'global-only');
  assert.equal(r.effectiveGlobalQuarterTurns, 12);
  assert.equal(r.checkedSupportStates, 4);
  const unknown = reduceAffineZPhases(support, terms, { ...budget, maxSupportStates: 3 });
  assert.equal(unknown.status, 'undetermined-budget');
  assert.equal(unknown.effectiveGlobalQuarterTurns, null);
  const varying = reduceAffineZPhases(support, [term('t', '10', 1)], budget);
  assert.equal(varying.status, 'non-global');
  assert.deepEqual(varying.witness, {
    freeWord: '10',
    referenceQuarterTurns: 1,
    observedQuarterTurns: 15,
  });
});

test('full restricted phase algebra agrees with independent enumeration on every occupied basis word', () => {
  const support = { offset: '1010', generators: ['1100', '0110', '0001'] };
  const terms = [
    term('a', '1100', -5),
    term('b', '0001', 7),
    term('c', '1111', 16),
    term('d', '1100', 13),
    term('e', '1010', 8),
    term('f', '0000', -3),
    term('g', '1011', 6),
  ];
  const r = reduceAffineZPhases(support, terms, budget);
  const parity = (a: string, b: string) =>
    [...a].filter((v, i) => v === '1' && b[i] === '1').length % 2;
  for (let y = 0; y < 8; y++) {
    const free = Array.from({ length: 3 }, (_, i) => String((y >> i) & 1)).join('');
    const physical = [...support.offset]
      .map((x, i) =>
        String(
          support.generators.reduce(
            (b, row, j) => b ^ (Number(free[j]) & Number(row[i])),
            Number(x),
          ),
        ),
      )
      .join('');
    const original = mod(
      terms.reduce(
        (acc, t) => acc + (parity(t.zMask, physical) ? -t.quarterTurns : t.quarterTurns),
        0,
      ),
    );
    const reduced = mod(
      r.restrictedRotations.reduce(
        (acc, t) => acc + (parity(t.freeMask, free) ? -t.quarterTurns : t.quarterTurns),
        r.globalQuarterTurns,
      ),
    );
    assert.equal(original, reduced);
  }
});

test('rejects invalid affine geometry and malformed or duplicate rotation evidence', () => {
  const support = { offset: '00', generators: ['10', '01'] };
  assert.throws(
    () => reduceAffineZPhases({ ...support, generators: ['10', '10'] }, [], budget),
    /independent/,
  );
  assert.throws(
    () => reduceAffineZPhases({ ...support, generators: ['00'] }, [], budget),
    /independent/,
  );
  assert.throws(() => reduceAffineZPhases(support, [term('a', '1', 2)], budget), /mask/);
  assert.throws(
    () => reduceAffineZPhases(support, [term('a', '10', 0.5)], budget),
    /rotation term/,
  );
  assert.throws(
    () => reduceAffineZPhases(support, [term('a', '10', 2), term('a', '01', 3)], budget),
    /duplicate/,
  );
  assert.throws(
    () => reduceAffineZPhases(support, [], { ...budget, maxSupportStates: 0 }),
    /budget/,
  );
});

test('retains odd-parity global i and rejects deleting it under external control', () => {
  const support = { offset: '01', generators: ['11'] };
  const result = reduceAffineZPhases(
    support,
    [term('same-z1', '10', 4), term('same-z2', '01', 4), term('zz', '11', 4)],
    budget,
  );
  assert.equal(result.scope, 'declared-affine-support-uncontrolled');
  assert.deepEqual(result.support, support);
  assert.equal(result.status, 'global-only');
  assert.equal(result.effectiveGlobalQuarterTurns, 12);
  // Independent |+> control calculation: (|0> + i|1>)/sqrt(2).
  // The observable X-basis probability differs from the incorrectly dropped phase.
  const theta = -(Math.PI / 8) * result.effectiveGlobalQuarterTurns;
  const plusProbability = ((1 + Math.cos(theta)) ** 2 + Math.sin(theta) ** 2) / 4;
  assert.ok(Math.abs(plusProbability - 0.5) < 1e-12);
  assert.equal((1 + 1) ** 2 / 4, 1);
  assert.throws(
    () => reduceAffineZPhases(support, [{ ...term('zz', '11', 4), control: 2 as never }], budget),
    /controlled phase/,
  );
});
