/** Produces the exact shared fixtures and planner outputs for the independent
 * SciPy/HiGHS MILP comparison. All resource quantities are model-level groups. */
import { performance } from 'node:perf_hooks';
import { planSyndromeExtraction } from '../src/research/syndrome-partition.js';
import type { SyndromeCheck } from '../src/research/syndrome-partition.js';

interface Fixture {
  readonly id: string;
  readonly moduleCount: number;
  readonly checks: readonly SyndromeCheck[];
  readonly nodeLimit: number;
}

function conflictFixture(
  id: string,
  n: number,
  edges: ReadonlyArray<readonly [number, number]>,
  nodeLimit: number,
): Fixture {
  const modules = Array.from({ length: n }, (_, i) => [edges.length + i]);
  edges.forEach(([a, b], q) => {
    modules[a]!.push(q);
    modules[b]!.push(q);
  });
  return {
    id,
    moduleCount: edges.length + n,
    checks: modules.map((support, i) => ({ id: `x-${i}`, phase: 'X', modules: support })),
    nodeLimit,
  };
}

const clique: Array<[number, number]> = [];
for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) clique.push([i, j]);
const odd: Array<[number, number]> = Array.from({ length: 5 }, (_, i) => [i, (i + 1) % 5]);
const grid: Array<[number, number]> = [];
for (let r = 0; r < 3; r++) {
  for (let c = 0; c < 3; c++) {
    if (r < 2) grid.push([r * 3 + c, (r + 1) * 3 + c]);
    if (c < 2) grid.push([r * 3 + c, r * 3 + c + 1]);
  }
}
const fixtures: Fixture[] = [
  conflictFixture('odd-cycle', 5, odd, 0),
  conflictFixture('clique-bounded', 4, clique, 1),
  conflictFixture('clique-proof', 4, clique, 100),
  conflictFixture('grid', 9, grid, 50_000),
  {
    id: 'mixed-phase-overlap',
    moduleCount: 6,
    nodeLimit: 50_000,
    checks: [
      { id: 'x-a', phase: 'X', modules: [0, 1, 2] },
      { id: 'x-b', phase: 'X', modules: [1, 2, 3] },
      { id: 'x-c', phase: 'X', modules: [4, 5] },
      { id: 'z-a', phase: 'Z', modules: [0, 3] },
      { id: 'z-b', phase: 'Z', modules: [1, 4] },
      { id: 'z-c', phase: 'Z', modules: [2, 5] },
    ],
  },
];
const reports = fixtures.map((fixture) => {
  const start = performance.now();
  const partition = planSyndromeExtraction(fixture.moduleCount, fixture.checks, fixture.nodeLimit);
  return { ...fixture, plannerMs: performance.now() - start, partition };
});
process.stdout.write(JSON.stringify(reports) + '\n');
