import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  evaluateGaussianReplicaExpectation,
  type GaussianReplicaExpectationRequest,
} from '../src/research/gaussian-replica-expectation.js';
let seed = 39863;
const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 16;
const H = [
  [1, 1, 1, 1],
  [1, -1, 1, -1],
  [1, 1, -1, -1],
  [1, -1, -1, 1],
];
const phases = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
];
const cases: GaussianReplicaExpectationRequest[] = Array.from({ length: 32 }, (_, k) => {
  const rank = k % 3,
    phase = Array.from({ length: 4 }, () => phases[rnd() % 4]!);
  const cols = Array.from({ length: rank }, (_, j) => (k + j) % 4);
  const projector = Array.from({ length: 4 }, (_, i) =>
    Array.from({ length: 4 }, (_, j) => {
      const sum = cols.reduce((s, c) => s + H[i]![c]! * H[j]![c]!, 0);
      const [a, b] = phase[i]!,
        [c, d] = phase[j]!;
      return [sum * (a! * c! + b! * d!), sum * (b! * c! - a! * d!)];
    }),
  );
  const n = 2 + (k % 2);
  const perm = () => {
    const p = Array.from({ length: n }, (_, i) => i + 1);
    for (let i = n - 1; i > 0; i--) {
      const j = rnd() % (i + 1);
      [p[i], p[j]] = [p[j]!, p[i]!];
    }
    return p.map((v) => (rnd() % 2 ? v : -v));
  };
  return {
    contextId: String(k),
    projectorRealNumerators: projector.map((row) => row.map((v) => v[0]!)),
    projectorImagNumerators: projector.map((row) => row.map((v) => v[1]!)),
    projectorDenominator: 4,
    siteRegions: [0, 1, 2, 3],
    regionalPermutations: [perm(), perm(), perm()],
    maxIntegerBits: 16384,
  };
});
const r = spawnSync(
  process.env.PYTHON ?? 'python',
  [fileURLToPath(new URL('./gaussian-replica-scipy.py', import.meta.url))],
  { input: JSON.stringify(cases), encoding: 'utf8', timeout: 60000 },
);
if (r.error || r.status !== 0) throw new Error(r.error?.message ?? r.stderr);
const oracle = JSON.parse(r.stdout) as {
  scipyVersion: string;
  rows: Array<{ id: string; dense: [number, number]; fock: [number, number]; terms: number }>;
};
let maxError = 0,
  terms = 0;
assert.equal(oracle.rows.length, cases.length);
for (const [i, c] of cases.entries()) {
  const a = evaluateGaussianReplicaExpectation(c).expectation,
    b = oracle.rows[i]!;
  assert.equal(c.contextId, b.id);
  terms += b.terms;
  for (const pair of [b.dense, b.fock]) {
    const e = Math.hypot(
      Number(a.realNumerator) / Number(a.denominator) - pair[0],
      Number(a.imagNumerator) / Number(a.denominator) - pair[1],
    );
    maxError = Math.max(maxError, e);
    assert.ok(e < 1e-11);
  }
}
console.log(
  JSON.stringify(
    { scipyVersion: oracle.scipyVersion, cases: cases.length, fockTerms: terms, maxError },
    null,
    2,
  ),
);
