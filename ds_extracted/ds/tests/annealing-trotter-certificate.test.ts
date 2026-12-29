import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  certifyFullspaceAnnealingTrotter,
  certifySubspaceAnnealingTrotter,
} from '../src/research/annealing-trotter-certificate.js';
import {
  buildSubspaceModel,
  annealSolveSubspace,
  annealSolveSubspaceAsync,
} from '../src/core/subspace-optimizer.js';
import { annealSolve, type AssignmentProblem } from '../src/core/quantum-optimizer.js';
import { QuantumScheduler } from '../src/core/quantum-scheduler.js';
const f = (numerator: string, denominator: string) => ({ numerator, denominator });
test('global right-endpoint and commutator errors sum over every step rather than report local dt² scaling', () => {
  const r = certifyFullspaceAnnealingTrotter(1, new Float64Array([0, 2]), {
    tau: 2,
    steps: 2,
    targetOperatorError: 0.1,
  });
  assert.deepEqual(r.mixerNormUpper, f('1', '1'));
  assert.deepEqual(r.centeredCostNormUpper, f('1', '1'));
  assert.deepEqual(r.aggregateMixerCostCommutatorNormUpper, f('2', '1'));
  assert.deepEqual(r.sumMixerPairCommutatorNormUpper, f('0', '1'));
  assert.deepEqual(r.rightEndpointTimeErrorUpper, f('1', '1'));
  assert.deepEqual(r.globalCostSplittingErrorUpper, f('1', '4'));
  assert.deepEqual(r.uncappedOperatorErrorUpper, f('5', '4'));
  assert.equal(r.minimumSufficientStepsFromMonotoneEnvelope, '27');
  assert.equal(r.meetsOperatorErrorBudget, false);
  const fine = certifyFullspaceAnnealingTrotter(1, new Float64Array([0, 2]), {
    tau: 2,
    steps: 27,
    targetOperatorError: 0.1,
  });
  assert.equal(fine.meetsOperatorErrorBudget, true);
  assert.equal(fine.adiabaticGroundStateCertified, false);
});
test('flat spectrum eliminates cost commutator but a time-dependent mixer still has integration error', () => {
  const r = certifyFullspaceAnnealingTrotter(1, new Float64Array([3, 3]), {
    tau: 2,
    steps: 4,
    targetOperatorError: 1,
  });
  assert.deepEqual(r.centeredCostNormUpper, f('0', '1'));
  assert.deepEqual(r.globalCostSplittingErrorUpper, f('0', '1'));
  assert.deepEqual(r.rightEndpointTimeErrorUpper, f('1', '4'));
  assert.deepEqual(r.operatorErrorUpper, f('1', '4'));
});
const p: AssignmentProblem = {
  taskIds: ['x', 'y'],
  agentIds: ['a', 'b', 'c'],
  weights: [
    [0, 0, 0],
    [0, 0, 0],
  ],
  ineligible: [
    [false, false, true],
    [false, true, false],
  ],
  couplings: new Map(),
  penaltyOneHot: 1,
  penaltyCapacity: 1,
};
test('actual path fibers have a nonzero mixer-pair commutator despite every individual clique exponential being exact', () => {
  const m = buildSubspaceModel(p)!,
    L = buildSubspaceModel(p, { mixerHamiltonian: 'laplacian' })!,
    o = { tau: 1, steps: 5, targetOperatorError: 1 };
  const a = certifySubspaceAnnealingTrotter(m, new Float64Array([0, 1, 3]), o),
    lap = certifySubspaceAnnealingTrotter(L, new Float64Array([0, 1, 3]), o);
  assert.equal(a.mixerPairBoundMethod, 'exact-entry-row-sum');
  assert.deepEqual(a.sumMixerPairCommutatorNormUpper, f('1', '1'));
  assert.deepEqual(a.aggregateMixerCostCommutatorNormUpper, f('5', '1'));
  assert.deepEqual(a.mixerNormUpper, f('2', '1'));
  assert.ok(BigInt(lap.sumMixerPairCommutatorNormUpper.numerator) > 0n);
  assert.deepEqual(
    lap.aggregateMixerCostCommutatorNormUpper,
    a.aggregateMixerCostCommutatorNormUpper,
  );
  assert.deepEqual(lap.mixerNormUpper, f('4', '1'));
  const loose = certifySubspaceAnnealingTrotter(m, new Float64Array([0, 1, 3]), {
    ...o,
    maxWork: 100,
  });
  assert.equal(loose.mixerPairBoundMethod, 'norm-product');
  assert.deepEqual(loose.sumMixerPairCommutatorNormUpper, f('2', '1'));
  assert.throws(
    () => certifySubspaceAnnealingTrotter(m, new Float64Array([0, 1, 3]), { ...o, maxWork: 1 }),
    /bound|context/,
  );
});

test('production fullspace and both subspace annealers enforce explicit Trotter budget before returning a simulated solution', async () => {
  const bad = { anneal: { tau: 1, steps: 1, maxTrotterOperatorError: 0.001 } };
  assert.throws(() => annealSolve(p, bad), /Trotter operator budget/);
  const m = buildSubspaceModel(p, { mixerHamiltonian: 'laplacian' })!;
  assert.throws(() => annealSolveSubspace(m, bad), /Trotter operator budget/);
  await assert.rejects(annealSolveSubspaceAsync(m, bad), /Trotter operator budget/);
  const good = { anneal: { tau: 1, steps: 100, maxTrotterOperatorError: 0.5 }, seed: 7 };
  const full = annealSolve(p, good),
    a = annealSolveSubspace(m, good),
    b = await annealSolveSubspaceAsync(m, good);
  assert.equal(full.annealTrotterEvidence?.meetsOperatorErrorBudget, true);
  assert.equal(a.annealTrotterEvidence?.meetsOperatorErrorBudget, true);
  assert.deepEqual(a.annealTrotterEvidence, b.annealTrotterEvidence);
  assert.equal(a.annealTrotterEvidence?.adiabaticGroundStateCertified, false);
  assert.equal(
    annealSolveSubspace(m, { anneal: { tau: 1, steps: 2 } }).annealTrotterEvidence,
    undefined,
  );
});
test('explicit scheduler Trotter failure leaves pending task unassigned; admitted solve exposes the certificate', () => {
  for (const steps of [1, 100]) {
    const s = new QuantumScheduler({
      scheduling: {
        autoSchedule: false,
        quantumAlgorithm: 'quantum-annealing',
        quantum: { anneal: { tau: 1, steps, maxTrotterOperatorError: steps === 1 ? 0.001 : 0.5 } },
      },
    });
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
      if (steps === 1) {
        assert.throws(() => s.scheduleBatchQuantum(), /Trotter operator budget/);
        assert.equal(s.getTasks()[0]?.status, 'pending');
      } else {
        const r = s.scheduleBatchQuantum();
        assert.equal(r.assigned, 1);
        assert.equal(r.solutions[0]?.annealTrotterEvidence?.meetsOperatorErrorBudget, true);
      }
    } finally {
      s.shutdown();
    }
  }
});
