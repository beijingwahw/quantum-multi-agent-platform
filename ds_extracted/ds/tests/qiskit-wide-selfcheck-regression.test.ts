import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { toQiskitProgram } from '../src/core/qpu/qiskit-export.js';
import type { AssignmentProblem } from '../src/core/quantum-optimizer.js';
function fixture(
  m: number,
  n: number,
  eligible: (t: number, a: number) => boolean,
): AssignmentProblem {
  return {
    taskIds: Array.from({ length: m }, (_, i) => 't' + i),
    agentIds: Array.from({ length: n }, (_, i) => 'a' + i),
    weights: Array.from({ length: m }, () => Array<number>(n).fill(1)),
    ineligible: Array.from({ length: m }, (_, t) =>
      Array.from({ length: n }, (_, a) => !eligible(t, a)),
    ),
    couplings: new Map(),
    penaltyOneHot: 5,
    penaltyCapacity: 5,
  };
}
function vectors(program: string) {
  const result = program.match(/^WIDE_SELF_CHECK = (\[.*\])$/m);
  assert.ok(result, 'wide witness set is required');
  return JSON.parse(result[1]!) as Array<[string, number[] | null]>;
}
function decodeReference(p: AssignmentProblem, hex: string) {
  const bits = hex.startsWith('-') ? -BigInt('0x' + hex.slice(1)) : BigInt('0x' + hex),
    m = p.taskIds.length,
    n = p.agentIds.length;
  if (bits < 0n || bits >= 1n << BigInt(m * n)) return null;
  const values: number[] = [];
  for (let t = 0; t < m; t++) {
    const row = Array.from({ length: n }, (_, a) => a).filter(
      (a) => ((bits >> BigInt(t * n + a)) & 1n) !== 0n,
    );
    if (row.length !== 1 || p.ineligible[t]![row[0]!] || values.includes(row[0]!)) return null;
    values.push(row[0]!);
  }
  return values;
}
test('wide feasible masked assignment uses actual augmenting matching and bits beyond int32', () => {
  const p = fixture(3, 24, (t, a) => (t === 0 ? a === 1 || a === 2 : t === 1 ? a === 1 : a === 23));
  const v = vectors(toQiskitProgram(p));
  assert.ok(
    v.some(([hex, value]) => value?.join(',') === '2,1,23' && BigInt('0x' + hex) > 1n << 32n),
  );
  assert.ok(v.some(([hex, value]) => hex === '-1' && value === null));
  assert.ok(
    v.some(([hex, value]) => BigInt('0x' + hex.replace('-', '')) >= 1n << 72n && value === null),
  );
  for (const [hex, value] of v) assert.deepEqual(decodeReference(p, hex), value);
});
test('single wide task and infeasible wide problem have honest witness sets', () => {
  const p = fixture(1, 64, (_t, a) => a === 63);
  assert.ok(
    vectors(toQiskitProgram(p)).some(([h, value]) => h === '8000000000000000' && value?.[0] === 63),
  );
  const q = fixture(3, 16, (_t, a) => a === 0);
  assert.ok(vectors(toQiskitProgram(q)).every(([, value]) => value === null));
});
test('actual generated Python runs wide witnesses including a positive high-bit case', (t) => {
  const p = fixture(3, 24, (t, a) => a === 20 + t),
    program = toQiskitProgram(p);
  const runner = `import ast,json,sys
tree=ast.parse(sys.stdin.buffer.read().decode('utf-8'))
tree.body=[n for n in tree.body if not isinstance(n,ast.ImportFrom) or not n.module.startswith('qiskit')]
env={'__name__':'widecrosscheck'}
exec(compile(tree,'<generated>','exec'),env)
env['_run_self_check']()
print(json.dumps([env['decode'](int(h,16)) for h,_ in env['WIDE_SELF_CHECK']]))`;
  const proc = spawnSync(process.env.PYTHON ?? 'python', ['-S', '-c', runner], {
    encoding: 'utf8',
    input: Buffer.from(program, 'utf8'),
    timeout: 30000,
  });
  if (proc.error && (proc.error as NodeJS.ErrnoException).code === 'ENOENT') {
    t.skip('Optional Python interpreter unavailable');
    return;
  }
  assert.equal(proc.status, 0, proc.error?.message ?? proc.stderr);
  assert.deepEqual(
    JSON.parse(proc.stdout),
    vectors(program).map(([, value]) => value),
  );
});
