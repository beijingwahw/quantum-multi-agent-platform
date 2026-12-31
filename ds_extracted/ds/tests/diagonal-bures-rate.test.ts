import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluateDiagonalBuresRate } from '../src/research/diagonal-bures-rate.js';
test('signed alignment is the exact extremum over all relative qutrit eigenvalue permutations', () => {
  const p0 = [0.05, 0.05, 0.9],
    p = [0.3, 0.4, 0.3],
    v = [0.2, 0.1, -0.3];
  const r = evaluateDiagonalBuresRate(p0, p, v);
  const permutations = [
    [0, 1, 2],
    [0, 2, 1],
    [1, 0, 2],
    [1, 2, 0],
    [2, 0, 1],
    [2, 1, 0],
  ];
  const extremum = Math.max(
    ...permutations.map((indices) =>
      Math.abs(r.sensitivity!.reduce((sum, w, i) => sum + w * v[indices[i]!]!, 0)),
    ),
  );
  assert.ok(Math.abs(extremum - r.signedAlignmentBound!) < 1e-14);
  assert.ok(Math.abs(r.fidelityRate!) <= r.signedAlignmentBound! + 1e-14);
  assert.ok(r.signedAlignmentBound! < r.spectralParentBound!);
  assert.ok(
    r.spectralParentBound! <=
      Math.min(r.operatorNormBound!, r.traceNormBound!, r.hilbertSchmidtBound!) + 1e-14,
  );
  const same = evaluateDiagonalBuresRate([0.25, 0.25, 0.5], [0.25, 0.25, 0.5], [1, -2, 1]);
  assert.equal(same.signedAlignmentBound, 0);
});
test('reproduces the qutrit-cascade rate hierarchy and numerical integrated reference values', () => {
  const ref = [0.05, 0.05, 0.9],
    N = 8000,
    step = 2 / N;
  let integrals = [0, 0, 0, 0, 0, 0],
    end = 1;
  for (let i = 0; i <= N; i++) {
    const t = i * step,
      p2 = 0.9 * Math.exp(-0.8 * t),
      p1 = 3.6 * Math.exp(-0.8 * t) - 3.55 * Math.exp(-t),
      p = [1 - p1 - p2, p1, p2],
      v = [p1, 0.8 * p2 - p1, -0.8 * p2];
    const r = evaluateDiagonalBuresRate(ref, p, v);
    end = r.fidelity;
    const rates = [
      r.spectralParentBound!,
      r.hilbertSchmidtBound!,
      r.operatorNormBound!,
      r.traceNormBound!,
      r.signedAlignmentBound!,
      Math.abs(r.fidelityRate!),
    ];
    const weight = i === 0 || i === N ? 0.5 : 1;
    integrals = integrals.map((s, j) => s + step * weight * rates[j]!);
  }
  const qsl = integrals.map((v) => (2 * (1 - end)) / v);
  for (let i = 0; i < 4; i++)
    assert.ok(Math.abs(qsl[i]! - [0.79152, 0.74237, 0.62823, 0.55652][i]!) < 2e-5);
  assert.ok(qsl[4]! > qsl[0]! && qsl[4]! <= qsl[5]! + 1e-7);
  assert.ok(Math.abs(qsl[5]! - 2) < 1e-6);
});
test('handles reference-zero support separately from a rank-changing positive-reference coordinate', () => {
  const regular = evaluateDiagonalBuresRate([1, 0, 0], [0.5, 0.5, 0], [1, -1, 0]);
  assert.equal(regular.status, 'regular');
  assert.ok(Math.abs(regular.fidelity - 0.5) < 1e-14);
  const boundary = evaluateDiagonalBuresRate([0.5, 0.5], [1, 0], [0, 0]);
  assert.equal(boundary.status, 'rank-boundary');
  assert.equal(boundary.fidelityRate, null);
  assert.throws(() => evaluateDiagonalBuresRate([0.5, 0.5], [0.5, 0.5], [0.1, 0.1]), /trace/);
  assert.throws(() => evaluateDiagonalBuresRate([0.5, 0.6], [0.5, 0.5], [0, 0]), /sum/);
});
