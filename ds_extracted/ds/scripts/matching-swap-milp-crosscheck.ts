import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  solveExactSwapBoundary,
  verifySwapBoundaryWitness,
  type SwapEdge,
} from '../src/research/matching-consistent-swap-routing.js';

const perms = (xs: number[]): number[][] =>
  xs.length === 0
    ? [[]]
    : xs.flatMap((x, i) => perms(xs.filter((_, j) => i !== j)).map((tail) => [x, ...tail]));
const square: SwapEdge[] = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 0],
];
const cases = [square, square.slice(0, 3)].flatMap((edges) =>
  perms([0, 1, 2, 3])
    .filter((_, i) => i % 2 === 0)
    .map((destinations) => ({
      contextId: 'independent-milp',
      sites: 4,
      edges,
      destinations,
      maxMatchings: 1000,
      maxStates: 10000,
      maxTransitions: 1000000,
    })),
);
interface MilpWitness {
  depth: number;
  swapCount: number;
  layers: SwapEdge[][];
  mipGap: number;
  lowerInfeasibleHorizons: number;
  seconds: number;
}
const python = spawnSync(
  process.env.PYTHON ?? 'python',
  [fileURLToPath(new URL('./matching-swap-milp.py', import.meta.url))],
  {
    input: JSON.stringify(cases),
    encoding: 'utf8',
    timeout: 180_000,
    maxBuffer: 2_000_000,
  },
);
assert.equal(python.status, 0, python.stderr);
const witnesses = JSON.parse(python.stdout) as MilpWitness[];
assert.equal(witnesses.length, cases.length);
for (const [i, c] of cases.entries()) {
  const external = witnesses[i]!,
    local = solveExactSwapBoundary(c);
  assert.equal(local.status, 'optimal');
  assert.equal(external.mipGap, 0);
  assert.equal(external.lowerInfeasibleHorizons, external.depth);
  assert.deepEqual([local.depth, local.swapCount], [external.depth, external.swapCount]);
  assert.equal(
    verifySwapBoundaryWitness(
      c,
      external.layers.filter((l) => l.length > 0),
    ).valid,
    true,
  );
}
console.log(
  JSON.stringify(
    {
      cases: cases.length,
      depthAndCountAgreement: cases.length,
      independentlyInfeasibleHorizons: witnesses.reduce((s, w) => s + w.lowerInfeasibleHorizons, 0),
      solverSeconds: witnesses.reduce((s, w) => s + w.seconds, 0),
      scope: 'fixed boundary matching SWAP-only',
    },
    null,
    2,
  ),
);
