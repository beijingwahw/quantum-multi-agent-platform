import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { evaluateFixedShotMitigation } from '../src/research/fixed-shot-mitigation.js';
import type { FixedShotMitigationModel } from '../src/research/fixed-shot-mitigation.js';

const fixture: FixedShotMitigationModel = {
  reference: 'synthetic',
  idealMean: 0.8,
  rawMean: 0.64,
  foldedMean: 0.4096,
  foldedScale: 3,
  totalShots: 64,
};

describe('Fixed-shot mitigation model', () => {
  it('detects the bias-variance crossover without pretending it is a hardware threshold', () => {
    const low = evaluateFixedShotMitigation(fixture);
    assert.deepEqual(low.allocation, { rawShots: 46, foldedShots: 18 });
    assert.ok(Math.abs(low.extrapolated.mean - 0.7552) < 1e-12);
    assert.ok(low.extrapolated.squaredBias < low.raw.squaredBias);
    assert.ok(Math.abs(low.extrapolated.mse - 0.04244) < 1e-5);
    assert.ok(Math.abs(low.raw.mse - 0.034825) < 1e-6);
    assert.equal(low.modelImprovement, false);
    assert.ok(low.reasons.includes('no-raw-mse-improvement'));
    const high = evaluateFixedShotMitigation({ ...fixture, totalShots: 128 });
    assert.deepEqual(high.allocation, { rawShots: 92, foldedShots: 36 });
    assert.ok(Math.abs(high.extrapolated.mse - 0.02223) < 1e-5);
    assert.equal(high.modelImprovement, true);
  });

  it('blocks apparent improvement when the matched-shot signal-destruction control wins', () => {
    const r = evaluateFixedShotMitigation({ ...fixture, idealMean: 0.96, totalShots: 4000 });
    assert.ok(r.extrapolated.mse < r.raw.mse);
    assert.ok(r.noSignalControl.mse < r.extrapolated.mse);
    assert.equal(r.modelImprovement, false);
    assert.ok(r.reasons.includes('no-negative-control-improvement'));
    assert.equal(r.allocation.rawShots + r.allocation.foldedShots, 4000);
  });

  it('does not clip an unphysical extrapolated expectation into an apparent pass', () => {
    const r = evaluateFixedShotMitigation({ ...fixture, rawMean: 0.9, foldedMean: 0.0 });
    assert.ok(r.extrapolated.mean > 1);
    assert.equal(r.modelImprovement, false);
    assert.ok(r.reasons.includes('unphysical-extrapolation'));
  });

  it('matches exhaustive integer allocation on small budgets and degenerate variances', () => {
    for (const rawMean of [-1, -0.4, 0, 0.64, 1]) {
      for (const foldedMean of [-1, -0.2, 0.4096, 1]) {
        for (const totalShots of [2, 3, 7, 16, 64]) {
          const r = evaluateFixedShotMitigation({ ...fixture, rawMean, foldedMean, totalShots });
          const varianceAt = (n: number) =>
            (r.weights.raw ** 2 * (1 - rawMean ** 2)) / n +
            (r.weights.folded ** 2 * (1 - foldedMean ** 2)) / (totalShots - n);
          const best = Math.min(
            ...Array.from({ length: totalShots - 1 }, (_, i) => varianceAt(i + 1)),
          );
          assert.ok(Math.abs(r.extrapolated.variance - best) < 1e-12);
          assert.equal(r.allocation.rawShots + r.allocation.foldedShots, totalShots);
        }
      }
    }
  });

  it('rejects unsupported evidence, invalid means, scale and count domains', () => {
    for (const invalid of [
      { ...fixture, reference: 'measured' },
      { ...fixture, idealMean: Number.NaN },
      { ...fixture, rawMean: -1.01 },
      { ...fixture, foldedMean: Number.POSITIVE_INFINITY },
      { ...fixture, foldedScale: 1 },
      { ...fixture, foldedScale: Number.POSITIVE_INFINITY },
      { ...fixture, totalShots: 1 },
      { ...fixture, totalShots: 2.5 },
      { ...fixture, totalShots: Number.MAX_SAFE_INTEGER + 1 },
    ]) {
      assert.throws(() => evaluateFixedShotMitigation(invalid as FixedShotMitigationModel));
    }
    const large = evaluateFixedShotMitigation({
      ...fixture,
      totalShots: Number.MAX_SAFE_INTEGER,
      foldedScale: 1 + Number.EPSILON,
    });
    assert.ok(Number.isFinite(large.extrapolated.mse));
    assert.equal(large.allocation.rawShots + large.allocation.foldedShots, Number.MAX_SAFE_INTEGER);
  });
});
