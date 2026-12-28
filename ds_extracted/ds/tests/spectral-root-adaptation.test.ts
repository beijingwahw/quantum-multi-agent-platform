import assert from 'node:assert/strict';
import { test } from 'node:test';
import { planAdaptiveSpectralFilter } from '../src/research/spectral-root-adaptation.js';
const spectrum = [0, 0.15, 0.42, 0.8, 1].map((energy, i) => ({
  energy,
  probability: [
    0.1515880834443165, 0.025280039918992695, 0.5996847866871376, 0.011776803137812592,
    0.2116702868117406,
  ][i]!,
}));
const request = {
  spectrum,
  degree: 2,
  coordinateSweeps: 1,
  maxMomentEvaluations: 16,
  maxFactorEvaluations: 1000,
};
test('root coordinate adaptation improves a non-globally optimal greedy polynomial under fixed work limits', () => {
  const r = planAdaptiveSpectralFilter(request);
  assert.equal(r.status, 'completed');
  assert.equal(r.greedyRoots.length, 2);
  assert.equal(r.roots.length, 2);
  assert.ok(Math.abs(r.greedyMean - 0.04785324439911724) < 1e-12);
  assert.ok(Math.abs(r.finalMean - 0.009251527813594056) < 1e-12);
  const w = spectrum.map(
    (s) => s.probability * r.roots.reduce((v, root) => v * (s.energy - root) ** 2, 1),
  );
  const z = w.reduce((a, b) => a + b, 0);
  r.finalProbabilities.forEach((v, i) => assert.ok(Math.abs(v - w[i]! / z) < 1e-13));
  assert.ok(r.updates.every((u) => u.normalizedMeanAfter < u.normalizedMeanBefore));
  assert.equal(r.momentEvaluations, 4);
});
test('strict budget exhaustion retains the last valid filter without hidden work', () => {
  const r = planAdaptiveSpectralFilter({ ...request, maxMomentEvaluations: 1 });
  assert.equal(r.status, 'budget-exhausted');
  assert.equal(r.momentEvaluations, 1);
  assert.equal(r.roots.length, 1);
  const s = planAdaptiveSpectralFilter({ ...request, maxFactorEvaluations: 4 });
  assert.equal(s.status, 'budget-exhausted');
  assert.equal(s.factorEvaluations, 0);
  assert.equal(s.roots.length, 0);
});
test('a stationary eigenstate stays stationary rather than inventing ground-state support', () => {
  const r = planAdaptiveSpectralFilter({
    ...request,
    spectrum: [
      { energy: -3, probability: 0 },
      { energy: 2, probability: 1 },
    ],
  });
  assert.equal(r.status, 'stationary-support');
  assert.equal(r.finalMean, 2);
  assert.deepEqual(r.finalProbabilities, [0, 1]);
  assert.equal(r.momentEvaluations, 1);
});
