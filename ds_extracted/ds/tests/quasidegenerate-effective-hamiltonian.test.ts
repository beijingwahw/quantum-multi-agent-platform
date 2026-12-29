import { test } from 'node:test';
import assert from 'node:assert/strict';
import { certifyQuasidegenerateEffectiveHamiltonian as cert } from '../src/research/quasidegenerate-effective-hamiltonian.js';
const f = (numerator: string | number, denominator: string | number = 1) => ({
  numerator,
  denominator,
});
const r = (numerator: string, denominator = '1') => ({ numerator, denominator });
const case2 = {
  bareEnergies: [f(0), f(4)],
  perturbation: [
    [f(0), f(1)],
    [f(1), f(0)],
  ],
  targetBasis: [0],
  order: 4,
  couplingScale: f(1, 8),
};
test('two-level exactly solvable avoided crossing reproduces nonzero second and fourth order shifts', () => {
  const x = cert(case2);
  assert.deepEqual(
    x.effectiveHamiltonianCoefficients.map((h) => h[0]![0]),
    [r('0'), r('0'), r('-1', '4'), r('0'), r('1', '64')],
  );
  assert.deepEqual(x.dressedBasisCoefficients[1]?.[1]?.[0], r('-1', '4'));
  assert.deepEqual(x.dressedBasisCoefficients[2]?.[0]?.[0], r('-1', '32'));
  assert.equal(x.formalBlockAndOrthogonalityVerifiedThroughOrder, 4);
  assert.ok(x.eigenvalueDistanceSquaredUpper);
  const q = (a: { numerator: string; denominator: string }) =>
    Number(a.numerator) / Number(a.denominator);
  const actual = 2 - Math.sqrt(4 + 1 / 64);
  assert.ok(
    (actual - q(x.effectiveHamiltonian[0]![0]!)) ** 2 <= q(x.eigenvalueDistanceSquaredUpper),
  );
  assert.equal(x.perturbationSeriesConvergenceCertified, false);
});
test('complete three-way matched resonance retains all target states without an artificial external denominator', () => {
  const x = cert({
    bareEnergies: [f(2), f(2), f(2)],
    perturbation: [
      [f(0), f(1), f(0)],
      [f(1), f(0), f(1)],
      [f(0), f(1), f(0)],
    ],
    targetBasis: [2, 1, 0],
    order: 3,
    couplingScale: f(1, 3),
  });
  assert.deepEqual(x.minimumTargetExternalBareSeparation, null);
  assert.deepEqual(x.effectiveHamiltonian, [
    [r('2'), r('1', '3'), r('0')],
    [r('1', '3'), r('2'), r('1', '3')],
    [r('0'), r('1', '3'), r('2')],
  ]);
  assert.deepEqual(x.gramDefectOperatorNormUpper, r('0'));
  assert.deepEqual(x.eigenvalueDistanceSquaredUpper, r('0'));
});
test('nearby external degenerate state, nonsymmetric perturbation, and budget overrun fail closed', () => {
  assert.throws(() => cert({ ...case2, bareEnergies: [f(0), f(0)] }), /separation/);
  assert.throws(
    () =>
      cert({
        ...case2,
        perturbation: [
          [f(0), f(1)],
          [f(2), f(0)],
        ],
      }),
    /symmetric/,
  );
  assert.throws(() => cert({ ...case2, targetBasis: [0, 0] }), /census/);
  assert.throws(() => cert({ ...case2, maxWork: 1 }), /work/);
  const strong = cert({ ...case2, couplingScale: f(100) });
  assert.equal(strong.eigenvalueDistanceSquaredUpper, null);
  assert.equal(strong.oneToOneEigenvalueMatchingCertified, false);
});
test('nondegenerate target basis and external couplings yield symmetric exact off-diagonal shifts', () => {
  const x = cert({
    bareEnergies: [f(0), f(1), f(4)],
    perturbation: [
      [f(0), f(2), f(1)],
      [f(2), f(0), f(3)],
      [f(1), f(3), f(1)],
    ],
    targetBasis: [0, 1],
    order: 4,
    couplingScale: f(1, 10),
  });
  assert.deepEqual(x.effectiveHamiltonianCoefficients[2], [
    [r('-1', '4'), r('-7', '8')],
    [r('-7', '8'), r('-3')],
  ]);
  assert.equal(x.formalBlockAndOrthogonalityVerifiedThroughOrder, 4);
});

test('closed evolution transport includes bare/dressed mismatch and admits the tighter direct bound at zero time', () => {
  const zero = cert({ ...case2, evolutionTime: f(0) });
  assert.deepEqual(zero.transport?.bareEvolutionOperatorErrorSquaredUpper, r('0'));
  const early = cert({ ...case2, evolutionTime: f(1, 2) });
  const late = cert({ ...case2, evolutionTime: f(20) });
  assert.ok(early.transport && late.transport);
  assert.deepEqual(
    early.transport.bareEvolutionOperatorErrorSquaredUpper,
    early.transport.directBareOperatorErrorSquaredUpper,
  );
  assert.deepEqual(
    late.transport.bareEvolutionOperatorErrorSquaredUpper,
    late.transport.dressedIntertwinerTranslatedOperatorErrorSquaredUpper,
  );
  assert.throws(() => cert({ ...case2, evolutionTime: f(-1) }), /Negative/);
});
