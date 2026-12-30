import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  planCircuitBoundaryElasticSimulation,
  type CircuitBoundaryElasticSimulationRequest,
} from '../src/research/circuit-boundary-elastic-simulation-plan.js';
const b = { stateDestroyed: true, resultsPersisted: true };
function fixture(t: number, deadlineTicks = 20): CircuitBoundaryElasticSimulationRequest {
  return {
    initialNodes: 8,
    maxNodes: 8,
    deadlineTicks,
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
          { nodes: 1, durationTicks: t },
          { nodes: 8, durationTicks: t },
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
  };
}
test('resize hysteresis charges overhead and chooses hold or shrink based on lifetime cost and deadline', () => {
  const a = planCircuitBoundaryElasticSimulation(fixture(1));
  assert.equal(a.certificate?.optimal?.totalNodeTicks, '24');
  assert.equal(a.certificate?.immediateSmallestBaseline?.totalNodeTicks, '33');
  const b = planCircuitBoundaryElasticSimulation(fixture(3));
  assert.equal(b.certificate?.optimal?.totalNodeTicks, '35');
  assert.equal(b.certificate?.optimal?.finishTick, 7);
  assert.equal(b.certificate?.holdInitialBaseline?.totalNodeTicks, '40');
  const c = planCircuitBoundaryElasticSimulation(fixture(3, 6));
  assert.equal(c.certificate?.optimal?.totalNodeTicks, '40');
  assert.equal(c.certificate?.immediateSmallestBaseline, null);
});
test('live-state and nonpersisted output forbid resize regardless of node-tick savings', () => {
  const r = fixture(3);
  const circuits = r.circuits.map((c, i) =>
    i === 0 ? { ...c, completedBoundary: { stateDestroyed: false, resultsPersisted: true } } : c,
  );
  const p = planCircuitBoundaryElasticSimulation({ ...r, circuits });
  assert.equal(p.certificate?.optimal?.totalNodeTicks, '40');
});
