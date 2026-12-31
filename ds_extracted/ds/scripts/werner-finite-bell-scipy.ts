import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  evaluateWernerFiniteBell,
  type WernerFiniteBellRequest,
  type RationalBlochEffect,
} from '../src/research/werner-finite-bell.js';
let seed = 41286;
const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 16;
const effect = (alpha: number, axis: number, length: number): RationalBlochEffect => ({
  alpha,
  beta: [axis === 0 ? length : 0, axis === 1 ? length : 0, axis === 2 ? length : 0],
});
const settings = (count: number) =>
  Array.from({ length: count }, () => {
    const a = rnd() % 3,
      b = rnd() % 3,
      split = 1 + (rnd() % 4);
    return rnd() % 2 === 0
      ? [effect(5, a, split), effect(5, a, -split)]
      : [
          effect(split, a, split),
          effect(split, a, -split),
          effect(5 - split, b, 5 - split),
          effect(5 - split, b, split - 5),
        ];
  });
const cases: WernerFiniteBellRequest[] = Array.from({ length: 36 }, (_, id) => {
  const alice = settings(1 + (id % 3)),
    bob = settings(1 + (id % 2)),
    terms: Array<WernerFiniteBellRequest['terms'][number]> = [];
  for (let x = 0; x < alice.length; x++)
    for (let y = 0; y < bob.length; y++)
      for (let a = 0; a < alice[x]!.length; a++)
        for (let b = 0; b < bob[y]!.length; b++)
          terms.push({ x, y, a, b, coefficient: (rnd() % 13) - 6 });
  return {
    contextId: String(id),
    effectDenominator: 10,
    visibilityNumerator: id % 11,
    visibilityDenominator: 10,
    alice,
    bob,
    terms,
    maxDeterministicAssignments: 100,
    maxWork: 100000,
  };
});
const p = spawnSync(
  process.env.PYTHON ?? 'python',
  [fileURLToPath(new URL('./werner-finite-bell-scipy.py', import.meta.url))],
  { encoding: 'utf8', input: JSON.stringify(cases), timeout: 60000 },
);
if (p.error || p.status !== 0) throw new Error(p.error?.message ?? p.stderr);
const oracle = JSON.parse(p.stdout) as {
  scipyVersion: string;
  rows: Array<{ id: string; score: number; localBound: number }>;
};
let maxError = 0;
for (const [i, r] of cases.entries()) {
  const a = evaluateWernerFiniteBell(r),
    b = oracle.rows[i]!;
  assert.ok(a.quantumScore !== null);
  assert.equal(r.contextId, b.id);
  assert.equal(Number(a.localBound), b.localBound);
  const error = Math.abs(
    Number(a.quantumScore.numerator) / Number(a.quantumScore.denominator) - b.score,
  );
  assert.ok(error < 1e-11);
  maxError = Math.max(maxError, error);
}
console.log(
  JSON.stringify({ scipyVersion: oracle.scipyVersion, cases: cases.length, maxError }, null, 2),
);
