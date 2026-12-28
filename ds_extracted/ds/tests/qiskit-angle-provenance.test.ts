import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizedEnergies, denormalizeExpectation } from '../src/core/solver-common.js';
import { spawnSync } from 'node:child_process';
import {
  qaoaSolve,
  QuantumStateVector,
  computeEnergies,
  assignmentObjectiveDigest,
  type AssignmentProblem,
} from '../src/core/quantum-optimizer.js';
import { toQiskitProgram, toQiskitProgramFromSolution } from '../src/core/qpu/qiskit-export.js';
const p: AssignmentProblem = {
  taskIds: ['t'],
  agentIds: ['a', 'b', 'c'],
  weights: [[1, 2, 3]],
  ineligible: [[true, false, false]],
  couplings: new Map(),
  penaltyOneHot: 5,
  penaltyCapacity: 5,
};
function line(program: string, field: string) {
  const m = program.match(new RegExp('^' + field + '\\s*= (.*?)(?:\\s+#.*)?$', 'm'));
  assert.ok(m, field);
  return m[1]!;
}
test('multi-angle source explicitly preserves layer-major mixer layout in generated Python', (t) => {
  const angles = [0.13, 0.24, 0.11, 0.12, 0.14, 0.21, 0.22, 0.23],
    program = toQiskitProgram(p, {
      angles,
      angleMode: 'multi',
      angleLayers: 2,
      angleObjectiveModel: 'hardware-qubo',
    });
  assert.deepEqual(JSON.parse(line(program, 'GAMMAS')), [0.13, 0.24]);
  assert.deepEqual(JSON.parse(line(program, 'BETAS')), [
    [0.11, 0.12, 0.14],
    [0.21, 0.22, 0.23],
  ]);
  assert.equal(line(program, 'ANGLE_MODE'), '"multi"');
  assert.equal(line(program, 'ANGLE_LAYERS'), '2');
  const runner = `import ast,json,sys
tree=ast.parse(sys.stdin.buffer.read().decode('utf-8'))
tree.body=[n for n in tree.body if not isinstance(n,ast.ImportFrom) or not n.module.startswith('qiskit')]
class Recorder:
 def __init__(self,*args): self.mix=[]
 def h(self,*args): pass
 def rz(self,*args): pass
 def cx(self,*args): pass
 def rx(self,theta,q): self.mix.append([theta,q])
 def measure(self,*args): pass
env={'__name__':'check','QuantumCircuit':Recorder}
exec(compile(tree,'<generated>','exec'),env)
print(json.dumps(env['build_circuit']().mix))`;
  const result = spawnSync(process.env.PYTHON ?? 'python', ['-c', runner], {
    encoding: 'utf8',
    input: Buffer.from(program, 'utf8'),
    timeout: 10000,
  });
  if (result.error && (result.error as NodeJS.ErrnoException).code === 'ENOENT') {
    t.skip('Optional Python interpreter unavailable');
    return;
  }
  assert.equal(result.status, 0, result.error?.message ?? result.stderr);
  assert.deepEqual(
    JSON.parse(result.stdout),
    angles.slice(2).map((b, i) => [2 * b, i % 3]),
  );
  assert.throws(
    () => toQiskitProgram(p, { angles, angleMode: 'multi', angleLayers: 4 }),
    /layer count/,
  );
  assert.throws(
    () => toQiskitProgram(p, { angles: [0.1, 0.2, 0.3], angleMode: 'multi' }),
    /multi angles/,
  );
});
test('actual hardware-QUBO multi solve exports source digest and refuses stale or mutated solutions', () => {
  const s = qaoaSolve(p, {
    objectiveModel: 'hardware-qubo',
    angleMode: 'multi',
    layers: 1,
    restarts: 1,
    maxOptimizationEvaluations: 20,
    seed: 9,
  });
  assert.equal(s.angles?.length, 4);
  assert.equal(s.circuitProvenance?.angleMode, 'multi');
  const exported = toQiskitProgramFromSolution(p, s);
  assert.equal(line(exported, 'ANGLE_LAYERS'), '1');
  assert.equal(line(exported, 'ANGLE_MODE'), '"multi"');
  assert.match(exported, new RegExp(s.circuitProvenance.circuitDigest));
  assert.equal(Number(line(exported, 'NORMALIZATION_SPAN')), s.circuitProvenance.normalizationSpan);
  assert.throws(() => toQiskitProgramFromSolution({ ...p, weights: [[2, 2, 3]] }, s), /provenance/);
  assert.throws(
    () => toQiskitProgramFromSolution(p, { ...s, angles: s.angles!.map((x) => x + 0.001) }),
    /provenance/,
  );
  const legacy = qaoaSolve(p, { layers: 1, restarts: 1, maxOptimizationEvaluations: 10, seed: 9 });
  assert.throws(() => toQiskitProgramFromSolution(p, legacy), /provenance/);
  assert.notEqual(
    assignmentObjectiveDigest(p, 'hardware-qubo'),
    assignmentObjectiveDigest(p, 'legacy-filtered'),
  );
});
test('tiny nonzero range is not floored, flat cost is handled and overflowing span is rejected', () => {
  const tiny: AssignmentProblem = {
    taskIds: ['t'],
    agentIds: ['a'],
    weights: [[1e-13]],
    ineligible: [[false]],
    couplings: new Map(),
    penaltyOneHot: 0,
    penaltyCapacity: 0,
  };
  const program = toQiskitProgram(tiny);
  assert.equal(Number(line(program, 'NORMALIZATION_SPAN')), 1e-13);
  const linear = JSON.parse(line(program, 'LINEAR')) as number[][];
  assert.equal(Math.abs(linear[0]![1]!), 0.5);
  const flat = toQiskitProgram({ ...tiny, weights: [[0]] });
  assert.equal(line(flat, 'NORMALIZATION_KIND'), '"flat-constant"');
  const huge: AssignmentProblem = {
    ...tiny,
    agentIds: ['a', 'b'],
    weights: [[Number.MAX_VALUE, -Number.MAX_VALUE]],
    ineligible: [[false, false]],
  };
  assert.throws(
    () => qaoaSolve(huge, { layers: 1, restarts: 1 }),
    /Nonfinite energy normalization span/,
  );
  assert.throws(
    () =>
      toQiskitProgram(tiny, {
        angles: [0.1, 0.2],
        angleObjectiveModel: 'hardware-qubo',
        angleNormalizationSpan: 1,
      }),
    /span mismatch/,
  );
});

test('shared fullspace/subspace normalization rejects overflow, inconsistent flat values and NaN', () => {
  assert.throws(
    () =>
      normalizedEnergies(
        new Float64Array([-Number.MAX_VALUE, Number.MAX_VALUE]),
        -Number.MAX_VALUE,
        Number.MAX_VALUE,
        1,
      ),
    /Nonfinite energy normalization span/,
  );
  assert.throws(() => normalizedEnergies(new Float64Array([0, NaN]), 0, 1, 1), /outside declared/);
  assert.throws(() => normalizedEnergies(new Float64Array([0, 1]), 0, 0, 0), /outside declared/);
  assert.throws(
    () => normalizedEnergies(new Float64Array([0, 1]), 0, 1, 0),
    /positive normalization/,
  );
  assert.equal(denormalizeExpectation(0, 0, 3, 3), 3);
  assert.deepEqual(normalizedEnergies(new Float64Array([3, 3]), 3, 3, 0), new Float64Array([0, 0]));
});

test('actual generated Python gate trace preserves complete multi-angle state up to global phase', (t) => {
  const angles = [0.13, 0.24, 0.11, 0.12, 0.14, 0.21, 0.22, 0.23];
  const program = toQiskitProgram(p, {
    angles,
    angleMode: 'multi',
    angleLayers: 2,
    angleObjectiveModel: 'hardware-qubo',
  });
  const runner = `import ast,json,sys
tree=ast.parse(sys.stdin.buffer.read().decode('utf-8'))
tree.body=[n for n in tree.body if not isinstance(n,ast.ImportFrom) or not n.module.startswith('qiskit')]
class Recorder:
 def __init__(self,*args): self.g=[]
 def h(self,q): self.g.append(['h',list(q)])
 def rz(self,a,q): self.g.append(['rz',a,q])
 def cx(self,a,b): self.g.append(['cx',a,b])
 def rx(self,a,q): self.g.append(['rx',a,q])
 def measure(self,*args): pass
env={'__name__':'check','QuantumCircuit':Recorder}
exec(compile(tree,'<generated>','exec'),env)
print(json.dumps(env['build_circuit']().g))`;
  const proc = spawnSync(process.env.PYTHON ?? 'python', ['-c', runner], {
    encoding: 'utf8',
    input: Buffer.from(program, 'utf8'),
    timeout: 10000,
  });
  if (proc.error && (proc.error as NodeJS.ErrnoException).code === 'ENOENT') {
    t.skip('Optional Python interpreter unavailable');
    return;
  }
  assert.equal(proc.status, 0, proc.error?.message ?? proc.stderr);
  type Gate = ['h', number[]] | ['rz' | 'rx' | 'cx', number, number];
  const gates = JSON.parse(proc.stdout) as Gate[];
  assert.deepEqual(gates[0], ['h', [0, 1, 2]]);
  const n = 3,
    dim = 1 << n,
    re = new Float64Array(dim).fill(1 / Math.sqrt(dim)),
    im = new Float64Array(dim);
  for (const gate of gates.slice(1)) {
    if (gate[0] === 'h') throw new Error('Unexpected extra initialization');
    const [name, a, q] = gate;
    if (name === 'cx') {
      for (let i = 0; i < dim; i++)
        if (i & (1 << a) && !(i & (1 << q))) {
          const j = i | (1 << q),
            v = re[i]!,
            w = im[i]!;
          re[i] = re[j]!;
          im[i] = im[j]!;
          re[j] = v;
          im[j] = w;
        }
    } else if (name === 'rz') {
      for (let i = 0; i < dim; i++) {
        const theta = i & (1 << q) ? a / 2 : -a / 2,
          c = Math.cos(theta),
          sn = Math.sin(theta),
          v = re[i]!,
          w = im[i]!;
        re[i] = c * v - sn * w;
        im[i] = sn * v + c * w;
      }
    } else {
      const c = Math.cos(a / 2),
        sn = Math.sin(a / 2);
      for (let i = 0; i < dim; i++)
        if (!(i & (1 << q))) {
          const j = i | (1 << q),
            v = re[i]!,
            w = im[i]!,
            u = re[j]!,
            x = im[j]!;
          re[i] = c * v + sn * x;
          im[i] = c * w - sn * u;
          re[j] = c * u + sn * w;
          im[j] = c * x - sn * v;
        }
    }
  }
  const e = computeEnergies(p, 'hardware-qubo'),
    normalized = normalizedEnergies(e.energies, e.min, e.max, 1);
  const ref = new QuantumStateVector(n);
  ref.setUniformSuperposition();
  for (let l = 0; l < 2; l++) {
    ref.applyCostPhase(angles[l]!, normalized);
    ref.applyMixerAngles(angles.slice(2 + l * n, 2 + (l + 1) * n));
  }
  let innerRe = 0,
    innerIm = 0;
  for (let i = 0; i < dim; i++) {
    innerRe += ref.re[i]! * re[i]! + ref.im[i]! * im[i]!;
    innerIm += ref.re[i]! * im[i]! - ref.im[i]! * re[i]!;
    assert.ok(Math.abs(ref.re[i]! ** 2 + ref.im[i]! ** 2 - re[i]! ** 2 - im[i]! ** 2) < 1e-12);
  }
  assert.ok(innerRe ** 2 + innerIm ** 2 > 1 - 1e-12);
});
