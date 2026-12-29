import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { quadratizeCubicBoolean } from '../src/research/cubic-boolean-quadratization.js';
const cases: Array<ReturnType<typeof quadratizeCubicBoolean>> = [];
let seed = 0x13607;
const rand = (n: number) => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return (seed >>> 8) % n;
};
for (let trial = 0; trial < 24; trial++) {
  const n = 5 + (trial % 4),
    terms = [];
  for (let i = 0; i < n; i++) {
    terms.push({ variables: [i], coefficient: rand(11) - 5 });
    for (let j = i + 1; j < n; j++)
      for (let k = j + 1; k < n; k++)
        if (rand(4) === 0) terms.push({ variables: [i, j, k], coefficient: rand(15) - 7 });
  }
  cases.push(
    quadratizeCubicBoolean({
      contextId: 'actual-milp-' + trial,
      variables: Array.from({ length: n }, (_, i) => String(i)),
      objectiveSense: trial % 2 === 0 ? 'minimize' : 'maximize',
      terms,
      maxWork: 2000000,
    }),
  );
}
const models = cases.flatMap((c) => [
  { variables: c.logicalVariables, terms: c.originalNormalizedTerms },
  { variables: c.quadraticVariables, terms: c.quadraticTerms },
]);
const proc = spawnSync(
  process.env.PYTHON ?? 'python',
  [fileURLToPath(new URL('./cubic-quadratization-milp.py', import.meta.url))],
  { input: JSON.stringify(models), encoding: 'utf8', timeout: 120000 },
);
if (proc.error || proc.status !== 0) throw new Error(proc.error?.message ?? proc.stderr);
const result = JSON.parse(proc.stdout) as {
  scipyVersion: string;
  results: Array<{
    status: string;
    energy: string;
    bits: string;
    seconds: number;
    nodeCount: number;
    mipGap: number;
  }>;
};
assert.equal(result.results.length, models.length);
const rows = [];
for (const [i, c] of cases.entries()) {
  const a = result.results[2 * i]!,
    b = result.results[2 * i + 1]!;
  assert.equal(a.status, 'solver-reported-optimal');
  assert.equal(b.status, 'solver-reported-optimal');
  assert.equal(a.energy, b.energy);
  const evaluate = (terms: typeof c.originalNormalizedTerms, bits: string) =>
    terms.reduce(
      (v, t) => v + (t.variables.every((j) => bits[j] === '1') ? BigInt(t.coefficient) : 0n),
      0n,
    );
  assert.equal(evaluate(c.originalNormalizedTerms, a.bits).toString(), a.energy);
  assert.equal(evaluate(c.quadraticTerms, b.bits).toString(), b.energy);
  assert.ok(
    c.auxiliaries.every(
      (y) => b.bits[y.index] === (y.pair.every((j) => b.bits[j] === '1') ? '1' : '0'),
    ),
  );
  let reference: bigint | null = null;
  for (let bits = 0; bits < 1 << c.logicalVariables; bits++) {
    const text = Array.from({ length: c.logicalVariables }, (_, j) =>
        (bits & (1 << j)) !== 0 ? '1' : '0',
      ).join(''),
      e = evaluate(c.originalNormalizedTerms, text);
    if (reference === null || e < reference) reference = e;
  }
  assert.equal(reference?.toString(), a.energy);
  rows.push({
    case: i,
    originalVariables: c.logicalVariables,
    auxiliaries: c.minimumPairAuxiliaries,
    objective: a.energy,
    directSolverSeconds: a.seconds,
    reducedSolverSeconds: b.seconds,
  });
}
console.log(
  JSON.stringify(
    {
      scipyVersion: result.scipyVersion,
      instances: rows.length,
      actualMilpSolves: models.length,
      exactEnumerationAgreement: rows.length,
      rows,
    },
    null,
    2,
  ),
);
