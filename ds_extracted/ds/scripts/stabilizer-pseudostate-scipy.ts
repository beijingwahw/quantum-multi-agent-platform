import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  certifyStabilizerPseudostate,
  type StabilizerPseudostateRequest,
} from '../src/research/stabilizer-pseudostate.js';
let seed = 40447;
const rnd = () => (((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 16) % 7) - 3;
const cases = Array.from({ length: 36 }, (_, id) => {
  const qubits = id % 2 === 0 ? (1 as const) : (2 as const),
    denominator = id % 3 === 0 ? 12 : 3;
  const labels = Array.from({ length: 4 ** qubits }, (_, k) =>
    Array.from({ length: qubits }, (_, j) => 'IXYZ'[(k >> (2 * j)) & 3]!).join(''),
  );
  const coefficients = labels.map((pauli, j) => ({
    pauli,
    numerator: j === 0 ? denominator : rnd(),
  }));
  return {
    id,
    contextId: 'dense-pseudo-' + id,
    qubits,
    denominator,
    coefficients,
  } satisfies StabilizerPseudostateRequest & { id: number };
});
const run = spawnSync(
  process.env.PYTHON ?? 'python',
  [fileURLToPath(new URL('./stabilizer-pseudostate-scipy.py', import.meta.url))],
  { input: JSON.stringify(cases), encoding: 'utf8', timeout: 60000 },
);
if (run.error || run.status !== 0) throw new Error(run.error?.message ?? run.stderr);
const oracle = JSON.parse(run.stdout) as {
  scipyVersion: string;
  rows: Array<{
    id: number;
    census: number;
    minimum: number;
    negative: number;
    zero: number;
    positive: number;
  }>;
};
assert.equal(cases.length, oracle.rows.length);
let maxError = 0,
  pseudoOnly = 0;
for (const [i, c] of cases.entries()) {
  const a = certifyStabilizerPseudostate(c),
    o = oracle.rows[i]!;
  assert.equal(c.id, o.id);
  assert.equal(a.projectorCensus, o.census);
  assert.deepEqual(a.inertia, { negative: o.negative, zero: o.zero, positive: o.positive });
  const p = a.minimumProjectorExpectation;
  maxError = Math.max(maxError, Math.abs(Number(p.numerator) / Number(p.denominator) - o.minimum));
  if (a.isPseudostateNotDensity) pseudoOnly++;
}
assert.ok(maxError < 1e-12);
console.log(
  JSON.stringify(
    {
      scipyVersion: oracle.scipyVersion,
      cases: cases.length,
      maxProjectorExpectationError: maxError,
      pseudoOnly,
    },
    null,
    2,
  ),
);
