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

describe('bounded evidence log-odds ledger', () => {
  const observation = {
    id: 'evidence',
    hypothesisId: 'natural-gradient-trainability',
    success: true,
    effectSize: 10,
    standardError: 0.01,
    sampleSize: 10000,
    provenance: 'synthetic-registered-model',
  };
  it('refuses nonfinite/fractional sample sizes, contradictory direction and invalid timestamps without mutating history', () => {
    const engine = new FrontierResearchEngine();
    for (const sampleSize of [NaN, Infinity, 0, 1.5, Number.MAX_SAFE_INTEGER + 1])
      assert.throws(() => engine.observe({ ...observation, sampleSize }), /sampleSize/);
    assert.throws(() => engine.observe({ ...observation, effectSize: -1 }), /contradicts/);
    assert.throws(() => engine.observe({ ...observation, observedAt: 'unverified' }), /timestamp/);
    assert.equal(engine.snapshot(observation.hypothesisId).observations, 0);
  });
  it('recoverably accumulates large cancelling evidence despite saturated numeric display', () => {
    const engine = new FrontierResearchEngine();
    for (let i = 0; i < 10; i++) engine.observe({ ...observation, id: `yes-${i}` });
    const saturated = engine.snapshot(observation.hypothesisId);
    assert.equal(saturated.evidenceLogOdds, 120);
    assert.equal(saturated.status, 'supported');
    for (let i = 0; i < 10; i++)
      engine.observe({ ...observation, id: `no-${i}`, success: false, effectSize: -10 });
    const recovered = engine.snapshot(observation.hypothesisId);
    assert.equal(recovered.evidenceLogOdds, 0);
    assert.equal(recovered.posterior, 0.5);
    assert.equal(recovered.status, 'inconclusive');
    assert.equal(recovered.observations, 20);
  });
  it('positive effect below a preregistered criterion is inconclusive and n does not double-count a standard error', () => {
    const engine = new FrontierResearchEngine();
    const uncertain = engine.observe({
      ...observation,
      success: false,
      effectSize: 0.1,
      standardError: 0.1,
    });
    assert.equal(uncertain.logEvidence, 0);
    assert.equal(uncertain.hypothesis.status, 'inconclusive');
    const a = engine.observe({
      ...observation,
      id: 'a',
      sampleSize: 100,
      effectSize: 0.2,
      standardError: 0.1,
    });
    const b = engine.observe({
      ...observation,
      id: 'b',
      sampleSize: 10000,
      effectSize: 0.2,
      standardError: 0.1,
    });
    assert.equal(a.logEvidence, 2);
    assert.equal(b.logEvidence, 2);
    assert.equal(a.hypothesis.scoreModel, 'bounded-z-log-odds-v2');
  });
  it('a large prior alone cannot promote a claim or accept a reversed threshold', () => {
    const h = {
      id: 'high-prior',
      track: 'error-aware-qaoa' as const,
      title: 'declared',
      claim: 'declared',
      prior: 0.99,
    };
    assert.throws(
      () => new FrontierResearchEngine([{ ...h, supportThreshold: 0.3, refutationThreshold: 0.7 }]),
      /lower/,
    );
    const engine = new FrontierResearchEngine([h]);
    assert.equal(engine.snapshot(h.id).status, 'proposed');
    const neutral = engine.observe({
      ...observation,
      hypothesisId: h.id,
      success: false,
      effectSize: 0,
    });
    assert.equal(neutral.hypothesis.status, 'inconclusive');
  });
});
