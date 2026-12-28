import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  evaluateSymmetryDistance,
  compareSymmetryErrorBudget,
} from '../src/research/symmetry-diamond-floor.js';
const approx = (a: number, b: number) =>
  assert.ok(Math.abs(a - b) < 1e-12, String(a) + ' != ' + String(b));
test('CCZ and small-angle three-qubit target reproduce exact symbolic and numeric floors', () => {
  const ccz = evaluateSymmetryDistance(
    {
      kind: 'diagonal-phase-polynomial',
      qubits: 3,
      phaseDenominator: 1,
      terms: [{ support: [0, 1, 2], phaseNumerator: 1 }],
    },
    2,
  );
  assert.equal(ccz.chiPrincipalPhaseNumerator, '1');
  approx(ccz.coherentDiamondFloorApprox, 2 * Math.sin(Math.PI / 8));
  approx(ccz.mixedUnitaryDiamondFloorApprox, 2 * Math.sin(Math.PI / 8) ** 2);
  assert.equal(ccz.membership, 'excluded');
  assert.equal(ccz.symbolicFloor.denominator, '8');
  approx(ccz.chordMixture!.secondProbabilityApprox, 0.5);
  assert.equal(ccz.chordMixture?.bothAlternatingInvariantsZero, true);
  const small = evaluateSymmetryDistance(
    {
      kind: 'diagonal-phase-polynomial',
      qubits: 3,
      phaseDenominator: 4,
      terms: [{ support: [0, 1, 2], phaseNumerator: 1 }],
    },
    2,
  );
  approx(
    small.mixedUnitaryDiamondFloorApprox,
    2 * Math.sin(Math.PI / 32) * Math.sin((7 * Math.PI) / 32),
  );
  const p = small.chordMixture!.secondProbabilityApprox,
    alpha = Math.PI / 32,
    beta = (7 * Math.PI) / 32;
  approx(
    Math.hypot(
      (1 - p) * Math.cos(2 * alpha) + p * Math.cos(2 * beta) - 1,
      (1 - p) * Math.sin(2 * alpha) - p * Math.sin(2 * beta),
    ),
    small.mixedUnitaryDiamondFloorApprox,
  );
});
test('iSWAP exchange is not reachable by one-local charge-conserving gates despite zero alternating defect', () => {
  const r = evaluateSymmetryDistance(
    {
      kind: 'charge-preserving-monomial',
      qubits: 2,
      phaseDenominator: 2,
      permutation: [0, 2, 1, 3],
      basisPhaseNumerators: [0, 1, 1, 0],
    },
    1,
  );
  assert.equal(r.chiPrincipalPhaseNumerator, '0');
  assert.equal(r.membership, 'excluded');
  assert.equal(r.coherentDiamondFloorApprox, 2);
  assert.equal(r.mixedUnitaryDiamondFloorApprox, 2);
  assert.equal(r.chordMixture, null);
});
test('k-local phases obey every necessary Krawtchouk law; zero defect is not sufficient at smaller k', () => {
  const r = evaluateSymmetryDistance(
    {
      kind: 'diagonal-phase-polynomial',
      qubits: 8,
      phaseDenominator: 13,
      terms: [
        { support: [], phaseNumerator: 5 },
        { support: [0], phaseNumerator: 3 },
        { support: [3, 6], phaseNumerator: -4 },
      ],
    },
    2,
  );
  assert.ok(r.necessaryKrawtchoukLaws.every((l) => l.satisfied));
  assert.equal(r.membership, 'necessary-laws-only');
  const nonLocal = evaluateSymmetryDistance(
    {
      kind: 'diagonal-phase-polynomial',
      qubits: 4,
      phaseDenominator: 7,
      terms: [{ support: [0, 1, 2], phaseNumerator: 1 }],
    },
    2,
  );
  assert.equal(nonLocal.chiPrincipalPhaseNumerator, '0');
  assert.equal(nonLocal.membership, 'excluded');
  assert.equal(nonLocal.necessaryKrawtchoukLaws[0]?.satisfied, false);
});
test('compact polynomial matches independent explicit basis determinant enumeration on 30 seeded circuits', () => {
  let state = 624;
  const draw = (n: number) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return (state >>> 8) % n;
  };
  for (let i = 0; i < 30; i++) {
    const n = 2 + draw(5),
      phaseDenominator = 1 + draw(13),
      terms = Array.from({ length: 5 }, () => ({
        support: Array.from({ length: n }, (_, j) => j).filter(() => draw(2) === 0),
        phaseNumerator: draw(17) - 8,
      }));
    const a = evaluateSymmetryDistance(
      { kind: 'diagonal-phase-polynomial', qubits: n, phaseDenominator, terms },
      n - 1,
    );
    const permutation = Array.from({ length: 2 ** n }, (_, j) => j),
      basisPhaseNumerators = permutation.map((x) =>
        terms.reduce(
          (sum, t) => sum + (t.support.every((j) => (x & (1 << j)) !== 0) ? t.phaseNumerator : 0),
          0,
        ),
      );
    const b = evaluateSymmetryDistance(
      {
        kind: 'charge-preserving-monomial',
        qubits: n,
        phaseDenominator,
        permutation,
        basisPhaseNumerators,
      },
      n - 1,
    );
    assert.deepEqual(a.sectorDeterminantPhaseNumerators, b.sectorDeterminantPhaseNumerators);
    assert.equal(a.chiPrincipalPhaseNumerator, b.chiPrincipalPhaseNumerator);
  }
});
test('global phase cancels, large symbolic targets avoid exponential basis allocation and invalid permutation is rejected', () => {
  const r = evaluateSymmetryDistance(
    {
      kind: 'diagonal-phase-polynomial',
      qubits: 100,
      phaseDenominator: 1,
      terms: [
        { support: [], phaseNumerator: 7 },
        { support: Array.from({ length: 100 }, (_, j) => j), phaseNumerator: 1 },
      ],
    },
    99,
  );
  assert.equal(r.dimension, (1n << 100n).toString());
  assert.equal(r.chiPrincipalPhaseNumerator, '1');
  assert.ok(r.coherentDiamondFloorApprox > 0);
  assert.throws(
    () =>
      evaluateSymmetryDistance(
        {
          kind: 'charge-preserving-monomial',
          qubits: 2,
          phaseDenominator: 1,
          permutation: [1, 0, 2, 3],
          basisPhaseNumerators: [0, 0, 0, 0],
        },
        1,
      ),
    /non-charge/,
  );
});

test('directed floors classify error budgets without treating necessary-only results as attainable', () => {
  const t = {
    kind: 'diagonal-phase-polynomial' as const,
    qubits: 3,
    phaseDenominator: 1,
    terms: [{ support: [0, 1, 2], phaseNumerator: 1 }],
  };
  assert.equal(
    compareSymmetryErrorBudget(t, 2, 'coherent', 7, 10).verdict,
    'impossible-under-declared-symmetry-class',
  );
  assert.equal(
    compareSymmetryErrorBudget(t, 2, 'mixed-unitary', 3, 10).verdict,
    'theorem-optimum-within-budget',
  );
  assert.equal(
    compareSymmetryErrorBudget(t, 1, 'coherent', 1, 1).verdict,
    'necessary-bound-does-not-rule-out',
  );
  const r = evaluateSymmetryDistance(t, 2),
    p = r.chordMixture!.secondProbabilityEnclosure;
  assert.equal(2n * BigInt(p.lower.numerator) <= BigInt(p.lower.denominator), true);
  assert.equal(2n * BigInt(p.upper.numerator) >= BigInt(p.upper.denominator), true);
  const large = evaluateSymmetryDistance(
    {
      ...t,
      qubits: 128,
      phaseDenominator: 1_000_000_000_000,
      terms: [{ support: Array.from({ length: 128 }, (_, i) => i), phaseNumerator: 1 }],
    },
    127,
  );
  assert.ok(BigInt(large.coherentDiamondFloorEnclosure.lowerNumerator) > 0n);
  assert.ok(BigInt(large.mixedUnitaryDiamondFloorEnclosure.lowerNumerator) > 0n);
});
