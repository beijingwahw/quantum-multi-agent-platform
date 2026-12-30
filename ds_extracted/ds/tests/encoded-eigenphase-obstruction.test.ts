import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  certifyEncodedEigenphaseObstruction,
  verifyIntegerSpectrumRoots,
  certifyMatrixEncodedEigenphaseObstruction,
  type EncodedEigenphaseRequest,
} from '../src/research/encoded-eigenphase-obstruction.js';
const p = (numerator: number, denominator = 1) => ({ numerator, denominator });
const base: EncodedEigenphaseRequest = {
  eigenvalues: [-5, -3, -1, 1, 3, 5],
  targetSigns: [1, -1, 1, -1, 1, -1],
  shiftUnits: 0,
  normalizationUnits: 5,
  approximationError: p(0),
  polynomialNormBudget: p(1),
  witnessPoint: p(3, 4),
};
const value = (x: { numerator: string; denominator: string }) =>
  Number(x.numerator) / Number(x.denominator);
test('equispaced algebraic degree five exact witness exceeds the norm budget', () => {
  const r = certifyEncodedEigenphaseObstruction(base);
  assert.equal(r.interpolationDegreeCap, 5);
  assert.deepEqual(r.witnessInterpolation, { numerator: '19231', denominator: '8192' });
  assert.deepEqual(r.witnessLebesgue, { numerator: '347197', denominator: '131072' });
  assert.equal(r.normBudgetImpossibleAtMinimalDegree, true);
  const a = certifyEncodedEigenphaseObstruction({ ...base, approximationError: p(1, 10) });
  assert.ok(value(a.witnessNormLower) > 2);
  assert.ok(value(a.witnessNormLower) < value(r.witnessNormLower));
});
test('same algebraic spectrum, looser normalization can dramatically increase necessary bounded degree', () => {
  const c = {
    ...base,
    eigenvalues: [-1, 0, 1],
    targetSigns: [-1, 1, -1] as const,
    normalizationUnits: 1,
    witnessPoint: p(0),
  };
  const tight = certifyEncodedEigenphaseObstruction(c),
    loose = certifyEncodedEigenphaseObstruction({ ...c, normalizationUnits: 100 });
  assert.equal(tight.interpolationDegreeCap, loose.interpolationDegreeCap);
  assert.ok(BigInt(tight.minimumDegreeLower) <= 2n);
  assert.equal(loose.minimumDegreeLower, '200');
  assert.ok(value(loose.angularGapUpper!) >= Math.asin(0.01));
});
test('64 independently reconstructed polynomials and exact-angle derivative constraints verify the witnesses', () => {
  let seed = 47;
  const draw = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  for (let k = 0; k < 64; k++) {
    const size = 2 + draw(5),
      values = Array.from({ length: size }, (_, i) => 2 * i - size + 1);
    const target = values.map(() => (draw(2) === 0 ? (1 as const) : (-1 as const)));
    const norm = size + draw(9),
      w = (draw(19) - 9) / 10;
    const r = certifyEncodedEigenphaseObstruction({
      ...base,
      eigenvalues: values,
      targetSigns: target,
      normalizationUnits: norm,
      witnessPoint: p(Math.round(w * 10), 10),
      approximationError: p(1, 10),
    });
    // Independent Newton divided differences, rather than Lagrange basis.
    const xs = values.map((v) => v / norm),
      work = target.map(Number);
    for (let j = 1; j < size; j++)
      for (let i = size - 1; i >= j; i--)
        work[i] = (work[i]! - work[i - 1]!) / (xs[i]! - xs[i - j]!);
    let interpolation = work.at(-1)!;
    for (let i = size - 2; i >= 0; i--) interpolation = work[i]! + (w - xs[i]!) * interpolation;
    assert.ok(
      Math.abs(value(r.witnessInterpolation) - interpolation) <
        1e-7 * Math.max(1, Math.abs(interpolation)),
    );
    if (r.witnessPair) {
      const [i, j] = r.witnessPair;
      const delta = Math.abs(Math.acos(xs[i!]!) - Math.acos(xs[j!]!));
      assert.ok(value(r.angularGapUpper!) >= delta - 1e-12);
      assert.ok(Number(r.minimumDegreeLower) <= Math.ceil(1.8 / delta + 1e-10));
    } else assert.equal(r.minimumDegreeLower, '0');
  }
});
test('out-of-range eigenvalues, duplicate nodes, invalid approximation and witness are rejected', () => {
  assert.throws(
    () => certifyEncodedEigenphaseObstruction({ ...base, normalizationUnits: 4 }),
    /outside/,
  );
  assert.throws(
    () => certifyEncodedEigenphaseObstruction({ ...base, eigenvalues: [-5, -3, -1, -1, 3, 5] }),
    /ordered/,
  );
  assert.throws(
    () => certifyEncodedEigenphaseObstruction({ ...base, approximationError: p(1) }),
    /Invalid/,
  );
  assert.throws(
    () => certifyEncodedEigenphaseObstruction({ ...base, witnessPoint: p(2) }),
    /Invalid/,
  );
});

test('exact matrix polynomial replay distinguishes actual spectral roots from a spurious annihilator root', () => {
  const a = [
    [0, 1],
    [1, 0],
  ];
  const v = verifyIntegerSpectrumRoots(a, [-1, 1]);
  assert.deepEqual(v.witnesses, [
    { root: '-1', row: 0, column: 0, projectorNumerator: '-1' },
    { root: '1', row: 0, column: 0, projectorNumerator: '1' },
  ]);
  const b = [
    [0, 1, 0],
    [1, 0, 0],
    [0, 0, 1],
  ];
  assert.throws(() => verifyIntegerSpectrumRoots(b, [-1, 0, 1]), /spurious/);
  assert.throws(() => verifyIntegerSpectrumRoots(b, [-1, 2]), /does not annihilate/);
  const c = { ...base, eigenvalues: [-1, 1], targetSigns: [-1, 1] as const, normalizationUnits: 1 };
  assert.equal(certifyMatrixEncodedEigenphaseObstruction(a, c).spectrumEvidence.dimension, 2);
  assert.throws(
    () =>
      verifyIntegerSpectrumRoots(
        [
          [1, 1],
          [0, 1],
        ],
        [-1, 1],
      ),
    /not symmetric/,
  );
});
test('Johnson J(4,2) graph exact integer adjacency has roots -2,0,4 with all present', () => {
  const vertices = Array.from({ length: 4 }, (_, i) =>
    Array.from({ length: 4 - i - 1 }, (_, j) => [i, i + j + 1]),
  ).flat();
  const a = vertices.map((x) =>
    vertices.map((y) => Number(x.filter((q) => y.includes(q)).length === 1)),
  );
  const result = verifyIntegerSpectrumRoots(a, [-2, 0, 4]);
  assert.equal(result.dimension, 6);
  assert.equal(result.witnesses.length, 3);
  assert.throws(() => verifyIntegerSpectrumRoots(a, [-2, 0, 1, 4]), /spurious/);
});
