import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  evaluateQubitBuresRate,
  evaluateQubitBuresTrajectory,
  type BlochVector,
} from '../src/research/qubit-bures-trajectory.js';
test('regular mixed qubit derivative matches an independent central finite difference and traceless bound', () => {
  const r0: BlochVector = [0.3, 0.4, 0.1],
    r: BlochVector = [-0.2, 0.5, 0.2],
    v: BlochVector = [0.1, -0.2, 0.3];
  const result = evaluateQubitBuresRate(r0, r, v),
    h = 1e-6;
  const f = (x: BlochVector) =>
    (1 +
      r0.reduce((sum, a, i) => sum + a * x[i]!, 0) +
      Math.sqrt((1 - r0.reduce((s, a) => s + a * a, 0)) * (1 - x.reduce((s, a) => s + a * a, 0)))) /
    2;
  const plus: BlochVector = [r[0] + h * v[0], r[1] + h * v[1], r[2] + h * v[2]],
    minus: BlochVector = [r[0] - h * v[0], r[1] - h * v[1], r[2] - h * v[2]];
  assert.ok(Math.abs(result.fidelityRate! - (f(plus) - f(minus)) / (2 * h)) < 1e-9);
  assert.ok(Math.abs(result.fidelityRate!) <= result.tracelessTangentBound!);
  assert.ok(result.tracelessTangentBound! <= result.spectralParentBound!);
  assert.ok(
    result.spectralParentBound! <= result.hilbertSchmidtBound! &&
      result.hilbertSchmidtBound! <= result.traceNormBound!,
  );
  const same = evaluateQubitBuresRate(r0, r0, v);
  assert.equal(same.tracelessTangentBound, 0);
  assert.equal(same.fidelityRate, 0);
});
test('pure-reference and changing-rank sectors are not conflated', () => {
  const pure = evaluateQubitBuresRate([0, 0, 1], [0, 0, -1], [0, 0, 0.1]);
  assert.equal(pure.status, 'regular');
  assert.equal(pure.fidelity, 0);
  assert.equal(pure.fidelityRate, 0.05);
  const mixed = evaluateQubitBuresRate([0, 0, 0], [0, 0, 1], [0, 0, 0]);
  assert.equal(mixed.status, 'rank-boundary');
  assert.equal(mixed.fidelity, 0.5);
  assert.equal(mixed.fidelityRate, null);
  assert.throws(() => evaluateQubitBuresRate([0, 0, 1.01], [0, 0, 0], [0, 0, 0]), /physical/);
});
test('detects internal fidelity return within a segment even though the endpoints have equal fidelity', () => {
  const r = evaluateQubitBuresTrajectory([
    { time: 0, bloch: [0, 0, 0] },
    { time: 1, bloch: [0.8, 0, 0] },
    { time: 2, bloch: [-0.8, 0, 0] },
  ]);
  assert.ok(Math.abs(r.endpointInfidelity - 0.2) < 1e-14);
  assert.ok(Math.abs(r.totalFidelityVariation - 0.6) < 1e-14);
  assert.ok(Math.abs(r.variationSpeedLimit! - 2 / 3) < 1e-14);
  assert.equal(r.interiorMaximumSegments, 1);
  const boundary = evaluateQubitBuresTrajectory([
    { time: 0, bloch: [0, 0, 0] },
    { time: 1, bloch: [1, 0, 0] },
  ]);
  assert.equal(boundary.endpointInfidelity, 0.5);
  assert.equal(boundary.variationSpeedLimit, 1);
  assert.equal(
    evaluateQubitBuresTrajectory([
      { time: 0, bloch: [0, 0, 1] },
      { time: 5, bloch: [0, 0, 1] },
    ]).variationSpeedLimit,
    null,
  );
});
test('general piecewise linear trajectory agrees with independent dense sampling', () => {
  const points = [
    { time: 0, bloch: [0.3, 0.4, 0.1] as BlochVector },
    { time: 1, bloch: [0.8, -0.2, 0.1] as BlochVector },
    { time: 2, bloch: [-0.6, 0.4, -0.4] as BlochVector },
  ];
  const r = evaluateQubitBuresTrajectory(points);
  const r0 = points[0]!.bloch;
  let variation = 0,
    previous = 1;
  for (let i = 1; i < points.length; i++)
    for (let j = 1; j <= 20000; j++) {
      const u = points[i - 1]!.bloch,
        w = points[i]!.bloch,
        t = j / 20000;
      const x: BlochVector = [
        (1 - t) * u[0] + t * w[0],
        (1 - t) * u[1] + t * w[1],
        (1 - t) * u[2] + t * w[2],
      ];
      const f =
        (1 +
          r0.reduce((sum, a, k) => sum + a * x[k]!, 0) +
          Math.sqrt(
            (1 - r0.reduce((s, a) => s + a * a, 0)) * (1 - x.reduce((s, a) => s + a * a, 0)),
          )) /
        2;
      variation += Math.abs(f - previous);
      previous = f;
    }
  assert.ok(Math.abs(r.totalFidelityVariation - variation) < 1e-8);
});
