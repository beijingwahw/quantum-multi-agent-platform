import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LocalQuantumBackend } from '../src/core/qpu/quantum-backend.js';
import { solveAssignmentOnBackend } from '../src/core/qpu/solve.js';
import { buildSubspaceModel, annealSolveSubspace } from '../src/core/subspace-optimizer.js';
import type { AssignmentProblem } from '../src/core/quantum-optimizer.js';
import { sampleBestReadoutByShots } from '../src/core/solver-common.js';
import { QuantumScheduler } from '../src/core/quantum-scheduler.js';
const p: AssignmentProblem = {
  taskIds: ['t'],
  agentIds: ['a', 'b'],
  weights: [[1, 2]],
  ineligible: [[false, false]],
  couplings: new Map(),
  penaltyOneHot: 3,
  penaltyCapacity: 3,
};
test('one actual local simulator shot has measured frequency one, not its analytic Born probability', async () => {
  const x = await solveAssignmentOnBackend(p, new LocalQuantumBackend({ tau: 1, steps: 1 }), {
    numReads: 1,
  });
  assert.equal(x.totalReads, 1);
  assert.equal(x.sampleFrequency, 1);
  assert.equal(x.observedSampleOccurrences, 1);
  assert.ok(
    x.analyticBornProbability !== undefined && Math.abs(x.analyticBornProbability - 0.5) < 1e-12,
  );
  assert.equal(x.executionOrigin, 'local-simulated');
});
test('sampled selection exposes an integer count distinct from deterministic argmax evidence', () => {
  const m = buildSubspaceModel(p)!;
  const x = annealSolveSubspace(m, {
    anneal: { tau: 1, steps: 1 },
    select: 'shots-best',
    shots: 7,
    seed: 4,
  });
  assert.ok(x.shotReadoutEvidence);
  assert.equal(x.shotReadoutEvidence.totalReads, 7);
  assert.ok(
    x.shotReadoutEvidence.selectedOccurrences >= 1 &&
      x.shotReadoutEvidence.selectedOccurrences <= 7,
  );
  assert.equal(
    x.shotReadoutEvidence.observedFrequency,
    x.shotReadoutEvidence.selectedOccurrences / 7,
  );
  assert.equal(
    annealSolveSubspace(m, { anneal: { tau: 1, steps: 1 }, select: 'argmax-valid' })
      .shotReadoutEvidence,
    undefined,
  );
});
test('direct local backend failure is delivered as a rejected promise, not a synchronous throw', async () => {
  const impossible = { ...p, ineligible: [[true, true]] };
  const backend = new LocalQuantumBackend({ tau: 1, steps: 1 });
  let pending: ReturnType<LocalQuantumBackend['solveProblem']> | undefined;
  assert.doesNotThrow(() => {
    pending = backend.solveProblem(impossible);
  });
  assert.ok(pending);
  await assert.rejects(pending, /subspace/);
});

test('the winning state count resets on genuine objective improvement and counts only repeats of that exact state', () => {
  const draws = [0.1, 0.9, 0.3, 0.4, 0.9];
  let i = 0;
  const x = sampleBestReadoutByShots(
    new Float64Array([0.2, 0.3, 0.5]),
    draws.length,
    () => draws[i++]!,
    (j) => [3, 1, 2][j]!,
  );
  assert.deepEqual(x, { index: 1, totalReads: 5, selectedOccurrences: 2 });
});
test('scheduler carries the finite readout count and distinct analytic Born probability to its QPU execution ledger', async () => {
  const s = new QuantumScheduler({ scheduling: { autoSchedule: false } });
  try {
    for (const id of ['a', 'b'])
      s.registerAgent({
        id,
        name: id,
        type: 'developer',
        capabilities: ['js'],
        state: 'idle',
        load: 0,
        position: { x: 0, y: 0, z: 0 },
        quantumEntanglement: [],
        lastHeartbeat: new Date(),
      });
    s.submitTask({
      name: 't',
      type: 'batch',
      priority: 'high',
      requirements: [{ type: 'capability', name: 'js', value: null, weight: 1 }],
      dependencies: [],
      estimatedDuration: 100,
      actualDuration: 0,
      status: 'pending',
    });
    const r = await s.scheduleBatchQuantumQpu(new LocalQuantumBackend({ tau: 1, steps: 1 }), {
      numReads: 1,
    });
    assert.equal(r.meanProbability, 1);
    assert.equal(r.executionEvidence?.readoutEvidence?.selectedOccurrences, 1);
    assert.equal(r.executionEvidence?.readoutEvidence?.totalReads, 1);
    assert.ok(
      Math.abs((r.executionEvidence?.readoutEvidence?.analyticBornProbability ?? 0) - 0.5) < 1e-12,
    );
  } finally {
    s.shutdown();
  }
});
