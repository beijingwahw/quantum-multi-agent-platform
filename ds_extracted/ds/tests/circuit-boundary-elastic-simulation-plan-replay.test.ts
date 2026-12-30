import assert from 'node:assert/strict';
import { test } from 'node:test';
import { planCircuitBoundaryElasticSimulation } from '../src/research/circuit-boundary-elastic-simulation-plan.js';
import { verifyCircuitBoundaryElasticSimulation } from '../src/research/circuit-boundary-elastic-simulation-plan-replay.js';
const b = { stateDestroyed: true, resultsPersisted: true };
test('independent exhaustive route oracle verifies DP labels and rejects zero-cost resize fabrication', () => {
  const r = {
      initialNodes: 8,
      maxNodes: 8,
      deadlineTicks: 20,
      resizeTicks: 1,
      initialBoundary: b,
      maxDpLabels: 1000,
      circuits: [
        {
          id: 'large1',
          minimumNodes: 8,
          runtimeOptions: [{ nodes: 8, durationTicks: 1 }],
          completedBoundary: b,
        },
        {
          id: 'small',
          minimumNodes: 1,
          runtimeOptions: [
            { nodes: 1, durationTicks: 3 },
            { nodes: 8, durationTicks: 3 },
          ],
          completedBoundary: b,
        },
        {
          id: 'large2',
          minimumNodes: 8,
          runtimeOptions: [{ nodes: 8, durationTicks: 1 }],
          completedBoundary: b,
        },
      ],
    },
    p = planCircuitBoundaryElasticSimulation(r),
    a = verifyCircuitBoundaryElasticSimulation(r, p, 2);
  assert.equal(a.status, 'verified-exact-elastic-simulation-plan');
  assert.equal(a.certificate?.optimal?.totalNodeTicks, '35');
  const bad = structuredClone(p);
  if (!bad.certificate?.optimal) throw new Error('missing plan');
  bad.certificate.optimal.steps[1]!.resizeNodeTicks = '0';
  assert.equal(verifyCircuitBoundaryElasticSimulation(r, bad, 2).status, 'proof-mismatch');
});
