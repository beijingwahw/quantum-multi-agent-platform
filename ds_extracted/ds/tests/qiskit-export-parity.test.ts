import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { toQiskitProgram } from '../src/core/qpu/qiskit-export.js';
import {
  computeEnergies,
  toIsing,
  decodeAssignment,
  isValidAssignment,
  decodeCouplingKey,
  type AssignmentProblem,
} from '../src/core/quantum-optimizer.js';
const p: AssignmentProblem = {
  taskIds: ['t1', 't2'],
  agentIds: ['a', 'b'],
  weights: [
    [2, 3],
    [4, 5],
  ],
  ineligible: [
    [true, false],
    [false, false],
  ],
  couplings: new Map(),
  penaltyOneHot: 6,
  penaltyCapacity: 7,
};
function line(program: string, label: string) {
  const m = program.match(new RegExp('^' + label + '\\s*= (.*?)(?:\\s+#.*)?$', 'm'));
  assert.ok(m, label);
  return m[1]!;
}
const numberList = (program: string, label: string) => JSON.parse(line(program, label)) as number[];
test('hardware-QUBO normalization and round-trip angles/coefficients are explicit', () => {
  const angles = [Number('0.12345678901234567'), Number('0.23456789012345678')],
    program = toQiskitProgram(p, { angles, angleObjectiveModel: 'hardware-qubo' });
  const aligned = computeEnergies(p, 'hardware-qubo'),
    legacy = computeEnergies(p);
  assert.notEqual(aligned.max - aligned.min, legacy.max - legacy.min);
  const span = Number(line(program, 'NORMALIZATION_SPAN'));
  assert.equal(span, aligned.max - aligned.min);
  assert.equal(line(program, 'NORMALIZATION_KIND'), '"hardware-qubo-enumerated"');
  assert.equal(line(program, 'OBJECTIVE_MODEL'), '"hardware-qubo"');
  assert.equal(line(program, 'ANGLE_OBJECTIVE_MODEL'), '"hardware-qubo"');
  assert.deepEqual(numberList(program, 'GAMMAS'), angles.slice(0, 1));
  assert.deepEqual(numberList(program, 'BETAS'), angles.slice(1));
  const linear = JSON.parse(line(program, 'LINEAR')) as number[][],
    quadratic = JSON.parse(line(program, 'QUADRATIC')) as number[][];
  const ising = toIsing(p);
  for (const [q, h] of linear) assert.equal(h, ising.h[q!]! / span);
  for (const [a, b, j] of quadratic) {
    const raw = [...ising.J].find(([k]) => {
      const q = decodeCouplingKey(k, 4);
      return q.q1 === a && q.q2 === b;
    });
    assert.equal(j, raw![1] / span);
  }
  const relative = Array.from(
    { length: 16 },
    (_, state) =>
      linear.reduce((s, [q, h]) => s + h! * (state & (1 << q!) ? -1 : 1), 0) +
      quadratic.reduce(
        (s, [a, b, j]) => s + j! * (state & (1 << a!) ? -1 : 1) * (state & (1 << b!) ? -1 : 1),
        0,
      ),
  );
  for (let i = 0; i < 16; i++)
    assert.ok(
      Math.abs(relative[i]! - relative[0]! - (aligned.energies[i]! - aligned.energies[0]!) / span) <
        1e-14,
    );
  assert.equal(line(toQiskitProgram(p, { angles }), 'ANGLE_OBJECTIVE_MODEL'), '"unspecified"');
  assert.equal(line(toQiskitProgram(p), 'ANGLE_OBJECTIVE_MODEL'), '"heuristic"');
});
test('generated Python actually executes the complete decode contract', (t) => {
  const program = toQiskitProgram(p, { angles: [0.3, 0.4], runtime: 'ibm' });
  // Replace only imports of the optional Qiskit libraries through the Python AST.
  // Execute the actual generated module and its self-check, not a duplicate decoder.
  const runner = `import ast,json,sys
tree=ast.parse(sys.stdin.buffer.read().decode('utf-8', errors='strict'))
tree.body=[n for n in tree.body if not isinstance(n,ast.ImportFrom) or not n.module.startswith('qiskit')]
env={'__name__':'crosscheck'}
exec(compile(tree,'<generated>','exec'),env)
env['_run_self_check']()
print(json.dumps({'states':[env['decode'](x) for x in range(-1,17)],'backend':env['EXECUTED_BACKEND']}))`;
  const expected = [
    null,
    ...Array.from({ length: 16 }, (_, bits) => {
      const decoded = decodeAssignment(bits, 2, 2);
      return isValidAssignment(p, decoded) ? decoded : null;
    }),
    null,
  ];
  // Windows runners can decode redirected stdin using a legacy code page.
  // Feed bytes explicitly and exercise a deliberately incompatible text
  // encoding as a negative environmental control, not a skipped test.
  for (const forcedEncoding of [undefined, 'cp1252']) {
    const proc = spawnSync(process.env.PYTHON ?? 'python', ['-S', '-c', runner], {
      encoding: 'utf8',
      input: Buffer.from(program, 'utf8'),
      ...(forcedEncoding === undefined
        ? {}
        : { env: { ...process.env, PYTHONIOENCODING: forcedEncoding } }),
      // Two separate environment controls remain inside the 45-second shard.
      timeout: 20000,
    });
    if (proc.error && (proc.error as NodeJS.ErrnoException).code === 'ENOENT') {
      t.skip('Optional Python interpreter unavailable');
      return;
    }
    assert.equal(proc.status, 0, proc.error?.message ?? proc.stderr);
    const output = JSON.parse(proc.stdout) as { states: Array<number[] | null>; backend: string };
    assert.deepEqual(output.states, expected);
    assert.equal(output.backend, 'aer');
  }
  assert.equal(line(program, 'ANGLE_OBJECTIVE_MODEL'), '"unspecified"');
});
test('rejects mismatched dimensions, input or generated nonfinite angles, and labels large-instance bound', () => {
  assert.throws(() => toQiskitProgram(p, { numTasks: 1 }), /dimensions/);
  assert.throws(() => toQiskitProgram(p, { angles: [NaN, 0.2] }), /finite/);
  assert.throws(() => toQiskitProgram(p, { angles: [Number.MAX_VALUE, 0.2] }), /finite/);
  const large: AssignmentProblem = {
    taskIds: ['a', 'b', 'c'],
    agentIds: Array.from({ length: 8 }, (_, i) => '' + i),
    weights: Array.from({ length: 3 }, () => Array.from({ length: 8 }, () => 1)),
    ineligible: Array.from({ length: 3 }, () => new Array<boolean>(8).fill(false)),
    couplings: new Map(),
    penaltyOneHot: 5,
    penaltyCapacity: 5,
  };
  const exported = toQiskitProgram(large);
  assert.equal(line(exported, 'NORMALIZATION_KIND'), '"ising-range-upper-bound"');
  const ising = toIsing(large);
  assert.equal(
    Number(line(exported, 'NORMALIZATION_SPAN')),
    2 * [...ising.h, ...ising.J.values()].reduce((sum, c) => sum + Math.abs(c), 0),
  );
});
