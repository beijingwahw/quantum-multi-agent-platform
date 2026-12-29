import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { evaluatePhaseCalibratedProjection } from '../src/research/phase-calibrated-projection-budget.js';
let seed = 424;
const next = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0);
const sample = (): [number, number] => [((next() >>> 16) % 11) - 5, ((next() >>> 16) % 11) - 5];
const cases = Array.from({ length: 32 }, (_, i) => {
  const alpha = sample(),
    beta = i % 4 === 0 ? alpha : sample();
  return { alpha, beta };
});
const run = spawnSync(
  process.env.PYTHON ?? 'python',
  [fileURLToPath(new URL('./phase-projection-numpy.py', import.meta.url))],
  { input: JSON.stringify(cases), encoding: 'utf8', timeout: 30000 },
);
assert.equal(run.status, 0, run.stderr);
const ref = JSON.parse(run.stdout) as Array<{
  success: number;
  orthogonalJointMass: number;
  residual: number;
  direct: number;
}>;
const c = ([re, im]: [number, number]) => ({
  realNumerator: re,
  imaginaryNumerator: im,
  denominator: 10,
});
const f = (p: { numerator: string; denominator: string } | null) =>
  p === null ? NaN : Number(p.numerator) / Number(p.denominator);
let maxError = 0;
for (const [i, v] of cases.entries()) {
  const got = evaluatePhaseCalibratedProjection({
    contextId: 'numpy',
    referencePreparationId: 'U',
    inputPreparationId: 'V',
    relativePhaseFrame: 'stable',
    trueOverlap: c(v.alpha),
    appliedCoefficient: c(v.beta),
    maxResidualProbability: { numerator: 1, denominator: 10 },
    costs: {
      directPerAttempt: 10,
      interferencePerAttempt: 10,
      calibrationTotal: 0,
      qualifiedOutputs: 1,
    },
    maxRationalBits: 256,
  });
  const row = ref[i]!;
  maxError = Math.max(
    maxError,
    Math.abs(f(got.interferenceSuccess) - row.success),
    Math.abs(f(got.interferenceOrthogonalJointMass) - row.orthogonalJointMass),
    Math.abs(f(got.conditionalResidual) - row.residual),
    Math.abs(f(got.directSuccess) - row.direct),
  );
}
assert.ok(maxError < 1e-12);
console.log(JSON.stringify({ cases: cases.length, maxError }, null, 2));
