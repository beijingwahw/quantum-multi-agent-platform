import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  certifyStabilizerPseudostate,
  correctToStabilizerPositive,
} from '../src/research/stabilizer-pseudostate.js';
const make = (qubits: 1 | 2, values: Record<string, number>, denominator = 1) => ({
  contextId: 'pseudo',
  qubits,
  denominator,
  coefficients: Object.entries(values).map(([pauli, numerator]) => ({ pauli, numerator })),
});
test('all single-qubit Pauli outcome probabilities can be valid for a nonphysical density', () => {
  const r = certifyStabilizerPseudostate(make(1, { I: 1, X: 1, Y: 1, Z: 1 }));
  assert.equal(r.projectorCensus, 6);
  assert.equal(r.stabilizerPositive, true);
  assert.equal(r.positiveSemidefinite, false);
  assert.equal(r.isPseudostateNotDensity, true);
  assert.deepEqual(r.inertia, { negative: 1, zero: 0, positive: 1 });
});
test('complete two-qubit stabilizer test distinguishes tensor pseudo-state from nonpositive Bell context', () => {
  const r = certifyStabilizerPseudostate(make(2, { II: 1, XI: 1, YI: 1, ZI: 1 }));
  assert.equal(r.projectorCensus, 60);
  assert.equal(r.stabilizerPositive, true);
  assert.equal(r.inertia.negative, 2);
  const both = Object.fromEntries([...'IXYZ'].flatMap((a) => [...'IXYZ'].map((b) => [a + b, 1])));
  const bad = certifyStabilizerPseudostate(make(2, both));
  assert.equal(bad.stabilizerPositive, false);
  assert.ok(BigInt(bad.minimumProjectorExpectation.numerator) < 0n);
  assert.equal(bad.minimizingSignedPaulis?.length, 3);
});
test('Bell density passes both complete stabilizer and PSD checks with exact zero boundary', () => {
  const r = certifyStabilizerPseudostate(make(2, { II: 1, XX: 1, YY: -1, ZZ: 1 }));
  assert.equal(r.stabilizerPositive, true);
  assert.equal(r.positiveSemidefinite, true);
  assert.deepEqual(r.inertia, { negative: 0, zero: 3, positive: 1 });
  assert.throws(() => certifyStabilizerPseudostate(make(2, { II: 1 }, 2)), /trace/);
});
test('minimal uniform correction repairs only the declared stabilizer constraints, not density positivity by implication', () => {
  const cube = correctToStabilizerPositive(make(1, { I: 1, X: 1, Y: 1, Z: 1 }));
  assert.equal(cube.identityMixingWeight.numerator, '0');
  assert.equal(cube.correctedStabilizerPositive, true);
  assert.equal(cube.correctedPositiveSemidefinite, false);
  const input = make(
    2,
    Object.fromEntries([...'IXYZ'].flatMap((a) => [...'IXYZ'].map((b) => [a + b, 1]))),
  );
  const c = correctToStabilizerPositive(input);
  assert.deepEqual(c.identityMixingWeight, { numerator: '2', denominator: '3' });
  assert.equal(c.correctedMinimumProjectorExpectation.numerator, '0');
  const replay = certifyStabilizerPseudostate({
    ...input,
    denominator: Number(c.correctedDenominator),
    coefficients: c.correctedCoefficients.map((e) => ({
      pauli: e.pauli,
      numerator: Number(e.numerator),
    })),
  });
  assert.equal(replay.stabilizerPositive, true);
  assert.deepEqual(replay.inertia, c.correctedInertia);
  // A strictly smaller admixture cannot repair the exact minimum.
  const below = make(
    2,
    {
      ...Object.fromEntries([...'IXYZ'].flatMap((a) => [...'IXYZ'].map((b) => [a + b, 2]))),
      II: 5,
    },
    5,
  );
  assert.equal(certifyStabilizerPseudostate(below).stabilizerPositive, false);
});
