import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  auditQiskitRelativeCostPhases,
  toQiskitProgram,
  toQiskitProgramFromSolution,
} from '../src/core/qpu/qiskit-export.js';
import {
  qaoaSolve,
  computeEnergies,
  type AssignmentProblem,
} from '../src/core/quantum-optimizer.js';
import { exactBinary64Units } from '../src/utils/exact-binary64.js';
const p: AssignmentProblem = {
  taskIds: ['x'],
  agentIds: ['a'],
  weights: [[Number.MIN_VALUE]],
  ineligible: [[false]],
  couplings: new Map(),
  penaltyOneHot: 0,
  penaltyCapacity: 0,
};
test('bound Qiskit export refuses a real subnormal objective erased during Ising lowering even though source digest and span match', () => {
  const r = qaoaSolve(p, {
    objectiveModel: 'hardware-qubo',
    layers: 1,
    initialLayerAngles: [1, 0.2],
    maxOptimizationEvaluations: 1,
  });
  assert.equal(r.circuitProvenance?.normalizationSpan, Number.MIN_VALUE);
  const audit = auditQiskitRelativeCostPhases(p, [1], Number.MIN_VALUE);
  assert.equal(audit.withinTolerance, false);
  assert.equal(audit.totalRelativeCostPhaseErrorUnits, exactBinary64Units(1).toString());
  assert.throws(() => toQiskitProgramFromSolution(p, r), /relative cost phase mismatch/);
  assert.match(toQiskitProgram(p, { angles: [1, 0.2] }), /LINEAR\s*=\s*\[\]/); // explicitly unbound experimental export remains.
  const zero = auditQiskitRelativeCostPhases(p, [0], Number.MIN_VALUE);
  assert.equal(zero.withinTolerance, true);
  assert.equal(zero.totalRelativeCostPhaseErrorUnits, '0');
});
test('small ordinary compiled circuit has a bounded actual relative phase residual and emits audit provenance', () => {
  const problem: AssignmentProblem = {
    taskIds: ['x'],
    agentIds: ['a', 'b', 'c'],
    weights: [[1, 2, 3]],
    ineligible: [[false, false, true]],
    couplings: new Map(),
    penaltyOneHot: 4,
    penaltyCapacity: 4,
  };
  const s = qaoaSolve(problem, { objectiveModel: 'hardware-qubo', layers: 2, seed: 3 });
  const p = s.circuitProvenance!;
  const a = auditQiskitRelativeCostPhases(problem, s.angles!.slice(0, 2), p.normalizationSpan);
  assert.equal(a.statesChecked, 8);
  assert.equal(a.layersChecked, 2);
  assert.equal(a.withinTolerance, true);
  assert.ok(BigInt(a.totalRelativeCostPhaseErrorUnits) <= BigInt(a.toleranceUnits));
  assert.match(
    toQiskitProgramFromSolution(problem, s),
    /Relative cost phase audit: 8 states, 2 layers/,
  );
  assert.throws(
    () => auditQiskitRelativeCostPhases(problem, [1], p.normalizationSpan + 1),
    /span mismatch/,
  );
  assert.throws(
    () => auditQiskitRelativeCostPhases(problem, [1], p.normalizationSpan, 1),
    /work bound/,
  );
  const e = computeEnergies(problem, 'hardware-qubo');
  assert.equal(e.max - e.min, p.normalizationSpan);
});
