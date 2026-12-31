import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  qaoaSolve,
  computeExactPrimitiveCenteredEnergies,
  QuantumStateVector,
  type AssignmentProblem,
} from '../src/core/quantum-optimizer.js';
import { prepareExactPrimitiveQaoaPhasePlan } from '../src/core/qpu/exact-primitive-phase-plan.js';
import {
  toQiskitProgramFromExactPrimitiveSolution,
  toQiskitProgramFromSolution,
} from '../src/core/qpu/qiskit-export.js';
const p: AssignmentProblem = {
  taskIds: ['x'],
  agentIds: ['a'],
  weights: [[Number.MIN_VALUE]],
  ineligible: [[false]],
  couplings: new Map(),
  penaltyOneHot: 0,
  penaltyCapacity: 0,
};
const opts = {
  objectiveModel: 'hardware-qubo' as const,
  fullspaceObjectivePrecision: 'exact-primitive-centered' as const,
  layers: 1,
  initialLayerAngles: [1, 0.2],
  maxOptimizationEvaluations: 1,
};
test('normalize symbolic Ising coefficients before rounding to recover a certified nonzero subnormal cost phase', () => {
  const s = qaoaSolve(p, opts),
    plan = prepareExactPrimitiveQaoaPhasePlan(p, s);
  assert.deepEqual(plan.linear, [[0, 0.5]]);
  assert.deepEqual(plan.quadratic, []);
  assert.equal(plan.primitiveNormalizationSpanUnits, '1');
  assert.equal(plan.audit.totalRelativeCostPhaseErrorUnits, '0');
  assert.equal(plan.idealLogicalPhasePlanCertified, true);
  assert.equal(plan.hardwareExecutionCertified, false);
  const program = toQiskitProgramFromExactPrimitiveSolution(p, s);
  assert.match(program, /LINEAR\s*=\s*\[\[0,0\.5\]\]/);
  assert.match(program, /NORMALIZATION_KIND = "exact-primitive-normalized"/);
  assert.match(program, /Relative cost phase audit: 2 states, 1 layers/);
  assert.throws(() => toQiskitProgramFromSolution(p, s), /provenance/);
});
test('exact phase plan can normalize a span beyond binary64 range; legacy route cannot silently replace it', () => {
  const wide: AssignmentProblem = {
    taskIds: ['x'],
    agentIds: ['a', 'b'],
    weights: [[Number.MAX_VALUE, -Number.MAX_VALUE]],
    ineligible: [[false, false]],
    couplings: new Map(),
    penaltyOneHot: 0,
    penaltyCapacity: 0,
  };
  const s = qaoaSolve(wide, opts),
    plan = prepareExactPrimitiveQaoaPhasePlan(wide, s);
  assert.deepEqual(plan.linear, [
    [0, 0.25],
    [1, -0.25],
  ]);
  assert.equal(plan.audit.totalRelativeCostPhaseErrorUnits, '0');
  assert.match(toQiskitProgramFromExactPrimitiveSolution(wide, s), /exact-primitive-normalized/);
});
test('exact phase plan rejects changed angle/source provenance and nonhardware objective', () => {
  const s = qaoaSolve(p, opts);
  assert.throws(
    () => prepareExactPrimitiveQaoaPhasePlan(p, { ...s, angles: [0.3, 0.2] }),
    /provenance mismatch/,
  );
  assert.throws(
    () => prepareExactPrimitiveQaoaPhasePlan({ ...p, weights: [[2 * Number.MIN_VALUE]] }, s),
    /provenance mismatch/,
  );
  assert.throws(
    () =>
      prepareExactPrimitiveQaoaPhasePlan(
        p,
        qaoaSolve(p, { ...opts, objectiveModel: 'legacy-filtered' }),
      ),
    /provenance/,
  );
});

test('actual generated Python exact-plan gates reproduce the normalized wide-spectrum multi-angle state up to global phase', (t) => {
  const wide: AssignmentProblem = {
    taskIds: ['x'],
    agentIds: ['a', 'b'],
    weights: [[Number.MAX_VALUE, -Number.MAX_VALUE]],
    ineligible: [[false, false]],
    couplings: new Map(),
    penaltyOneHot: 0,
    penaltyCapacity: 0,
  };
  const s = qaoaSolve(wide, { ...opts, angleMode: 'multi' }),
    program = toQiskitProgramFromExactPrimitiveSolution(wide, s),
    angles = s.angles!;
  const runner = `import ast,json,sys\ntree=ast.parse(sys.stdin.buffer.read().decode('utf-8'))\ntree.body=[n for n in tree.body if not isinstance(n,ast.ImportFrom) or not n.module.startswith('qiskit')]\nclass Recorder:\n def __init__(self,*args): self.g=[]\n def h(self,q): self.g.append(['h',list(q)])\n def rz(self,a,q): self.g.append(['rz',a,q])\n def cx(self,a,b): self.g.append(['cx',a,b])\n def rx(self,a,q): self.g.append(['rx',a,q])\n def measure(self,*args): pass\nenv={'__name__':'check','QuantumCircuit':Recorder}\nexec(compile(tree,'<generated>','exec'),env)\nprint(json.dumps(env['build_circuit']().g))`;
  const py = spawnSync(process.env.PYTHON ?? 'python', ['-S', '-c', runner], {
    encoding: 'utf8',
    input: Buffer.from(program, 'utf8'),
    timeout: 30000,
  });
  if (py.error && (py.error as NodeJS.ErrnoException).code === 'ENOENT') {
    t.skip('Optional Python interpreter unavailable');
    return;
  }
  assert.equal(py.status, 0, py.error?.message ?? py.stderr);
  type Gate = ['h', number[]] | ['rz' | 'rx' | 'cx', number, number];
  const gates = JSON.parse(py.stdout) as Gate[];
  assert.deepEqual(gates[0], ['h', [0, 1]]);
  const re = new Float64Array(4).fill(0.5),
    im = new Float64Array(4);
  for (const gate of gates.slice(1)) {
    if (gate[0] === 'h') throw new Error('unexpected init');
    const [name, a, q] = gate;
    if (name === 'cx') {
      for (let k = 0; k < 4; k++)
        if (k & (1 << a) && !(k & (1 << q))) {
          const j = k | (1 << q);
          [re[k], re[j]] = [re[j]!, re[k]!];
          [im[k], im[j]] = [im[j]!, im[k]!];
        }
    } else if (name === 'rz') {
      for (let k = 0; k < 4; k++) {
        const theta = k & (1 << q) ? a / 2 : -a / 2,
          x = re[k]!,
          y = im[k]!,
          co = Math.cos(theta),
          si = Math.sin(theta);
        re[k] = co * x - si * y;
        im[k] = si * x + co * y;
      }
    } else {
      const co = Math.cos(a / 2),
        si = Math.sin(a / 2);
      for (let k = 0; k < 4; k++)
        if (!(k & (1 << q))) {
          const j = k | (1 << q),
            x = re[k]!,
            y = im[k]!,
            u = re[j]!,
            v = im[j]!;
          re[k] = co * x + si * v;
          im[k] = co * y - si * u;
          re[j] = co * u + si * y;
          im[j] = co * v - si * x;
        }
    }
  }
  const ref = new QuantumStateVector(2);
  ref.setUniformSuperposition();
  ref.applyCostPhase(
    angles[0]!,
    computeExactPrimitiveCenteredEnergies(wide, 'hardware-qubo').exactPrimitiveCentered!.normalized,
  );
  ref.applyMixerAngles(angles.slice(1));
  let ir = 0,
    ii = 0;
  for (let k = 0; k < 4; k++) {
    ir += ref.re[k]! * re[k]! + ref.im[k]! * im[k]!;
    ii += ref.re[k]! * im[k]! - ref.im[k]! * re[k]!;
  }
  assert.ok(ir * ir + ii * ii > 1 - 1e-12);
});
