import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import {
  couplingKey,
  defaultPenalties,
  type AssignmentProblem,
} from '../src/core/quantum-optimizer.js';
import {
  prepareAssignmentQuboMilp,
  verifyAssignmentQuboMilp,
  type AssignmentQuboMilpArtifact,
} from '../src/research/assignment-qubo-milp-evidence.js';
import { planCenteredAssignmentWarmStart } from '../src/research/centered-qubo.js';
const script = fileURLToPath(new URL('./assignment-qubo-milp.py', import.meta.url));
let seed = 0x45bda1;
const rand = (n: number) => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return (seed >>> 8) % n;
};
const rows = [];
for (let trial = 0; trial < 24; trial++) {
  const m = 2 + (trial % 2),
    n = m + 1;
  const p: AssignmentProblem = {
    taskIds: Array.from({ length: m }, (_, i) => 't' + i),
    agentIds: Array.from({ length: n }, (_, i) => 'a' + i),
    weights: Array.from({ length: m }, () => Array.from({ length: n }, () => rand(15) - 7)),
    ineligible: Array.from({ length: m }, (_, i) =>
      Array.from({ length: n }, (_, j) => i !== j && rand(5) === 0),
    ),
    couplings: new Map(),
    penaltyOneHot: 1,
    penaltyCapacity: 1,
  };
  for (let i = 0; i < m * n; i++)
    for (let j = i + 1; j < m * n; j++)
      if (rand(4) === 0) {
        const v = rand(9) - 4;
        if (v !== 0) p.couplings.set(couplingKey(i, j, m * n), v);
      }
  const strong = trial % 2 === 0;
  if (strong) {
    const penalties = defaultPenalties(p);
    p.penaltyOneHot = penalties.oneHot;
    p.penaltyCapacity = penalties.capacity;
  }
  const model = prepareAssignmentQuboMilp(p);
  const run = spawnSync(process.env.PYTHON ?? 'python', [script], {
    input: JSON.stringify({ model, timeLimitSeconds: 10 }),
    encoding: 'utf8',
    timeout: 30000,
  });
  if (run.error || run.status !== 0) throw new Error(run.error?.message ?? run.stderr);
  const a = JSON.parse(run.stdout) as AssignmentQuboMilpArtifact;
  const verified = verifyAssignmentQuboMilp(p, a);
  assert.ok(verified.independentlyProvenOptimal);
  assert.equal(a.objective, a.solverDualBound);
  const global = 2n * BigInt(verified.exactSoftOptimumNumerator!);
  const partitions = [
    {
      id: 'task-row',
      blocks: Array.from({ length: m }, (_, i) => Array.from({ length: n }, (_, j) => i * n + j)),
      residualBits: [],
    },
    {
      id: 'agent-column',
      blocks: Array.from({ length: n }, (_, j) => Array.from({ length: m }, (_, i) => i * n + j)),
      residualBits: [],
    },
    {
      id: 'residual-last-row',
      blocks: Array.from({ length: m - 1 }, (_, i) =>
        Array.from({ length: n }, (_, j) => i * n + j),
      ),
      residualBits: new Array<number>(n).fill(0),
    },
  ];
  for (const partition of partitions) {
    const start = performance.now();
    const r = planCenteredAssignmentWarmStart(p, partition.blocks, partition.residualBits, 500000);
    const elapsed = performance.now() - start;
    const ga = BigInt(r.plan.induced.energy.numerator) - global,
      gb = BigInt(r.plan.centered.energy.numerator) - global;
    assert.ok(ga >= 0n && ga <= BigInt(r.plan.induced.globalGapUpper.numerator));
    assert.ok(gb >= 0n && gb <= BigInt(r.plan.centered.globalGapUpper.numerator));
    assert.equal(r.problemDigest, verified.problemDigest);
    assert.equal(
      BigInt(r.plan.induced.energy.numerator),
      2n * BigInt(r.inducedWitness.exactObjectiveNumerator),
    );
    assert.equal(
      BigInt(r.plan.centered.energy.numerator),
      2n * BigInt(r.centeredWitness.exactObjectiveNumerator),
    );
    rows.push({
      trial,
      strong,
      partition: partition.id,
      problemDigest: r.problemDigest,
      solver: a.solver,
      solverVersion: a.solverVersion,
      milpObjective: a.objective,
      milpDualBound: a.solverDualBound,
      milpWallMs: a.wallClockMs,
      blockWallMs: elapsed,
      work: r.plan.workUnits,
      inducedGap: ga.toString(),
      centeredGap: gb.toString(),
      inducedBound: r.plan.induced.globalGapUpper.numerator,
      centeredBound: r.plan.centered.globalGapUpper.numerator,
      inducedHardFeasible: r.inducedWitness.hardConstraintFeasible,
      centeredHardFeasible: r.centeredWitness.hardConstraintFeasible,
    });
  }
}
console.log(
  JSON.stringify(
    {
      instances: 24,
      partitions: rows.length,
      centeredBetter: rows.filter((x) => BigInt(x.centeredGap) < BigInt(x.inducedGap)).length,
      centeredWorse: rows.filter((x) => BigInt(x.centeredGap) > BigInt(x.inducedGap)).length,
      inducedHardFeasible: rows.filter((x) => x.inducedHardFeasible).length,
      centeredHardFeasible: rows.filter((x) => x.centeredHardFeasible).length,
      scope:
        'actual SciPy/HiGHS and exact local block enumeration on the same soft QUBO; no equal-budget quantum hardware claim',
      rows,
    },
    null,
    2,
  ),
);
