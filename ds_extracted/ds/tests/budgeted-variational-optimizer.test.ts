import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  optimizeBudgetedVariational,
  type BudgetedVariationalRequest,
  type VariationalObjectiveEvaluator,
} from '../src/research/budgeted-variational-optimizer.js';
const q: BudgetedVariationalRequest = {
  method: 'adam-spsa',
  initial: [0.8, -0.8, 0.6],
  bounds: [0, 1, 2].map(() => ({ min: -1, max: 1 })),
  maxEvaluations: 23,
  maxShots: 2300,
  shotsPerEvaluation: 100,
  validationPairs: 2,
  seed: 42,
  learningRate: 0.1,
  probeRadius: 0.1,
  evidenceOrigin: 'synthetic',
};
const loss = (x: readonly number[]) => x.reduce((sum, v) => sum + v * v, 0) / x.length;
const evaluation: VariationalObjectiveEvaluator = (req) => ({
  artifactId: 'trial-' + req.sequence,
  evidenceOrigin: 'synthetic',
  outcomes: [{ value: loss(req.parameters), count: req.requestedShots }],
});
test('SPSA has two calls per gradient and held-out validation uses the reserved independent budget', async () => {
  const r = await optimizeBudgetedVariational(q, evaluation);
  assert.equal(r.status, 'complete');
  assert.equal(r.gradientCallsPerIteration, 2);
  assert.equal(r.iterations, 9);
  assert.equal(r.attemptedEvaluations, 22);
  assert.equal(r.chargedShots, 2200);
  assert.equal(r.records.filter((a) => a.phase === 'gradient').length, 18);
  assert.equal(r.validation?.shotsPerArm, 200);
  assert.equal(new Set(r.records.map((a) => a.seed)).size, r.records.length);
  assert.ok(loss(r.finalParameters) < loss(q.initial));
  assert.equal(r.validation?.finalMean, loss(r.finalParameters));
  assert.ok(r.records.every((a) => a.parameters.every((x) => x >= -1 && x <= 1)));
  const repeat = await optimizeBudgetedVariational(q, evaluation);
  assert.deepEqual(repeat, r);
  const fd = await optimizeBudgetedVariational(
    { ...q, method: 'adam-finite-difference' },
    evaluation,
  );
  assert.equal(fd.gradientCallsPerIteration, 6);
  assert.equal(fd.iterations, 3);
  assert.equal(fd.attemptedEvaluations, 22);
});
test('equal shot cap wins over call cap and no partial gradient or validation overrun', async () => {
  const r = await optimizeBudgetedVariational({ ...q, maxShots: 750 }, evaluation);
  assert.equal(r.attemptedEvaluations, 6);
  assert.equal(r.chargedShots, 600);
  assert.equal(r.iterations, 1);
  assert.equal(r.validation?.shotsPerArm, 200);
  assert.equal(r.unusedShots, 150);
  await assert.rejects(
    () => optimizeBudgetedVariational({ ...q, maxShots: 399 }, evaluation),
    /reserve/,
  );
});
test('failed or reused artifacts are charged, do not promote partial updates, and abort is honored', async () => {
  const bad = await optimizeBudgetedVariational(q, (req) => ({
    artifactId: 'reused',
    evidenceOrigin: 'synthetic',
    outcomes: [{ value: 0.2, count: req.requestedShots }],
  }));
  assert.equal(bad.status, 'evaluation-failed');
  assert.match(bad.reason!, /reused/);
  assert.equal(bad.attemptedEvaluations, 2);
  assert.equal(bad.actualEvaluations, 1);
  assert.equal(bad.iterations, 0);
  assert.equal(bad.chargedShots, 200);
  assert.equal(bad.validation, null);
  const ac = new AbortController();
  const aborted = await optimizeBudgetedVariational({ ...q, signal: ac.signal }, (req) => {
    ac.abort();
    return evaluation(req);
  });
  assert.equal(aborted.status, 'aborted');
  assert.equal(aborted.attemptedEvaluations, 1);
  assert.equal(aborted.iterations, 0);
  const invalid = await optimizeBudgetedVariational(q, (req) => ({
    artifactId: String(req.sequence),
    evidenceOrigin: 'synthetic',
    outcomes: [{ value: 0.2, count: req.requestedShots - 1 }],
  }));
  assert.equal(invalid.status, 'evaluation-failed');
  assert.match(invalid.reason!, /shot count/);
});
