import assert from 'node:assert/strict';
import { test } from 'node:test';
import { QuantumScheduler, type QuantumEngineConfig } from '../src/core/quantum-scheduler.js';
import type { Agent } from '../src/types/quantum-types.js';

const config: QuantumEngineConfig = {
  subspaceCap: 2,
  layers: 1,
  shots: 16,
  seed: 17,
  maxOptimizationEvaluationsPerSolve: 4,
  factorizedQaoa: {
    maxFactorDimension: 2,
    maxTotalFactorStates: 64,
    maxProofNodes: 10000,
    maxProofWork: 500000,
    maxWork: 100000,
    maxEvaluations: 12,
  },
};
function fixture(pairs: number, quantum: QuantumEngineConfig = config, cross = false) {
  const s = new QuantumScheduler({
    scheduling: { autoSchedule: false, quantumAlgorithm: 'quantum-qaoa', quantum },
  });
  for (let i = 0; i < 2 * pairs; i++) {
    const a: Agent = {
      id: 'a' + i,
      name: 'a' + i,
      type: 'developer',
      capabilities: ['pair' + Math.floor(i / 2)],
      state: 'idle',
      load: i,
      position: { x: 0, y: 0, z: 0 },
      quantumEntanglement: cross && i === 0 ? ['a2'] : [],
      lastHeartbeat: new Date(),
    };
    s.registerAgent(a);
    s.submitTask({
      name: 't' + i,
      type: 'batch',
      priority: 'high',
      requirements: [
        { type: 'capability', name: 'pair' + Math.floor(i / 2), value: null, weight: 1 },
      ],
      dependencies: [],
      estimatedDuration: 100,
      actualDuration: 0,
      status: 'pending',
    });
  }
  return s;
}
for (const asyncMode of [false, true])
  test(`strict opt-in ${asyncMode ? 'async' : 'sync'} production batch solves a million-state ideal product with bounded factor registers and joint shots`, async () => {
    const s = fixture(20);
    try {
      const r = asyncMode ? await s.scheduleBatchQuantumAsync() : s.scheduleBatchQuantum();
      assert.equal(r.engine, 'qaoa');
      assert.equal(r.representation, 'factorized-subspace');
      assert.equal(r.assigned, 40);
      assert.equal(r.chunks, 1);
      assert.equal(r.factorizedSubspace?.globalFeasibleDimension, '1048576');
      assert.equal(r.factorizedSubspace?.sumFactorDimensions, 40);
      assert.equal(r.factorizedSubspace?.componentCount, 20);
      assert.equal(r.factorizedSubspace?.allCandidateAgentsRetained, true);
      assert.equal(r.factorizedSubspace?.evaluationLimit, 4);
      assert.ok(r.factorizedSubspace.evaluations <= 4);
      assert.equal(r.solutions[0]?.shotReadoutEvidence?.totalReads, 16);
      assert.equal(r.optimalityEvidence?.exactLocalSolverReferenceComplete, true);
      assert.equal(r.optimalityEvidence?.batchGlobalOptimalityProven, false);
      assert.equal(new Set(r.assignments.map((x) => x.agentId)).size, 40);
      assert.ok(r.solutions[0]?.application?.fullyApplied);
    } finally {
      s.shutdown();
    }
  });
test('strict factorized route rejects nonadditive connected graph and over-budget complete agent pool before reservation', () => {
  for (const mode of ['cross', 'agent-budget'] as const) {
    const s = fixture(
      2,
      mode === 'agent-budget'
        ? { ...config, factorizedQaoa: { ...config.factorizedQaoa, maxAgents: 2 } }
        : config,
      mode === 'cross',
    );
    try {
      assert.throws(
        () => s.scheduleBatchQuantum(),
        /factorization proof required|agent universe exceeds/,
      );
      assert.ok(s.getTasks().every((t) => t.status === 'pending'));
    } finally {
      s.shutdown();
    }
  }
});
test('explicit mean common-angle factor route rejects incompatible objectives rather than silently changing them', () => {
  for (const q of [
    { ...config, cvarAlpha: 0.5 },
    { ...config, angleMode: 'multi' as const },
    { ...config, select: 'born' as const },
    { ...config, subspaceObjectivePrecision: 'legacy-binary64' as const },
  ]) {
    assert.throws(
      () => new QuantumScheduler({ scheduling: { quantumAlgorithm: 'quantum-qaoa', quantum: q } }),
      /common layer angles/,
    );
  }
});
test('factorized configuration is independently snapshotted, not mutable by caller after validation', () => {
  const local = { ...config, factorizedQaoa: { ...config.factorizedQaoa, maxAgents: 8 } };
  const s = fixture(2, local);
  try {
    local.factorizedQaoa.maxAgents = 2;
    assert.equal(s.scheduleBatchQuantum().assigned, 4);
  } finally {
    s.shutdown();
  }
});
