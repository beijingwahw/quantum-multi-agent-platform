import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  evaluateObservableCoherentCore as evaluate,
  type ObservableCoherentCoreRequest,
} from '../src/research/observable-coherent-core.js';
let seed = 39709;
const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 16;
const pauli = (n: number) =>
  Array.from({ length: n }, () => ['I', 'X', 'Y', 'Z'][rnd() % 4]!).join('');
const bloch = [
  { numerators: [1, 0, 0] as const, denominator: 1 },
  { numerators: [0, 0, 1] as const, denominator: 1 },
  { numerators: [0, 1, 0] as const, denominator: 1 },
  { numerators: [3, 0, 4] as const, denominator: 5 },
  { numerators: [0, 0, 0] as const, denominator: 1 },
];
const cases: ObservableCoherentCoreRequest[] = Array.from({ length: 40 }, (_, i) => {
  const n = 2 + (i % 3);
  return {
    contextId: String(i),
    qubits: n,
    observable: pauli(n),
    gates: Array.from({ length: 8 + (i % 5) }, () => {
      const v = [
        [3, 4],
        [-3, -4],
        [4, -3],
        [0, 5],
      ][rnd() % 4]!;
      return { pauli: pauli(n), cosNumerator: v[0]!, sinNumerator: v[1]!, denominator: 5 };
    }),
    initialBloch: Array.from({ length: n }, () => bloch[rnd() % bloch.length]!),
    maxTerms: 1000,
    maxWork: 1000000,
    maxIntegerBits: 8192,
    maximumObservableErrorNumerator: 0,
    maximumObservableErrorDenominator: 1,
  };
});
const r = spawnSync(
  process.env.PYTHON ?? 'python',
  [fileURLToPath(new URL('./observable-coherent-core-scipy.py', import.meta.url))],
  { input: JSON.stringify(cases), encoding: 'utf8', timeout: 60000 },
);
if (r.error || r.status !== 0) throw new Error(r.error?.message ?? r.stderr);
const o = JSON.parse(r.stdout) as {
  scipyVersion: string;
  rows: Array<{ id: string; value: number }>;
};
const val = (p: { numerator: string; denominator: string }) =>
  Number(p.numerator) / Number(p.denominator);
let maxError = 0,
  truncated = 0;
assert.equal(o.rows.length, cases.length);
for (const [i, c] of cases.entries()) {
  const a = evaluate(c),
    b = o.rows[i]!,
    t = evaluate({ ...c, maxTerms: 2 });
  assert.equal(c.contextId, b.id);
  assert.equal(a.exact, true);
  const e = Math.abs(val(a.estimate) - b.value);
  maxError = Math.max(maxError, e);
  assert.ok(e < 1e-11);
  assert.ok(
    val(t.observableInterval.lower) <= b.value + 1e-11 &&
      val(t.observableInterval.upper) >= b.value - 1e-11,
  );
  if (!t.exact) truncated++;
}
console.log(
  JSON.stringify(
    { scipyVersion: o.scipyVersion, cases: cases.length, truncated, maxError },
    null,
    2,
  ),
);
