import assert from 'node:assert/strict';
import {
  bruteForceOptimum,
  assignmentObjectiveDigest,
  couplingKey,
  type AssignmentProblem,
} from '../src/core/quantum-optimizer.js';
import { LocalQuantumBackend } from '../src/core/qpu/quantum-backend.js';
import { solveAssignmentOnBackend } from '../src/core/qpu/solve.js';
import {
  evaluateAssignmentEndToEndBenchmark,
  type AssignmentEndToEndBenchmarkRequest,
} from '../src/research/assignment-end-to-end-benchmark.js';
const rows = [];
for (let seed = 0; seed < 12; seed++) {
  const m = 2 + (seed % 2),
    n = m + 1,
    weights = Array.from({ length: m }, (_, t) =>
      Array.from({ length: n }, (_, a) => 1 + ((seed * 7 + t * 11 + a * 13 + t * a) % 17)),
    ),
    couplings = new Map<number, number>();
  for (let i = 0; i < m * n; i++)
    for (let j = i + 1; j < m * n; j++)
      if ((seed + i * 3 + j * 5) % 11 === 0)
        couplings.set(couplingKey(i, j, m * n), ((seed + i + j) % 7) - 3);
  const p: AssignmentProblem = {
    taskIds: Array.from({ length: m }, (_, i) => 't' + i),
    agentIds: Array.from({ length: n }, (_, i) => 'a' + i),
    weights,
    ineligible: Array.from({ length: m }, () => new Array<boolean>(n).fill(false)),
    couplings,
    penaltyOneHot: 100,
    penaltyCapacity: 100,
  };
  const frozen = bruteForceOptimum(p),
    target = frozen.exactWelfareUnits!;
  assert.ok(target);
  const frozenAt = Date.now();
  await new Promise((resolve) => setTimeout(resolve, 2));
  const evalAt = Date.now();
  if (evalAt <= frozenAt) throw new Error('noncausal benchmark clock');
  const quantum: Array<AssignmentEndToEndBenchmarkRequest['quantum']['attempts'][number]> = [],
    classical: typeof quantum = [];
  for (let i = 0; i < 3; i++) {
    const qStart = process.hrtime.bigint(),
      boundaries: bigint[] = [];
    const actual = await solveAssignmentOnBackend(
      p,
      new LocalQuantumBackend(),
      { captureAssignmentTiming: true, numReads: 128 },
      () => {
        const t = process.hrtime.bigint() - qStart;
        boundaries.push(t);
        return Number(t) / 1e6;
      },
    );
    const qEnd = process.hrtime.bigint() - qStart;
    assert.equal(boundaries.length, 4);
    const [initial, dispatch, returned, finished] = boundaries;
    assert.ok(
      initial !== undefined &&
        dispatch !== undefined &&
        returned !== undefined &&
        finished !== undefined &&
        dispatch > 0n &&
        returned > dispatch &&
        qEnd > returned,
    );
    quantum.push({
      trialId: String(i),
      outcome: 'completed',
      startTick: 0,
      endTick: Number(qEnd),
      phases: [
        { phase: 'preprocess', startTick: 0, endTick: Number(dispatch) },
        { phase: 'quantum-simulation', startTick: Number(dispatch), endTick: Number(returned) },
        { phase: 'postprocess', startTick: Number(returned), endTick: Number(qEnd) },
      ],
      assignment: actual.assignment,
      qpuExecutions: 0,
      simulatorExecutions: 1,
      cpuWorkers: 1,
      gpuWorkers: 0,
    });
    const cStart = process.hrtime.bigint(),
      strong = bruteForceOptimum(p),
      cEnd = process.hrtime.bigint() - cStart;
    assert.equal(strong.exactWelfareUnits, target);
    classical.push({
      trialId: String(i),
      outcome: 'completed',
      startTick: 0,
      endTick: Number(cEnd),
      phases: [{ phase: 'classical-solver', startTick: 0, endTick: Number(cEnd) }],
      assignment: strong.assignment,
      qpuExecutions: 0,
      cpuWorkers: 1,
      gpuWorkers: 0,
    });
  }
  const comparison = evaluateAssignmentEndToEndBenchmark({
    contextId: 'local-' + seed,
    problem: p,
    problemDigest: assignmentObjectiveDigest(p, 'hardware-qubo'),
    frozenTargetId: 'independent-' + seed,
    targetWelfareUnits: target,
    targetFrozenEpochMs: frozenAt,
    evaluationStartEpochMs: evalAt,
    tickUnit: 'ns-local-monotonic',
    budgetTicks: 1000000000,
    quantum: {
      id: 'local-subspace-simulator',
      family: 'quantum-hybrid',
      evidenceOrigin: 'simulated',
      timingScope: 'full-user-elapsed',
      scopePolicyId: 'full-v1',
      excludedPhases: [],
      attempts: quantum,
    },
    classical: {
      id: 'exact-enumeration',
      family: 'classical',
      evidenceOrigin: 'simulated',
      timingScope: 'full-user-elapsed',
      scopePolicyId: 'full-v1',
      excludedPhases: [],
      attempts: classical,
    },
    confidence: 0.95,
    maxExactDiscordant: 100,
    assumption: 'descriptive-matched-trials',
    maxWork: 100000,
  });
  // These repeated local deterministic examples do not warrant an IID hardware
  // advantage interpretation; the output is a real accounting/witness smoke.
  assert.ok(comparison.classical.attempts.every((x) => x.hit));
  assert.equal(comparison.quantumAdvantageClaimAllowed, false);
  assert.equal(comparison.statistics.inferenceStatus, 'descriptive-no-inference');
  rows.push({
    seed,
    logicalQubits: m * n,
    quantumTargetHits: comparison.quantum.attempts.filter((x) => x.hit).length,
    classicalTargetHits: comparison.classical.attempts.filter((x) => x.hit).length,
    simulatorCalls: comparison.quantum.attempts.reduce((s, x) => s + x.simulatorExecutions, 0),
    hardwareQpuCalls: 0,
    quantumTicks: comparison.quantum.attempts.map((x) => x.durationTicks),
    classicalTicks: comparison.classical.attempts.map((x) => x.durationTicks),
  });
}
console.log(
  JSON.stringify(
    {
      instances: rows.length,
      pairedTrials: rows.length * 3,
      scope: 'real-local-simulation-accounting-smoke-not-hardware-advantage',
      rows,
    },
    null,
    2,
  ),
);
