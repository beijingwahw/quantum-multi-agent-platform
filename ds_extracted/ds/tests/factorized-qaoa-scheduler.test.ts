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

test('explicit bounded global CVaR objective uses convolved tails and retains actual joint readout in production', () => {
  const q = {
    ...config,
    cvarAlpha: 0.5,
    factorizedQaoa: {
      ...config.factorizedQaoa,
      cvar: { maxBins: 64, maxRationalBits: 4096, maxConvolutionWorkPerEvaluation: 1000 },
    },
  };
  const s = fixture(2, q);
  try {
    const r = s.scheduleBatchQuantum();
    assert.equal(r.assigned, 4);
    assert.equal(r.representation, 'factorized-subspace');
    const evidence = r.factorizedSubspace!;
    assert.equal(evidence.objectiveKind, 'global-lower-tail-cvar');
    assert.equal(evidence.cvarAlpha, 0.5);
    assert.ok(evidence.lowerTailCvar);
    assert.ok(evidence.normalizedObjectiveEnergy <= evidence.normalizedMeanEnergy + 1e-15);
    assert.ok(evidence.cvarConvolutionWork! > 0);
    assert.ok(evidence.evaluations <= 4);
    assert.equal(r.solutions[0]?.shotReadoutEvidence?.totalReads, 16);
  } finally {
    s.shutdown();
  }
});
test('insufficient explicit CVaR convolution work fails before any assignment, never falling back to local tails', () => {
  const q = {
    ...config,
    cvarAlpha: 0.5,
    factorizedQaoa: { ...config.factorizedQaoa, cvar: { maxConvolutionWorkPerEvaluation: 1 } },
  };
  const s = fixture(2, q);
  try {
    assert.throws(() => s.scheduleBatchQuantum(), /work budget/);
    assert.ok(s.getTasks().every((t) => t.status === 'pending'));
  } finally {
    s.shutdown();
  }
});

test('production factorized build admits aggregate cost and backing memory before reservation', () => {
  const s = fixture(3, {
    ...config,
    factorizedQaoa: { ...config.factorizedQaoa, maxFiberEntries: 11 },
  });
  try {
    assert.throws(() => s.scheduleBatchQuantum(), /Aggregate factor model/);
    assert.ok(s.getTasks().every((t) => t.status === 'pending'));
  } finally {
    s.shutdown();
  }
  const allowed = fixture(3, {
    ...config,
    factorizedQaoa: { ...config.factorizedQaoa, maxFiberEntries: 12 },
  });
  try {
    const r = allowed.scheduleBatchQuantum();
    assert.equal(r.assigned, 6);
    assert.equal(r.factorizedSubspace?.buildEvidence.reservedFiberEntries, 12);
    assert.equal(r.factorizedSubspace?.buildEvidence.independentCardinalityPreflight, true);
  } finally {
    allowed.shutdown();
  }
});

test('target probability is a frozen global objective; required unobserved target blocks reservation', () => {
  const target = {
    welfareThreshold: 1e9,
    maxBins: 1024,
    maxRationalBits: 16384,
    maxConvolutionWorkPerEvaluation: 1000,
    requireSelectedTarget: true,
  };
  const s = fixture(2, {
    ...config,
    factorizedQaoa: { ...config.factorizedQaoa, targetProbability: target },
  });
  try {
    target.welfareThreshold = -1e9;
    assert.throws(() => s.scheduleBatchQuantum(), /target not observed/);
    assert.ok(s.getTasks().every((t) => t.status === 'pending'));
  } finally {
    s.shutdown();
  }
  const allowed = fixture(2, {
    ...config,
    factorizedQaoa: {
      ...config.factorizedQaoa,
      targetProbability: { ...target, welfareThreshold: -1e9 },
    },
  });
  try {
    const report = allowed.scheduleBatchQuantum();
    assert.equal(report.assigned, 4);
    assert.equal(report.factorizedSubspace?.objectiveKind, 'global-target-probability');
    assert.equal(report.factorizedSubspace.targetEvidence?.observedTargetHits, 16);
    assert.deepEqual(report.factorizedSubspace.targetEvidence?.idealSingleReadProbability, {
      numerator: '1',
      denominator: '1',
    });
  } finally {
    allowed.shutdown();
  }
});

test('factorized ideal miss admission freezes rational tolerance and never applies an uncertified batch', () => {
  const tolerance = { numerator: 0, denominator: 1 };
  const impossible = fixture(2, {
    ...config,
    factorizedQaoa: {
      ...config.factorizedQaoa,
      targetProbability: {
        welfareThreshold: 1e9,
        maxIdealMissProbability: tolerance,
        maxConvolutionWorkPerEvaluation: 1000,
      },
    },
  });
  try {
    tolerance.numerator = 1;
    assert.throws(
      () => impossible.scheduleBatchQuantum(),
      /ideal target miss tolerance not certified/,
    );
    assert.ok(impossible.getTasks().every((t) => t.status === 'pending'));
  } finally {
    impossible.shutdown();
  }
  const certain = fixture(2, {
    ...config,
    factorizedQaoa: {
      ...config.factorizedQaoa,
      targetProbability: {
        welfareThreshold: -1e9,
        maxConvolutionWorkPerEvaluation: 1000,
        maxIdealMissProbability: { numerator: 0, denominator: 1 },
      },
    },
  });
  try {
    const report = certain.scheduleBatchQuantum();
    assert.equal(report.assigned, 4);
    const certificate = report.factorizedSubspace?.targetEvidence?.idealMissCertificate;
    assert.equal(certificate?.status, 'certified-within-tolerance');
    assert.equal(certificate?.shots, 16);
    assert.equal(certificate?.assumptions, 'identical-independent-Bernoulli-trials');
  } finally {
    certain.shutdown();
  }
  assert.throws(
    () =>
      fixture(2, {
        ...config,
        factorizedQaoa: {
          ...config.factorizedQaoa,
          targetProbability: {
            welfareThreshold: 0,
            maxIdealMissProbability: { numerator: 2, denominator: 1 },
          },
        },
      }),
    /ideal miss tolerance/,
  );
});
