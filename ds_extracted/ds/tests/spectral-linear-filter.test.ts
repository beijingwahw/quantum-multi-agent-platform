import assert from 'node:assert/strict';
import { test } from 'node:test';
import { optimizeSpectralLinearFilter } from '../src/research/spectral-linear-filter.js';
test('annihilates the upper occupied eigenvalue with the exact two-level optimum', () => {
  const r = optimizeSpectralLinearFilter([
    { energy: -2, probability: 0.2 },
    { energy: 5, probability: 0.8 },
  ]);
  assert.equal(r.status, 'optimized');
  assert.ok(Math.abs(r.normalizedRoot! - 1) < 1e-14);
  assert.ok(Math.abs(r.filteredMean + 2) < 1e-13);
  assert.ok(r.filteredMinimumDeclaredMass > 1 - 1e-14);
});
test('matches a dense independent degree-one Rayleigh line search and affine energy rescaling', () => {
  const spectra = [
    [0.1, 0.3, 0.6],
    [0.8, 0.1, 0.1],
    [0.25, 0.5, 0.25],
    [0.01, 0.98, 0.01],
  ];
  for (const probabilities of spectra) {
    const s = [-1, 2, 10].map((energy, i) => ({ energy, probability: probabilities[i]! }));
    const r = optimizeSpectralLinearFilter(s);
    assert.equal(r.status, 'optimized');
    for (let j = 0; j <= 10000; j++) {
      const theta = (j * Math.PI) / 10000;
      const weights = s.map(
        (v) => v.probability * (Math.cos(theta) + (Math.sin(theta) * (v.energy + 1)) / 11) ** 2,
      );
      const z = weights.reduce((a, b) => a + b, 0);
      const cost = weights.reduce((a, w, i) => a + w * s[i]!.energy, 0) / z;
      assert.ok(r.filteredMean <= cost + 1e-10);
    }
    const shifted = optimizeSpectralLinearFilter(
      s.map((v) => ({ ...v, energy: 4 * v.energy + 10 })),
    );
    assert.ok(Math.abs(shifted.filteredMean - (4 * r.filteredMean + 10)) < 1e-11);
    assert.ok(Math.abs(shifted.normalizedRoot! - r.normalizedRoot!) < 1e-13);
  }
});
test('never invents support on unoccupied ground energies and distinguishes stationary from numerically unresolved', () => {
  const r = optimizeSpectralLinearFilter([
    { energy: -100, probability: 0 },
    { energy: 0, probability: 0.5 },
    { energy: 1, probability: 0.5 },
  ]);
  assert.equal(r.filteredMinimumDeclaredMass, 0);
  assert.equal(r.filteredProbabilities[0], 0);
  assert.equal(r.minimumOccupiedEnergy, 0);
  const stationary = optimizeSpectralLinearFilter([
    { energy: 0, probability: 0 },
    { energy: 2, probability: 1 },
  ]);
  assert.equal(stationary.status, 'stationary-support');
  assert.equal(stationary.filteredMean, 2);
  const tiny = optimizeSpectralLinearFilter([
    { energy: 0, probability: 1e-16 },
    { energy: 1, probability: 1 - 1e-16 },
  ]);
  assert.equal(tiny.status, 'numerically-unresolved');
  assert.throws(() => optimizeSpectralLinearFilter([{ energy: 1, probability: 0.9 }]), /sum/);
  assert.throws(
    () =>
      optimizeSpectralLinearFilter([
        { energy: -Number.MAX_VALUE, probability: 0.5 },
        { energy: Number.MAX_VALUE, probability: 0.5 },
      ]),
    /overflows/,
  );
});
