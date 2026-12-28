import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  coordinateLipschitzUpperBound,
  searchSpectralCoordinate,
} from '../src/research/spectral-coordinate-bound.js';
import type { SpectralCoordinateRequest } from '../src/research/spectral-coordinate-bound.js';

const base: SpectralCoordinateRequest = {
  angleMin: -Math.PI,
  angleMax: Math.PI,
  observableMin: -1.2,
  observableMax: 1.2,
  generatorRangeUpperBounds: [2],
  maxEvaluations: 1024,
  gapTolerance: 0.02,
};

describe('Spectral-range expectation coordinate certificates', () => {
  it('bounds a multifrequency global minimum without the single-cosine assumption', () => {
    const f = (x: number) => Math.cos(x) + 0.2 * Math.cos(2 * x);
    const r = searchSpectralCoordinate(base, (x) => ({ estimate: f(x), absoluteErrorBound: 0 }));
    assert.equal(r.status, 'gap-within-tolerance');
    assert.ok(r.globalLowerBound <= -0.8);
    assert.ok(r.bestUpperBound >= -0.8);
    assert.ok(r.absoluteGapUpperBound <= 0.02);
    assert.ok(r.evaluations <= base.maxEvaluations);
  });

  it('handles noncommensurate frequencies and a tied generator range', () => {
    const f = (x: number) => Math.sin(Math.SQRT2 * x) + 0.2 * Math.cos(Math.PI * x);
    const r = searchSpectralCoordinate(
      { ...base, angleMin: -2, angleMax: 3, generatorRangeUpperBounds: [2, 2], gapTolerance: 0.04 },
      (x) => ({ estimate: f(x), absoluteErrorBound: 0 }),
    );
    assert.equal(r.status, 'gap-within-tolerance');
    assert.ok(r.absoluteGapUpperBound <= 0.04);
    for (let i = 0; i <= 1000; i++) assert.ok(f(-2 + (i * 5) / 1000) >= r.globalLowerBound);
    assert.ok(coordinateLipschitzUpperBound(-1, 1, [1, 2]) >= 3);
  });

  it('certifies a tied two-occurrence Pauli generator expectation with retained seed', () => {
    // Two exp(-i θX) layers on |0> yield <Z>=cos(4θ); ranges add.
    const r = searchSpectralCoordinate(
      {
        angleMin: 0,
        angleMax: Math.PI / 2,
        seedAngle: Math.PI / 4,
        observableMin: -1,
        observableMax: 1,
        generatorRangeUpperBounds: [2, 2],
        maxEvaluations: 5,
        gapTolerance: 0.001,
      },
      (x) => ({ estimate: Math.cos(4 * x), absoluteErrorBound: 0 }),
    );
    assert.equal(r.status, 'gap-within-tolerance');
    assert.ok(r.samples.some((s) => s.angle === Math.PI / 4));
    assert.equal(r.bestAngle, Math.PI / 4);
    assert.ok(r.lipschitzUpperBound >= 4);
    assert.throws(
      () =>
        searchSpectralCoordinate(
          {
            ...base,
            seedAngle: 0,
            maxEvaluations: 2,
          },
          () => ({ estimate: 0, absoluteErrorBound: 0 }),
        ),
      /interior seed/,
    );
  });

  it('does not certify an exhausted budget or unresolved deterministic observation uncertainty', () => {
    const f = (x: number) => Math.cos(x);
    const limited = searchSpectralCoordinate(
      { ...base, angleMin: 0, angleMax: 2 * Math.PI, maxEvaluations: 2, gapTolerance: 0.001 },
      (x) => ({ estimate: f(x), absoluteErrorBound: 0 }),
    );
    assert.equal(limited.status, 'evaluation-budget');
    assert.ok(limited.absoluteGapUpperBound > 0.001);
    const noisy = searchSpectralCoordinate(
      { ...base, maxEvaluations: 128, gapTolerance: 0.01 },
      (x) => ({ estimate: f(x), absoluteErrorBound: 0.1 }),
    );
    assert.notEqual(noisy.status, 'gap-within-tolerance');
  });

  it('rejects contradictory deterministic evidence and malformed ranges', () => {
    assert.throws(
      () =>
        searchSpectralCoordinate(
          { ...base, angleMin: 0, angleMax: 1, generatorRangeUpperBounds: [0] },
          (x) => ({ estimate: x, absoluteErrorBound: 0 }),
        ),
      /contradict/,
    );
    assert.throws(
      () => searchSpectralCoordinate(base, () => ({ estimate: 2, absoluteErrorBound: 0 })),
      /observable bounds/,
    );
    assert.throws(() => coordinateLipschitzUpperBound(-1, 1, [NaN]));
    assert.throws(() => coordinateLipschitzUpperBound(-1, 1, []));
    assert.throws(() =>
      searchSpectralCoordinate({ ...base, maxEvaluations: 1 }, () => ({
        estimate: 0,
        absoluteErrorBound: 0,
      })),
    );
  });

  it('distinguishes a constant certified observable from unresolvable floating intervals', () => {
    const constant = searchSpectralCoordinate(
      { ...base, observableMin: 1, observableMax: 1, gapTolerance: 0 },
      () => ({ estimate: 1, absoluteErrorBound: 0 }),
    );
    assert.equal(constant.status, 'gap-within-tolerance');
    assert.equal(constant.absoluteGapUpperBound, 0);
    const tiny = searchSpectralCoordinate(
      { ...base, angleMin: 1, angleMax: 1 + Number.EPSILON, gapTolerance: 0 },
      () => ({ estimate: 0, absoluteErrorBound: 0 }),
    );
    assert.equal(tiny.status, 'precision-limit');
  });
});
