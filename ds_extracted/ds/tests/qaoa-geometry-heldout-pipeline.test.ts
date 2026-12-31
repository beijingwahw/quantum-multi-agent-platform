import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareQaoaGeometryHeldoutPipeline as prepare } from '../src/research/qaoa-geometry-heldout-pipeline.js';
import { auditQaoaHeldoutObjective as audit } from '../src/research/qaoa-heldout-objective-gate.js';
const base = {
  contextId: 'bound-model',
  objective: {
    denominator: 10,
    fields: [10, -3],
    couplings: [{ left: 0, right: 1, numerator: 7 }],
  },
  frozenTick: 100,
  radiusNumerator: 1,
  radiusDenominator: 10,
  minImprovementNumerator: 1,
  minImprovementDenominator: 10,
  maximumFailureNumerator: 1,
  maximumFailureDenominator: 5,
  initialAngles: [0.2, 0.1, 0.4, 0.3],
  tangentWorkPerEvaluation: 100000,
  refinement: {
    candidateFactor: Array.from({ length: 4 }, (_, i) =>
      Array.from({ length: 4 }, (_, j) => Number(i === j)),
    ),
    maximumStepLength: 0.2,
    minimumStepLength: 0.001,
    ridge: 0.01,
    minimumDecrease: 1e-10,
    maxEvaluationsPerArm: 8,
    maxAcceptedIterations: 3,
    maxTotalWork: 1000000,
  },
};
test('single exact objective binds all reference proposal angles to one independently auditable frozen plan', () => {
  const result = prepare(base);
  if (result.status !== 'frozen') assert.fail('distinct improving proposal expected');
  assert.ok(result.plan.proposals.length >= 2 && result.plan.proposals.length <= 3);
  assert.equal(
    result.aliases.find((x) => x.method === 'supplied-psd')?.representativeId,
    result.aliases.find((x) => x.method === 'identity')?.representativeId,
  );
  assert.deepEqual(result.plan.objective, base.objective);
  for (const a of result.simulation.arms)
    assert.deepEqual(
      result.plan.proposals.find(
        (p) => p.id === result.aliases.find((x) => x.method === a.method)?.representativeId,
      )?.angles,
      a.finalAngles,
    );
  const cohorts = result.plan.proposals.map((p) => ({
    proposalId: p.id,
    planDigest: result.binding.planDigest,
    executionId: 'synthetic-' + p.id,
    evidenceOrigin: 'synthetic' as const,
    firstShotTick: 101,
    shots: 1000,
    outcomes: [{ bits: p.id === 'baseline' ? '00' : '10', count: 1000 }],
  }));
  const observed = audit({
    plan: result.plan,
    cohorts,
    assumption: 'independent-fresh-complete-shots-within-each-frozen-proposal',
  });
  assert.equal(observed.confidenceQualified, true);
  assert.ok(observed.rows.slice(1).every((x) => x.improvementCertified));
  // Changing a proposal after this freeze invalidates every cohort binding.
  assert.throws(
    () =>
      audit({
        plan: {
          ...result.plan,
          proposals: result.plan.proposals.map((p) =>
            p.id !== 'baseline' ? { ...p, angles: [0, 0, 0, 0] } : p,
          ),
        },
        cohorts,
        assumption: 'independent-fresh-complete-shots-within-each-frozen-proposal',
      }),
    /mismatched/,
  );
});

test('no distinct geometry proposal creates no ambiguous held-out measurement request', () => {
  const first = prepare(base);
  const result = prepare({
    ...base,
    refinement: { ...base.refinement, maxTotalWork: first.simulation.baselineWork },
  });
  assert.equal(result.status, 'no-distinct-proposal');
  assert.equal(result.plan, null);
  assert.ok(result.aliases.every((a) => a.representativeId === 'baseline'));
});
