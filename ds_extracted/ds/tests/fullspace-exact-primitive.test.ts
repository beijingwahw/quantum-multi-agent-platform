import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeEnergies,
  computeExactPrimitiveCenteredEnergies,
  qaoaSolve,
  annealSolve,
  toAssignmentQubo,
  couplingKey,
  type AssignmentProblem,
} from '../src/core/quantum-optimizer.js';
import { toQiskitProgramFromSolution } from '../src/core/qpu/qiskit-export.js';
import { exactBinary64Units } from '../src/utils/exact-binary64.js';
import { QuantumScheduler } from '../src/core/quantum-scheduler.js';
const p: AssignmentProblem = {
  taskIds: ['x', 'y'],
  agentIds: ['a', 'b'],
  weights: [
    [1e16, 1e16],
    [1, 0],
  ],
  ineligible: [
    [false, false],
    [false, false],
  ],
  couplings: new Map(),
  penaltyOneHot: 0,
  penaltyCapacity: 0,
};
test('fullspace shots-best distinguishes exact legal states whose raw and normalized phase energies both collide', () => {
  const legacy = computeEnergies(p),
    exact = computeExactPrimitiveCenteredEnergies(p),
    c = exact.exactPrimitiveCentered!;
  assert.equal(legacy.energies[9], legacy.energies[6]);
  assert.equal(c.normalized[9], c.normalized[6]);
  assert.ok(c.rank[6]! < c.rank[9]!);
  assert.equal(c.hardFeasibleStates, 2);
  const opts = { layers: 1, seed: 0, shots: 128, select: 'shots-best' as const };
  assert.deepEqual(qaoaSolve(p, opts).assignment, [0, 1]);
  const solution = qaoaSolve(p, {
    ...opts,
    fullspaceObjectivePrecision: 'exact-primitive-centered',
  });
  assert.deepEqual(solution.assignment, [1, 0]);
  const evidence = solution.exactPrimitiveObjectiveEvidence!;
  assert.equal(
    evidence.selectedEnergyUnits,
    (-exactBinary64Units(1e16) - exactBinary64Units(1)).toString(),
  );
  assert.equal(evidence.selectedEnergyUnits, evidence.bestHardFeasibleEnergyUnits);
  assert.ok(evidence.phaseResolutionCollisions > 0);
  assert.equal(evidence.hardwareCircuitExportCertified, false);
  assert.equal(solution.circuitProvenance, undefined);
});
test('exact primitive normalization accepts a finite endpoint spectrum with unrepresentable binary64 span', () => {
  const wide: AssignmentProblem = {
    taskIds: ['t'],
    agentIds: ['a', 'b'],
    weights: [[Number.MAX_VALUE, -Number.MAX_VALUE]],
    ineligible: [[false, false]],
    couplings: new Map(),
    penaltyOneHot: 0,
    penaltyCapacity: 0,
  };
  assert.throws(() => qaoaSolve(wide, { layers: 1 }), /Nonfinite energy normalization span/);
  const exact = computeExactPrimitiveCenteredEnergies(wide);
  assert.deepEqual([...exact.exactPrimitiveCentered!.normalized], [0.5, 0, 1, 0.5]);
  for (const r of [
    qaoaSolve(wide, { layers: 1, fullspaceObjectivePrecision: 'exact-primitive-centered' }),
    annealSolve(wide, {
      anneal: { tau: 2, steps: 4 },
      fullspaceObjectivePrecision: 'exact-primitive-centered',
    }),
  ]) {
    assert.ok(Number.isFinite(r.expectation));
    assert.ok(r.exactPrimitiveObjectiveEvidence);
  }
});
test('exact primitive hardware-eligibility spectrum is not the rounded exported polynomial; bound Qiskit export refuses it', () => {
  const q: AssignmentProblem = {
    taskIds: ['t'],
    agentIds: ['a', 'b'],
    weights: [[1e16, 0]],
    ineligible: [[false, true]],
    couplings: new Map(),
    penaltyOneHot: 1,
    penaltyCapacity: 0,
  };
  const m = computeExactPrimitiveCenteredEnergies(q, 'hardware-qubo'),
    compiled = toAssignmentQubo(q);
  assert.equal(m.exactPrimitiveCentered!.energyUnits[1], -exactBinary64Units(1e16));
  assert.equal(
    exactBinary64Units(compiled.offset) + exactBinary64Units(compiled.linear[0]!),
    -exactBinary64Units(1e16) + exactBinary64Units(1),
  );
  const r = qaoaSolve(q, {
    objectiveModel: 'hardware-qubo',
    fullspaceObjectivePrecision: 'exact-primitive-centered',
    layers: 1,
  });
  assert.throws(() => toQiskitProgramFromSolution(q, r), /provenance/);
  const a = qaoaSolve(q, {
      objectiveModel: 'hardware-qubo',
      fullspaceObjectivePrecision: 'exact-primitive-centered',
      layers: 1,
      maxOptimizationEvaluations: 1,
      initialLayerAngles: [0.1, 0.1],
    }),
    b = qaoaSolve(q, {
      objectiveModel: 'hardware-qubo',
      fullspaceObjectivePrecision: 'exact-primitive-centered',
      layers: 1,
      maxOptimizationEvaluations: 1,
      initialLayerAngles: [0.2, 0.1],
    });
  assert.notEqual(
    a.exactPrimitiveObjectiveEvidence?.simulatorCircuitDigest,
    b.exactPrimitiveObjectiveEvidence?.simulatorCircuitDigest,
  );
  assert.throws(() => computeExactPrimitiveCenteredEnergies(q, 'hardware-qubo', 1), /work bound/);
});
test('independent bitstring enumeration agrees for both primitive objectives across 64 seeded masked problems', () => {
  let seed = 6;
  const rnd = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed % n;
  };
  for (let i = 0; i < 64; i++) {
    const m = 1 + rnd(3),
      n = 1 + rnd(3),
      q = m * n,
      weights = Array.from({ length: m }, () => Array.from({ length: n }, () => (rnd(13) - 6) / 7)),
      ineligible = weights.map((row) => row.map(() => rnd(3) === 0)),
      couplings = new Map<number, number>();
    for (let a = 0; a < q; a++)
      for (let b = a + 1; b < q; b++)
        if (rnd(4) === 0) couplings.set(couplingKey(a, b, q), (rnd(7) - 3) / 5);
    const p: AssignmentProblem = {
      taskIds: Array.from({ length: m }, (_, j) => `t${j}`),
      agentIds: Array.from({ length: n }, (_, j) => `a${j}`),
      weights,
      ineligible,
      couplings,
      penaltyOneHot: (rnd(5) + 1) / 3,
      penaltyCapacity: (rnd(5) + 1) / 3,
    };
    for (const objective of ['legacy-filtered', 'hardware-qubo'] as const) {
      const observed = computeExactPrimitiveCenteredEnergies(p, objective).exactPrimitiveCentered!;
      let feasible = 0;
      let best: bigint | null = null;
      for (let state = 0; state < 2 ** q; state++) {
        const bits = Array.from({ length: q }, (_, j) => (state >> j) & 1),
          rows = Array.from({ length: m }, (_, t) =>
            bits.slice(t * n, t * n + n).reduce((a, b) => a + b, 0),
          ),
          cols = Array.from({ length: n }, (_, a) =>
            bits.filter((_, j) => j % n === a).reduce((x, y) => x + y, 0),
          );
        let e = 0n;
        for (let j = 0; j < q; j++)
          if (bits[j]) {
            e -= exactBinary64Units(weights[Math.floor(j / n)]![j % n]!);
            if (objective === 'hardware-qubo' && ineligible[Math.floor(j / n)]![j % n])
              e += 2n * exactBinary64Units(p.penaltyOneHot);
          }
        for (const [key, value] of couplings)
          if (bits[Math.floor(key / q)] && bits[key % q]) e -= exactBinary64Units(value);
        for (const count of rows)
          e += BigInt((count - 1) ** 2) * exactBinary64Units(p.penaltyOneHot);
        for (const count of cols)
          e += BigInt((count * (count - 1)) / 2) * exactBinary64Units(p.penaltyCapacity);
        assert.equal(observed.energyUnits[state], e);
        if (
          rows.every((x) => x === 1) &&
          cols.every((x) => x <= 1) &&
          bits.every((x, j) => !x || !ineligible[Math.floor(j / n)]![j % n])
        ) {
          feasible++;
          if (best === null || e < best) best = e;
        }
      }
      assert.equal(observed.bestHardFeasible, best);
      assert.equal(observed.hardFeasibleStates, feasible);
    }
  }
});
test('scheduler fullspace opt-in exposes its exact hard-feasible reference rather than a hardware circuit claim', () => {
  const s = new QuantumScheduler({
    scheduling: {
      autoSchedule: false,
      quantumAlgorithm: 'quantum-qaoa',
      quantum: {
        subspaceCap: 1,
        qubitCap: 4,
        fullspaceObjectivePrecision: 'exact-primitive-centered',
        layers: 1,
        seed: 3,
        shots: 128,
      },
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
    const r = s.scheduleBatchQuantum();
    assert.equal(r.representation, 'fullspace');
    assert.equal(r.assigned, 1);
    assert.equal(
      r.solutions[0]?.solverObjectiveEvidence?.referenceStatus,
      'exact-primitive-centered',
    );
    assert.equal(
      r.solutions[0]?.exactPrimitiveObjectiveEvidence?.hardwareCircuitExportCertified,
      false,
    );
    assert.equal(r.optimalityEvidence?.exactLocalSolverReferenceComplete, true);
  } finally {
    s.shutdown();
  }
});
