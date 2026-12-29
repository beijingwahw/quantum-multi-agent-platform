import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  certifyQubitRelativeDesign,
  type QubitRelativeDesignRequest,
} from '../src/research/qubit-relative-design.js';
const axes = Array.from({ length: 4 }, (_, i) =>
  Array.from({ length: 4 }, (_, j) => Number(i === j)),
);
const cliffords = [...axes];
for (let a = 0; a < 4; a++)
  for (let b = a + 1; b < 4; b++)
    for (const s of [-1, 1])
      cliffords.push(Array.from({ length: 4 }, (_, i) => (i === a ? 1 : i === b ? s : 0)));
for (let k = 0; k < 8; k++)
  cliffords.push([1, ...Array.from({ length: 3 }, (_, j) => (k & (1 << j) ? 1 : -1))]);
let seed = 261228380;
const rnd = () => (((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 16) % 7) - 3;
const cases = Array.from({ length: 32 }, (_, id) => {
  const order = id % 2 === 0 ? (1 as const) : (2 as const),
    epsilonNumerator = (id * 11) % 95,
    bias = (id * 17) % 13;
  const q = Array.from({ length: 4 }, rnd),
    qNonzero = q.some((x) => x !== 0) ? q : [1, 0, 0, 0];
  const ensemble = cliffords.map((quaternion, i) => ({
    id: String(i),
    quaternion,
    probabilityNumerator: 100 - bias,
    probabilityDenominator: 2400,
  }));
  ensemble.push({
    id: 'bias',
    quaternion: qNonzero,
    probabilityNumerator: bias,
    probabilityDenominator: 100,
  });
  return {
    id,
    contextId: 'dense-relative-' + id,
    order,
    ensemble,
    epsilonNumerator,
    epsilonDenominator: 100,
    maxWork: 5_000_000,
    maxIntegerBits: 8192,
  } satisfies QubitRelativeDesignRequest & { id: number };
});
const run = spawnSync(
  process.env.PYTHON ?? 'python',
  [fileURLToPath(new URL('./qubit-relative-design-scipy.py', import.meta.url))],
  { input: JSON.stringify(cases), encoding: 'utf8', timeout: 60000 },
);
if (run.error || run.status !== 0) throw new Error(run.error?.message ?? run.stderr);
const oracle = JSON.parse(run.stdout) as {
  scipyVersion: string;
  rows: Array<{ id: number; lower: number; upper: number; accepted: boolean }>;
};
assert.equal(oracle.rows.length, cases.length);
let accepted = 0;
for (const [i, c] of cases.entries()) {
  const a = certifyQubitRelativeDesign(c),
    o = oracle.rows[i]!;
  assert.equal(a.status, 'evaluated');
  assert.equal(o.id, c.id);
  assert.equal(a.accepted, o.accepted);
  assert.equal(a.lower.accepted, o.lower >= -1e-10);
  assert.equal(a.upper.accepted, o.upper >= -1e-10);
  if (a.accepted) accepted++;
}
console.log(
  JSON.stringify(
    {
      scipyVersion: oracle.scipyVersion,
      cases: cases.length,
      accepted,
      rejected: cases.length - accepted,
    },
    null,
    2,
  ),
);
