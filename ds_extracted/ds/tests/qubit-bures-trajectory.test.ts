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

test('analytically integrates the parent rate through pure rank boundaries and bounds traceless rate', () => {
  const r = evaluateQubitBuresTrajectory([
    { time: 0, bloch: [0, 0, 0] },
    { time: 1, bloch: [1, 0, 0] },
    { time: 2, bloch: [-1, 0, 0] },
  ]);
  const analytic = 1.5 + (3 * Math.PI) / 4;
  assert.ok(Math.abs(r.spectralParentIntegral! - analytic) < 1e-11);
  // For maximally mixed reference, the envelope omits the constant half-length.
  assert.ok(Math.abs(r.tracelessEnvelopeIntegral! - (3 * Math.PI) / 4) < 1e-11);
  assert.ok(r.spectralParentSpeedLimit! < r.tracelessEnvelopeSpeedLimit!);
  assert.ok(r.tracelessEnvelopeSpeedLimit! <= r.variationSpeedLimit!);
  const pure = evaluateQubitBuresTrajectory([
    { time: 0, bloch: [0, 0, 1] },
    { time: 2, bloch: [0, 0, -1] },
  ]);
  assert.ok(Math.abs(pure.spectralParentIntegral! - 1) < 1e-11);
  assert.ok(Math.abs(pure.tracelessEnvelopeIntegral! - 1) < 1e-11);
  const stationary = evaluateQubitBuresTrajectory([
    { time: 0, bloch: [0, 0, 0] },
    { time: 1, bloch: [0, 0, 0] },
  ]);
  assert.equal(stationary.spectralParentIntegral, 0);
  assert.equal(stationary.tracelessEnvelopeSpeedLimit, null);
});

test('analytic Bures parent integral matches independent midpoint quadrature for a regular path', () => {
  const points = [
    { time: 0, bloch: [0.3, 0.4, 0.1] as BlochVector },
    { time: 3, bloch: [0.8, -0.2, 0.1] as BlochVector },
    { time: 4, bloch: [-0.6, 0.4, -0.4] as BlochVector },
  ];
  const r = evaluateQubitBuresTrajectory(points);
  let numerical = 0,
    traceless = 0;
  for (let i = 1; i < points.length; i++)
    for (let j = 0; j < 10000; j++) {
      const u = points[i - 1]!,
        w = points[i]!,
        dt = w.time - u.time,
        t = (j + 0.5) / 10000;
      const x: BlochVector = [
        (1 - t) * u.bloch[0] + t * w.bloch[0],
        (1 - t) * u.bloch[1] + t * w.bloch[1],
        (1 - t) * u.bloch[2] + t * w.bloch[2],
      ];
      const v: BlochVector = [
        (w.bloch[0] - u.bloch[0]) / dt,
        (w.bloch[1] - u.bloch[1]) / dt,
        (w.bloch[2] - u.bloch[2]) / dt,
      ];
      const rate = evaluateQubitBuresRate(points[0]!.bloch, x, v);
      numerical += (dt / 10000) * rate.spectralParentBound!;
      traceless += (dt / 10000) * rate.tracelessTangentBound!;
    }
  assert.ok(Math.abs(r.spectralParentIntegral! - numerical) < 1e-7);
  assert.ok(traceless <= r.tracelessEnvelopeIntegral! + 1e-7);
  assert.ok(r.totalFidelityVariation <= r.tracelessEnvelopeIntegral!);
});
