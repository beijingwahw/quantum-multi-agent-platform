import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  comparePairedQuotaQaoaAblation,
  type PairedQuotaQaoaAblationRequest,
} from '../src/research/paired-quota-qaoa-ablation.js';
const r: PairedQuotaQaoaAblationRequest = {
  problem: {
    taskIds: ['t'],
    agentIds: ['a', 'b'],
    weights: [[5, 1]],
    ineligible: [[false, false]],
    couplings: new Map<number, number>(),
    penaltyOneHot: 5,
    penaltyCapacity: 5,
  },
  labels: [[null, { color: 'reserve', units: 2 }]],
  quotas: [{ color: 'reserve', minimumUnits: 1 }],
  objective: 'strict-quotas',
  maxNodes: 100,
  maxWork: 1000,
  maxVariables: 16,
  maxCompileWork: 10000,
  layers: 1,
  maxTotalSimulatorWork: 100000,
  baselineMaxSimulatorWork: 100000,
  optimizer: {
    method: 'adam-spsa',
    initial: [0.3, 0.6],
    bounds: [
      { min: -Math.PI, max: Math.PI },
      { min: -Math.PI / 2, max: Math.PI / 2 },
    ],
    maxEvaluations: 6,
    maxShots: 192,
    shotsPerEvaluation: 32,
    validationPairs: 1,
    seed: 42,
    learningRate: 0.03,
    probeRadius: 0.1,
  },
  pairedSeeds: [1, 42, 99],
  maxEnsembleEvaluations: 36,
  maxEnsembleShots: 1152,
  maxEnsembleSimulatorWork: 1000000,
};
test('paired quota ablation retains every seed, exact observed differences and only conditional run-level inference', async () => {
  const result = await comparePairedQuotaQaoaAblation(r);
  assert.equal(result.status, 'complete');
  const e = result.evidence;
  assert.ok(e);
  assert.deepEqual(
    e.results.map((x) => x.seed),
    r.pairedSeeds,
  );
  assert.equal(e.chargedShots, 1152);
  assert.equal(e.actualEvaluations, 36);
  assert.equal(e.heldOutShotsPerArm, 96);
  assert.equal(
    e.observedHitDifference,
    e.results.reduce((s, x) => s + x.difference, 0),
  );
  assert.equal(e.positivePairs + e.negativePairs + e.tiedPairs, 3);
  assert.equal(e.conditionalTwoSidedSignP, null);
  const assumed = await comparePairedQuotaQaoaAblation({
    ...r,
    independentSeedSamplingDeclared: true,
  });
  assert.ok(assumed.evidence?.conditionalTwoSidedSignP);
  assert.deepEqual(assumed.evidence?.results, e.results);
  assert.equal(
    (await comparePairedQuotaQaoaAblation({ ...r, maxEnsembleShots: 100 })).status,
    'ensemble-budget-exhausted',
  );
  await assert.rejects(
    () => comparePairedQuotaQaoaAblation({ ...r, pairedSeeds: [1, 1] }),
    /paired/,
  );
});
