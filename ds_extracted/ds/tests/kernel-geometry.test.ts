import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  evaluateKernelGeometry,
  type KernelGeometryRequest,
} from '../src/research/kernel-geometry.js';
const fixture: KernelGeometryRequest = {
  contextId: 'kernel',
  featureTransformDigest: 'frozen',
  family: 'ry',
  bandwidth: 1,
  points: [
    { id: 'a', frozenFeatures: [0] },
    { id: 'b', frozenFeatures: [0] },
  ],
};
const close = (a: number, b: number, tol = 1e-10) =>
  assert.ok(Math.abs(a - b) <= tol, `${a} != ${b}`);
test('identical, orthogonal and periodic representations distinguish entropy rank and distance', () => {
  const same = evaluateKernelGeometry(fixture);
  close(same.effectiveRank!, 1);
  close(same.participationRank, 1);
  const orth = evaluateKernelGeometry({
    ...fixture,
    points: [fixture.points[0]!, { id: 'b', frozenFeatures: [Math.PI] }],
  });
  close(orth.effectiveRank!, 2);
  const periodic = evaluateKernelGeometry({
    ...fixture,
    points: [fixture.points[0]!, { id: 'b', frozenFeatures: [2 * Math.PI] }],
  });
  close(periodic.effectiveRank!, 1);
  const gaussian = evaluateKernelGeometry({
    ...fixture,
    family: 'rbf',
    points: [fixture.points[0]!, { id: 'b', frozenFeatures: [2 * Math.PI] }],
  });
  close(gaussian.effectiveRank!, 2);
  assert.equal(periodic.deploymentBandwidthSelected, false);
});
test('three equidistant RY angles have eigenvalues 1.5,.75,.75', () => {
  const r = evaluateKernelGeometry({
    ...fixture,
    points: [0, (2 * Math.PI) / 3, (4 * Math.PI) / 3].map((z, i) => ({
      id: String(i),
      frozenFeatures: [z],
    })),
  });
  assert.equal(r.spectralStatus, 'converged');
  r.eigenvalues!.forEach((x, i) => close(x, [1.5, 0.75, 0.75][i]!));
  close(r.effectiveRank!, Math.exp(-(0.5 * Math.log(0.5) + 0.5 * Math.log(0.25))));
  close(r.participationRank, 8 / 3);
  assert.notEqual(r.effectiveRank, r.participationRank);
});
test('small-angle RY approximates RBF at half scale, but no universal bandwidth is selected', () => {
  const points = [
    { id: 'a', frozenFeatures: [0, 0.01] },
    { id: 'b', frozenFeatures: [0.001, 0.02] },
  ];
  const r = evaluateKernelGeometry({ ...fixture, points });
  const g = evaluateKernelGeometry({ ...fixture, points, family: 'rbf', bandwidth: 0.5 });
  close(r.meanOffDiagonal, g.meanOffDiagonal, 1e-9);
});
test('incomplete eigensolver budget withholds effective rank; invalid points fail closed', () => {
  const r = evaluateKernelGeometry({
    ...fixture,
    maxRotations: 1,
    points: [0, 0.4, 1.2, 2.6].map((z, i) => ({ id: String(i), frozenFeatures: [z] })),
  });
  assert.equal(r.spectralStatus, 'budget-exhausted');
  assert.equal(r.effectiveRank, null);
  assert.equal(r.eigenvalues, null);
  assert.throws(
    () =>
      evaluateKernelGeometry({
        ...fixture,
        bandwidth: 1e100,
        points: [fixture.points[0]!, { id: 'b', frozenFeatures: [1] }],
      }),
    /phase|range/,
  );
});

test('small seeded multifeature spectra retain Gram trace and independent squared-norm rank', () => {
  let state = 45;
  const rng = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
  for (const family of ['ry', 'rbf'] as const)
    for (let i = 0; i < 12; i++) {
      const points = Array.from({ length: 8 }, (_, j) => ({
        id: String(j),
        frozenFeatures: Array.from({ length: 3 }, () => 4 * rng() - 2),
      }));
      const r = evaluateKernelGeometry({ ...fixture, family, points, bandwidth: 0.1 + 2 * rng() });
      assert.equal(r.spectralStatus, 'converged');
      close(
        r.eigenvalues!.reduce((a, b) => a + b, 0),
        8,
        1e-8,
      );
      close(64 / r.eigenvalues!.reduce((a, b) => a + b * b, 0), r.participationRank, 1e-8);
      assert.ok(r.effectiveRank! >= r.participationRank - 1e-8);
    }
});
