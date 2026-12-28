import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { planSharedMeasurementBudget } from '../src/research/shared-measurement-budget.js';
import type { SharedMeasurementBudgetRequest } from '../src/research/shared-measurement-budget.js';
let seed = 914;
const draw = (n: number) => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return (seed >>> 8) % n;
};
const requests: SharedMeasurementBudgetRequest[] = Array.from({ length: 24 }, (_, i) => ({
  targetDigest: 'b'.repeat(64),
  forecastId: 'model-' + i,
  origin: 'synthetic',
  scoreScale: 100,
  timeBudgetTicks: 8 + draw(19),
  groups: Array.from({ length: 2 + draw(2) }, (_, g) => ({
    id: 'g' + g,
    recipes: (['direct', 'cut'] as const).map((mode, j) => ({
      id: 'r' + j,
      mode,
      biasNumerator: draw(19) - 9,
      streams: Array.from({ length: 1 + draw(2) }, (_, s) => ({
        id: 's' + s,
        fragmentTicks: mode === 'direct' ? [1 + draw(3)] : [1 + draw(2), 1 + draw(2)],
        varianceNumerator: draw(50),
        maxAttempts: 1 + draw(6),
      })),
    })),
  })),
}));
const child = spawnSync(process.env.PYTHON ?? 'python', ['scripts/shared-measurement-milp.py'], {
  encoding: 'utf8',
  input: JSON.stringify(requests),
  timeout: 60000,
});
assert.equal(child.status, 0, child.stderr);
const report = JSON.parse(child.stdout) as {
  scipyVersion: string;
  risks: Array<{ numerator: string; denominator: string } | null>;
};
let feasible = 0;
requests.forEach((r, i) => {
  const plan = planSharedMeasurementBudget(r).best;
  assert.deepEqual(plan?.exactMse ?? null, report.risks[i]);
  if (plan) feasible++;
});
console.log(
  JSON.stringify({ cases: requests.length, feasible, scipyVersion: report.scipyVersion }),
);
