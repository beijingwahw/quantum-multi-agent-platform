import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { hardQuadraticAssignmentDigest } from '../src/research/hard-quadratic-assignment-bound.js';
import { certifyHardAssignmentExternalWitness } from '../src/research/hard-assignment-external-evidence.js';
import {
  type AssignmentProblem,
  decodeCouplingKey,
  couplingKey,
  isValidAssignment,
} from '../src/core/quantum-optimizer.js';
import { exactQpuWelfareModel } from '../src/core/qpu/exact-assignment-welfare.js';
let seed = 433;
const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 16;
const cases = Array.from({ length: 25 }, (_, id) => {
  const m = id === 24 ? 8 : 2 + (id % 4),
    n = m + 2,
    N = m * n;
  const weights = Array.from({ length: m }, () =>
    Array.from({ length: n }, () => ((rnd() % 31) - 15) / 8),
  );
  const ineligible = Array.from({ length: m }, (_, t) =>
    Array.from({ length: n }, (_, a) => a !== t && rnd() % 6 === 0),
  );
  const couplings = new Map<number, number>();
  for (let t = 0; t < m; t++)
    for (let u = t + 1; u < m; u++)
      for (let a = 0; a < n; a++)
        for (let b = 0; b < n; b++)
          if (a !== b && rnd() % 9 === 0)
            couplings.set(couplingKey(t * n + a, u * n + b, N), ((rnd() % 13) - 6) / 8);
  const p: AssignmentProblem = {
    taskIds: Array.from({ length: m }, (_, i) => 't' + i),
    agentIds: Array.from({ length: n }, (_, i) => 'a' + i),
    weights,
    ineligible,
    couplings,
    penaltyOneHot: 50,
    penaltyCapacity: 50,
  };
  return {
    id: String(id),
    p,
    pairs: [...couplings].map(([key, v]) => {
      const { q1, q2 } = decodeCouplingKey(key, N);
      return [q1, q2, v];
    }),
  };
});
const reply = spawnSync(
  process.env.PYTHON ?? 'python',
  [fileURLToPath(new URL('./hard-quadratic-milp.py', import.meta.url))],
  {
    input: JSON.stringify(cases.map((c) => ({ id: c.id, ...c.p, pairs: c.pairs }))),
    encoding: 'utf8',
    timeout: 120000,
  },
);
if (reply.error || reply.status !== 0) throw new Error(reply.error?.message ?? reply.stderr);
const o = JSON.parse(reply.stdout) as {
  scipyVersion: string;
  rows: Array<{
    id: string;
    status: number;
    assignment: number[] | null;
    objective: number | null;
    solverMs: number;
  }>;
};
let exact = 0,
  bounded = 0;
const details = [];
for (const [i, c] of cases.entries()) {
  const m = o.rows[i]!;
  assert.equal(m.id, c.id);
  assert.equal(m.status, 0);
  assert.ok(m.assignment && isValidAssignment(c.p, m.assignment));
  const score = exactQpuWelfareModel(c.p).score(m.assignment);
  const r = certifyHardAssignmentExternalWitness(
    c.p,
    {
      modelDigest: hardQuadraticAssignmentDigest(c.p),
      backend: 'milp',
      solver: 'SciPy HiGHS MILP',
      solverVersion: o.scipyVersion,
      status: 'optimal',
      assignment: m.assignment,
      exactObjectiveNumerator: score.toString(),
      solverReportedObjective: m.objective,
      wallClockMs: m.solverMs,
      timeLimitMs: 10000,
    },
    { maxNodes: 100000, maxWork: 20000000 },
  );
  assert.ok(
    r.independentUpperBound !== null &&
      BigInt(r.independentUpperBound.numerator) >= score &&
      !r.declarationContradicted,
  );
  if (r.independentlyProvenOptimal) exact++;
  else bounded++;
  details.push({
    id: c.id,
    milpMs: m.solverMs,
    exact: r.referenceStatus,
    nodes: r.referenceNodes,
    work: r.referenceWork,
    milpObjective: m.objective,
    boundGap: r.independentWitnessGap,
  });
}
console.log(
  JSON.stringify(
    { scipyVersion: o.scipyVersion, cases: cases.length, exact, bounded, large: details.at(-1) },
    null,
    2,
  ),
);
