import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  certifyIsingShortTimeMatching as cert,
  checkGaussianBipartiteIsingTime,
} from '../src/research/ising-short-time-matching.js';
const f = (numerator: number, denominator = 1) => ({ numerator, denominator });
const r = (numerator: string, denominator = '1') => ({ numerator, denominator });
const q = (a: { numerator: string; denominator: string }) =>
  Number(a.numerator) / Number(a.denominator);
const edge = (u: number, v: number, vv = 1) => ({ u, v, weight: f(vv) });
const common = { qubits: 4, targetDown: [0, 1, 2, 3], time: f(1, 10), order: 8 };
test('balanced bipartite weighted matching coefficient is independently verified and finite probability is enclosed', () => {
  const x = cert({
    ...common,
    bipartiteLeft: [0, 1],
    edges: [edge(0, 2), edge(0, 3), edge(1, 2), edge(1, 3)],
  });
  assert.equal(x.matchingKind, 'permanent');
  assert.deepEqual(x.matchingValue, r('2'));
  assert.deepEqual(x.matchingSquared, r('4'));
  assert.deepEqual(x.hamiltonianMomentOverFactorial[2], r('2'));
  assert.deepEqual(x.hamiltonianMomentOverFactorial[3], r('0'));
  // Two 2-edge subsets, two more subsets are odd forbidden; exact independent
  // product expansion of four commuting edges for all four flipped spins.
  const actual = (2 * Math.sin(0.1) ** 2 * Math.cos(0.1) ** 2) ** 2;
  assert.ok(q(x.probabilityLower) <= actual && actual <= q(x.probabilityUpper));
  assert.equal(x.gaussianEnsembleTheoremReproduced, false);
});
test('general graph matching is hafnian and signed destructive interference can erase the first possible order', () => {
  const x = cert({
    ...common,
    edges: [edge(0, 1), edge(0, 2), edge(0, 3), edge(1, 2), edge(1, 3), edge(2, 3)],
  });
  assert.equal(x.matchingKind, 'hafnian');
  assert.deepEqual(x.matchingValue, r('3'));
  const y = cert({
    ...common,
    bipartiteLeft: [0, 1],
    edges: [edge(0, 2), edge(0, 3), edge(1, 2), edge(1, 3, -1)],
  });
  assert.deepEqual(y.matchingValue, r('0'));
  assert.deepEqual(y.hamiltonianMomentOverFactorial[2], r('0'));
  assert.ok(q(y.probabilityUpper) < 1e-12);
});
test('full balanced-window mass differs from total probability when two adjacent edges flip only one side', () => {
  const x = cert({
    ...common,
    targetDown: [0, 2],
    bipartiteLeft: [0, 1],
    edges: [edge(0, 2), edge(0, 3)],
    time: f(1, 2),
    order: 10,
    massWindow: { minimumPairs: 0, maximumPairs: 2 },
  });
  const w = x.window!;
  const actual = 1 - Math.sin(0.5) ** 4;
  assert.equal(w.outcomes, 6);
  assert.ok(q(w.massLower) <= actual && actual <= q(w.massUpper));
  assert.ok(q(w.massUpper) < 1);
});
test('model census, balanced target, finite work and positive time are mandatory', () => {
  const o = { ...common, bipartiteLeft: [0, 1], edges: [edge(0, 2)] };
  assert.throws(() => cert({ ...o, edges: [edge(0, 2), edge(2, 0)] }), /Duplicate/);
  assert.throws(() => cert({ ...o, edges: [edge(0, 1)] }), /within-partition/);
  assert.throws(() => cert({ ...o, targetDown: [0, 1] }), /partition/);
  assert.throws(() => cert({ ...o, time: f(0) }), /Positive/);
  assert.throws(() => cert({ ...o, maxWork: 1 }), /work/);
});

test('Gaussian time theorem checks the worst window endpoint with exact squared inequality, never claims finite-matrix hardness', () => {
  const x = {
    spinsPerGroup: 10,
    minimumPairs: 2,
    maximumPairs: 2,
    time: f(1, 20),
    delta: f(1, 2),
    epsilon: f(1, 2),
  };
  const good = checkGaussianBipartiteIsingTime(x);
  assert.equal(good.arithmeticPremiseMet, true);
  assert.deepEqual(good.worstWindowKappa, r('1', '20'));
  assert.deepEqual(good.conditionalFixedTargetProbabilityLower, r('1', '2'));
  assert.equal(good.ensembleVerified, false);
  assert.equal(good.simultaneousAllTargetsGuarantee, false);
  const wider = checkGaussianBipartiteIsingTime({ ...x, maximumPairs: 3 });
  assert.equal(wider.arithmeticPremiseMet, false);
  assert.equal(wider.conditionalFixedTargetProbabilityLower, null);
});

test('commuting edge-product independently tightens target and window enclosure without assuming approximate factors unitary', () => {
  const o = {
    ...common,
    bipartiteLeft: [0, 1],
    edges: [edge(0, 2), edge(0, 3), edge(1, 2), edge(1, 3)],
    time: f(1, 2),
    massWindow: { minimumPairs: 0, maximumPairs: 2 },
  };
  const x = cert({ ...o, edgeProductOrder: 8 });
  assert.ok(x.edgeProduct?.candidateAvailable);
  assert.equal(x.edgeProduct.narrowerThanGlobalTaylor, true);
  const p = (2 * Math.sin(0.5) ** 2 * Math.cos(0.5) ** 2) ** 2;
  assert.ok(
    q(x.edgeProduct.jointProbabilityLower) <= p && p <= q(x.edgeProduct.jointProbabilityUpper),
  );
  const weak = cert({ ...o, edgeProductOrder: 1 });
  assert.ok(weak.edgeProduct?.candidateAvailable);
  assert.equal(weak.edgeProduct.narrowerThanGlobalTaylor, false);
});
