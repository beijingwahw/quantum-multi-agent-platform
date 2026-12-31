import assert from 'node:assert/strict';
import { test } from 'node:test';
import { QuantumScheduler } from '../src/core/quantum-scheduler.js';
import {
  computeEnergies,
  couplingKey,
  toAssignmentQubo,
  toIsing,
  type AssignmentProblem,
  qaoaSolve,
} from '../src/core/quantum-optimizer.js';
import {
  evaluateAssignmentQuboBits,
  prepareAssignmentQuboMilp,
  verifyAssignmentQuboMilp,
  type AssignmentQuboMilpArtifact,
} from '../src/research/assignment-qubo-milp-evidence.js';

const simple: AssignmentProblem = {
  taskIds: ['t'],
  agentIds: ['a', 'b'],
  weights: [[2, 3]],
  ineligible: [[false, false]],
  couplings: new Map(),
  penaltyOneHot: 10,
  penaltyCapacity: 10,
};
const unit = (v: number) => (BigInt(v) << 1074n).toString();
const evidence = (
  p: AssignmentProblem,
  bits: number[],
  objective: number,
  solverReportedOptimal = true,
): AssignmentQuboMilpArtifact => ({
  problemDigest: prepareAssignmentQuboMilp(p).problemDigest,
  backend: 'milp',
  solver: 'test-fixture',
  solverVersion: '1',
  objectiveSense: 'minimize',
  bits,
  objective,
  exactObjectiveNumerator: unit(objective),
  solverReportedOptimal,
  solverStatus: solverReportedOptimal ? 0 : 1,
  solverDualBound: null,
  wallClockMs: 2,
  solverTimeMs: 1,
  timeLimitSeconds: 5,
});
test('compiled binary polynomial, enumerated energies and Ising agree for every integer-coefficient bitstring', () => {
  const p: AssignmentProblem = {
    taskIds: ['t1', 't2'],
    agentIds: ['a', 'b'],
    weights: [
      [2, -1],
      [3, 4],
    ],
    ineligible: [
      [false, true],
      [false, false],
    ],
    couplings: new Map([[couplingKey(0, 3, 4), 3]]),
    penaltyOneHot: 7,
    penaltyCapacity: 9,
  };
  const qubo = toAssignmentQubo(p),
    ising = toIsing(p),
    energies = computeEnergies(p, 'hardware-qubo').energies;
  for (let state = 0; state < 16; state++) {
    const bits = Array.from({ length: 4 }, (_, i) => (state >>> i) & 1);
    const z = bits.map((x) => 1 - 2 * x);
    let energy = qubo.offset,
      isingEnergy = ising.offset;
    for (let i = 0; i < 4; i++) {
      energy += qubo.linear[i]! * bits[i]!;
      isingEnergy += ising.h[i]! * z[i]!;
    }
    for (const [key, v] of qubo.quadratic)
      energy += v * bits[Math.floor(key / 4)]! * bits[key % 4]!;
    for (const [key, v] of ising.J) isingEnergy += v * z[Math.floor(key / 4)]! * z[key % 4]!;
    assert.equal(energy, energies[state]);
    assert.equal(isingEnergy, energy);
    assert.equal(evaluateAssignmentQuboBits(p, bits).exactObjectiveNumerator, unit(energy));
  }
});
test('finite penalties do not magically make an unconstrained soft optimum hard-feasible', () => {
  const weak = { ...simple, penaltyOneHot: 0, penaltyCapacity: 0 };
  const r = verifyAssignmentQuboMilp(weak, evidence(weak, [1, 1], -5));
  assert.equal(r.independentlyProvenOptimal, true);
  assert.equal(r.hardConstraintFeasible, false);
  assert.equal(r.assignment, null);
  assert.equal(r.exactBestHardFeasibleEnergyNumerator, unit(-3));
  assert.equal(r.exactPenaltySeparationNumerator, unit(2));
  const strong = verifyAssignmentQuboMilp(simple, evidence(simple, [0, 1], -3));
  assert.equal(strong.independentlyProvenOptimal, true);
  assert.deepEqual(strong.assignment, [1]);
  assert.equal(strong.exactPenaltySeparationNumerator, '0');
});
test('proof is withheld when bounded exhaustive budget is unavailable; contradiction and forged energy are rejected', () => {
  const unproven = verifyAssignmentQuboMilp(simple, evidence(simple, [0, 1], -3), 0);
  assert.equal(unproven.independentlyProvenOptimal, false);
  assert.equal(unproven.exactSearchStatus, 'budget-exhausted');
  assert.throws(
    () => verifyAssignmentQuboMilp(simple, evidence(simple, [1, 0], -2)),
    /contradicted/,
  );
  const timed = verifyAssignmentQuboMilp(simple, evidence(simple, [1, 0], -2, false));
  assert.equal(timed.exactSoftGapNumerator, unit(1));
  assert.throws(
    () =>
      verifyAssignmentQuboMilp(simple, {
        ...evidence(simple, [0, 1], -3),
        exactObjectiveNumerator: '0',
      }),
    /exact objective/,
  );
  assert.throws(
    () =>
      verifyAssignmentQuboMilp(simple, {
        ...evidence(simple, [0, 1], -3),
        problemDigest: 'forged',
      }),
    /identity/,
  );
  assert.throws(
    () => verifyAssignmentQuboMilp(simple, { ...evidence(simple, [0, 1], -3), bits: [0, 2] }),
    /binary/,
  );
  assert.throws(
    () => verifyAssignmentQuboMilp(simple, { ...evidence(simple, [0, 1], -3), solverDualBound: 0 }),
    /dual bound/,
  );
});
test('exact dyadic witness preserves sub-integer coefficients and identity changes when labels change', () => {
  const p = { ...simple, weights: [[0.125, 0.25]] };
  const bits = evaluateAssignmentQuboBits(p, [1, 0]);
  assert.equal(bits.exactObjectiveNumerator, (-(1n << 1071n)).toString());
  assert.notEqual(
    bits.problemDigest,
    prepareAssignmentQuboMilp({ ...p, taskIds: ['other'] }).problemDigest,
  );
  assert.throws(() => prepareAssignmentQuboMilp({ ...p, agentIds: ['a', 'a'] }), /distinct/);
  assert.throws(() => toAssignmentQubo({ ...p, penaltyOneHot: Number.MAX_VALUE }), /finite range/);
});

test('core assignment encodings reject nonboolean masks, fractional coupling keys and energy overflow', () => {
  const malformedMask = { ...simple, ineligible: [[0, false]] as unknown as boolean[][] };
  assert.throws(() => computeEnergies(malformedMask), /must be boolean/);
  assert.throws(() => toAssignmentQubo(malformedMask), /must be boolean/);
  const malformedKey = { ...simple, couplings: new Map([[0.5, 1]]) };
  assert.throws(() => computeEnergies(malformedKey), /safe integer/);
  assert.throws(() => toAssignmentQubo(malformedKey), /safe integer/);
  const overflow = { ...simple, weights: [[Number.MAX_VALUE, Number.MAX_VALUE]] };
  assert.throws(() => computeEnergies(overflow), /finite range/);
});

test('hardware-aligned mode is explicitly identified and does not contaminate legacy cached phases', () => {
  const p = { ...simple, ineligible: [[true, false]] };
  const legacy = computeEnergies(p);
  const aligned = computeEnergies(p, 'hardware-qubo');
  assert.equal(legacy.objectiveModel, 'legacy-filtered');
  assert.equal(aligned.objectiveModel, 'hardware-qubo');
  assert.equal(aligned.energies[1]! - legacy.energies[1]!, 2 * p.penaltyOneHot);
  assert.deepEqual(computeEnergies(p).energies, legacy.energies);
  const solution = qaoaSolve(p, { layers: 1, seed: 42, objectiveModel: 'hardware-qubo' });
  assert.equal(solution.objectiveModel, 'hardware-qubo');
  assert.equal(qaoaSolve(p, { layers: 1, seed: 42 }).objectiveModel, 'legacy-filtered');
});

test('hardware objective mode can be explicitly selected through the fullspace scheduler facade', () => {
  const scheduler = new QuantumScheduler({
    scheduling: {
      autoSchedule: false,
      quantumAlgorithm: 'quantum-qaoa',
      quantum: { subspaceCap: 1, qubitCap: 2, layers: 1, objectiveModel: 'hardware-qubo' },
    },
  });
  try {
    for (const id of ['a', 'b'])
      scheduler.registerAgent({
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
    scheduler.submitTask({
      name: 'task',
      type: 'batch',
      priority: 'medium',
      requirements: [{ type: 'capability', name: 'js', value: null, weight: 1 }],
      dependencies: [],
      estimatedDuration: 100,
      actualDuration: 0,
      status: 'pending',
    });
    const report = scheduler.scheduleBatchQuantum();
    assert.equal(report.representation, 'fullspace');
    assert.equal(report.assigned, 1);
    assert.equal(report.solutions[0]?.objectiveModel, 'hardware-qubo');
  } finally {
    scheduler.shutdown();
  }
});

test('exact feasible and infeasible minima distinguish strict separation, mixed ties and omitted proof', () => {
  const tied: AssignmentProblem = {
    ...simple,
    weights: [[0, 0]],
    penaltyOneHot: 0,
    penaltyCapacity: 0,
  };
  const report = verifyAssignmentQuboMilp(tied, evidence(tied, [1, 0], 0));
  assert.equal(report.exactInfeasibleMinusFeasibleGapNumerator, '0');
  assert.equal(report.exactSoftOptimumFeasibleCount, 2);
  assert.equal(report.exactSoftOptimumInfeasibleCount, 2);
  const strict = verifyAssignmentQuboMilp(simple, evidence(simple, [0, 1], -3));
  assert.equal(strict.exactBestHardInfeasibleEnergyNumerator, unit(5));
  assert.equal(strict.exactInfeasibleMinusFeasibleGapNumerator, unit(8));
  assert.equal(strict.exactSoftOptimumFeasibleCount, 1);
  assert.equal(strict.exactSoftOptimumInfeasibleCount, 0);
  const weak = { ...simple, penaltyOneHot: 0, penaltyCapacity: 0 };
  const invalid = verifyAssignmentQuboMilp(weak, evidence(weak, [1, 1], -5));
  assert.equal(invalid.exactInfeasibleMinusFeasibleGapNumerator, unit(-2));
  assert.equal(invalid.exactSoftOptimumFeasibleCount, 0);
  assert.equal(invalid.exactSoftOptimumInfeasibleCount, 1);
  const incomplete = verifyAssignmentQuboMilp(tied, evidence(tied, [1, 0], 0), 0);
  assert.equal(incomplete.exactSoftOptimumFeasibleCount, null);
  assert.equal(incomplete.exactSoftOptimumInfeasibleCount, null);
});
