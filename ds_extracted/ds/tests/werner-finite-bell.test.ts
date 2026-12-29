import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateWernerFiniteBell as bell,
  certifyWernerFiniteLocalMixture as certify,
  type WernerFiniteMeasurement,
  type WernerFiniteBellRequest,
} from '../src/research/werner-finite-bell.js';
const pvm = (a: readonly [number, number, number]) => [
  { alpha: 5, beta: a },
  { alpha: 5, beta: a.map((v) => -v) as unknown as readonly [number, number, number] },
];
const fixture: WernerFiniteMeasurement = {
  contextId: 'rational-chsh',
  effectDenominator: 10,
  visibilityNumerator: 3,
  visibilityDenominator: 4,
  alice: [pvm([5, 0, 0]), pvm([0, 0, 5])],
  bob: [pvm([3, 0, 4]), pvm([3, 0, -4])],
};
const terms: Array<WernerFiniteBellRequest['terms'][number]> = [];
for (let x = 0; x < 2; x++)
  for (let y = 0; y < 2; y++)
    for (let a = 0; a < 2; a++)
      for (let b = 0; b < 2; b++)
        terms.push({
          x,
          y,
          a,
          b,
          coefficient: -(x === 1 && y === 1 ? -1 : 1) * (a === b ? 1 : -1),
        });
test('rational CHSH finite witness has exact classical bound and visibility crossing', () => {
  const r = bell({ ...fixture, terms, maxDeterministicAssignments: 4, maxWork: 100 });
  assert.equal(r.localBound, '2');
  assert.equal(r.violatesLocalBound, true);
  assert.equal(Number(r.quantumScore.numerator) / Number(r.quantumScore.denominator), 2.1);
  assert.equal(
    Number(r.visibilityCrossing!.numerator) / Number(r.visibilityCrossing!.denominator),
    5 / 7,
  );
  const lower = bell({
    ...fixture,
    visibilityNumerator: 7,
    visibilityDenominator: 10,
    terms,
    maxDeterministicAssignments: 4,
    maxWork: 100,
  });
  assert.equal(lower.violatesLocalBound, false);
  const budget = bell({ ...fixture, terms, maxDeterministicAssignments: 3, maxWork: 100 });
  assert.equal(budget.status, 'budget-exceeded');
  assert.equal(budget.localBound, null);
});
test('explicit setting-independent mixture verifies every finite joint probability, not universal locality', () => {
  const p = { ...fixture, visibilityNumerator: 1, visibilityDenominator: 2, bob: fixture.alice };
  const strategies = Array.from({ length: 16 }, (_, k) => {
    const alice = [k & 1, (k >> 1) & 1],
      bob = [(k >> 2) & 1, (k >> 3) & 1];
    return { alice, bob, weightNumerator: alice.every((x, i) => x !== bob[i]) ? 5 : 1 };
  });
  const a = certify({ ...p, strategies, weightDenominator: 32, maxWork: 100 });
  assert.equal(a.finiteExperimentLocalCertificate, true);
  assert.equal(a.checkedJointProbabilities, 16);
  const b = certify({
    ...p,
    visibilityNumerator: 3,
    visibilityDenominator: 4,
    strategies,
    weightDenominator: 32,
    maxWork: 100,
  });
  assert.equal(b.finiteExperimentLocalCertificate, false);
  assert.ok(b.mismatch);
});
test('invalid or incomplete POVM and duplicate deterministic responses fail closed', () => {
  assert.throws(
    () =>
      bell({
        ...fixture,
        alice: [[...pvm([6, 0, 0])]],
        terms: [],
        maxDeterministicAssignments: 4,
        maxWork: 100,
      }),
    /Nonpositive/,
  );
  assert.throws(
    () =>
      bell({
        ...fixture,
        alice: [[{ alpha: 1, beta: [0, 0, 0] }]],
        terms: [],
        maxDeterministicAssignments: 4,
        maxWork: 100,
      }),
    /Incomplete/,
  );
  const s = { alice: [0, 0], bob: [0, 0], weightNumerator: 1 };
  assert.throws(
    () => certify({ ...fixture, strategies: [s, s], weightDenominator: 2, maxWork: 100 }),
    /Duplicate/,
  );
});

test('independent full strategy census agrees with asymmetric best-response enumeration', () => {
  let state = 41286;
  const random = () => (((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) >>> 16) % 11) - 5;
  for (let k = 0; k < 48; k++) {
    const alice = [...fixture.alice, pvm([0, 5, 0])],
      bob = fixture.bob;
    const t = Array.from({ length: 3 * 2 * 2 * 2 }, (_, i) => ({
      x: Math.floor(i / 8),
      y: Math.floor(i / 4) % 2,
      a: Math.floor(i / 2) % 2,
      b: i % 2,
      coefficient: random(),
    }));
    const r = bell({
      ...fixture,
      alice,
      bob,
      terms: t,
      maxDeterministicAssignments: 4,
      maxWork: 200,
    });
    let best = -Infinity;
    for (let i = 0; i < 8; i++)
      for (let j = 0; j < 4; j++)
        best = Math.max(
          best,
          t.reduce(
            (sum, e) =>
              sum + (((i >> e.x) & 1) === e.a && ((j >> e.y) & 1) === e.b ? e.coefficient : 0),
            0,
          ),
        );
    assert.equal(Number(r.localBound), best);
    assert.equal(
      r.bellDigest,
      bell({
        ...fixture,
        alice,
        bob,
        terms: [...t].reverse(),
        maxDeterministicAssignments: 4,
        maxWork: 200,
      }).bellDigest,
    );
  }
});
