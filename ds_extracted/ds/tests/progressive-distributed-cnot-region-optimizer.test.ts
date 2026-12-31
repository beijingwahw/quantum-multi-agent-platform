import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  optimizeProgressiveDistributedCnotRegions,
  type ProgressiveDistributedCnotRegionOptimizerRequest,
} from '../src/research/progressive-distributed-cnot-region-optimizer.js';
import { verifyProgressiveDistributedCnotRegions } from '../src/research/progressive-distributed-cnot-region-optimizer-replay.js';
test('progressive current-boundary reconstruction cancels previously separated remote CNOTs', () => {
  const r: ProgressiveDistributedCnotRegionOptimizerRequest = {
    qubitCount: 3,
    placement: ['A', 'B', 'B'],
    gates: [
      { control: 1, target: 2 },
      { control: 0, target: 1 },
      { control: 0, target: 1 },
      { control: 1, target: 2 },
    ],
    remoteGatePenalty: 9,
    maximumStates: 1000,
    maximumTransitions: 10000,
    maximumRegionGates: 2,
    maximumRegions: 20,
    maximumAggregateTransitionBudget: 200000,
  };
  const p = optimizeProgressiveDistributedCnotRegions(r);
  assert.ok(p.certificate);
  assert.equal(p.certificate.originalWeightedCost, 22);
  assert.equal(p.certificate.stages[0]?.afterCost, 22);
  assert.equal(p.certificate.stages[1]?.afterCost, 2);
  assert.equal(p.certificate.finalRemoteGates, 0);
  assert.equal(
    verifyProgressiveDistributedCnotRegions(r, p).status,
    'verified-progressive-distributed-CNOT-region-rewrite',
  );
  const bad = structuredClone(p);
  bad.certificate.stages[1]!.regions[0]!.committed = false;
  assert.equal(verifyProgressiveDistributedCnotRegions(r, bad).status, 'proof-mismatch');
  assert.equal(
    optimizeProgressiveDistributedCnotRegions({ ...r, maximumRegions: 1 }).certificate,
    null,
  );
});
