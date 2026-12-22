import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { FrontierResearchEngine } from '../src/research/frontier-research.js';

describe('FrontierResearchEngine', () => {
  it('starts from explicit priors and selects the most uncertain experiment', () => {
    const engine = new FrontierResearchEngine();
    const next = engine.nextExperiment();
    assert.equal(next.hypothesisId, 'natural-gradient-trainability');
    assert.ok(next.priority > 0.9);
  });

  it('updates posterior from a reproducible supporting observation', () => {
    const engine = new FrontierResearchEngine();
    const before = engine.snapshot('qaoa-noise-aware-selection');
    const update = engine.observe({
      id: 'obs-1',
      hypothesisId: before.id,
      success: true,
      effectSize: 0.4,
      standardError: 0.1,
      sampleSize: 100,
      provenance: 'bench/noise-aware-2026-12-21.json',
      observedAt: '2026-12-21T00:00:00.000Z',
    });
    assert.ok(update.hypothesis.posterior > before.posterior);
    assert.equal(update.hypothesis.observations, 1);
  });

  it('rejects duplicate observations and invalid evidence', () => {
    const engine = new FrontierResearchEngine();
    const input = {
      id: 'obs-1',
      hypothesisId: 'advantage-boundary',
      success: false,
      effectSize: -0.2,
      standardError: 0.1,
      sampleSize: 10,
      provenance: 'test',
    };
    engine.observe(input);
    assert.throws(() => engine.observe(input), /already exists/);
    assert.throws(() => engine.observe({ ...input, id: 'obs-2', standardError: 0 }), /positive/);
  });
});
