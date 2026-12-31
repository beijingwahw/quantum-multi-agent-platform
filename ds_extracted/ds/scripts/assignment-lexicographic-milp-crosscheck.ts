import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  couplingKey,
  defaultPenalties,
  type AssignmentProblem,
} from '../src/core/quantum-optimizer.js';
import { calibrateAssignmentPriorities } from '../src/research/assignment-lexicographic-calibration.js';
import {
  prepareAssignmentQuboMilp,
  verifyAssignmentQuboMilp,
  type AssignmentQuboMilpArtifact,
} from '../src/research/assignment-qubo-milp-evidence.js';
const script = fileURLToPath(new URL('./assignment-qubo-milp.py', import.meta.url));
let seed = 137;
function draw(n: number) {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return (seed >>> 16) % n;
}
const rows = [];
for (let trial = 0; trial < 12; trial++) {
  const m = 1 + (trial % 3),
    n = m + 1;
  const p: AssignmentProblem = {
    taskIds: Array.from({ length: m }, (_, i) => 't' + i),
    agentIds: Array.from({ length: n }, (_, i) => 'a' + i),
    weights: Array.from({ length: m }, () => Array.from({ length: n }, () => draw(31) - 15)),
    ineligible: Array.from({ length: m }, (_, i) =>
      Array.from({ length: n }, (_, j) => i !== j && draw(4) === 0),
    ),
    couplings: new Map(),
    penaltyOneHot: 0,
    penaltyCapacity: 0,
  };
  for (let i = 0; i < m * n; i++)
    for (let j = i + 1; j < m * n; j++)
      if (draw(6) === 0) p.couplings.set(couplingKey(i, j, m * n), draw(11) - 5);
  const tolerance = 2;
  const c = calibrateAssignmentPriorities(p, {
    additiveTolerance: tolerance,
    maxStates: 65536,
    maxWork: 20_000_000,
    maxWeightedSolves: 128,
  });
  if (c.status !== 'exact-compiled')
    throw new Error('Known feasible integer fixture failed calibration');
  const model = prepareAssignmentQuboMilp(c.calibrated);
  const run = spawnSync(process.env.PYTHON ?? 'python', [script], {
    input: JSON.stringify({ model, timeLimitSeconds: 10 }),
    encoding: 'utf8',
    timeout: 30000,
  });
  if (run.status !== 0 || run.error)
    throw new Error('Independent MILP failed: ' + (run.error?.message ?? run.stderr));
  const artifact = JSON.parse(run.stdout) as AssignmentQuboMilpArtifact;
  const report = verifyAssignmentQuboMilp(c.calibrated, artifact);
  const gap = report.exactInfeasibleMinusFeasibleGapNumerator;
  if (
    !report.independentlyProvenOptimal ||
    !report.hardConstraintFeasible ||
    report.exactSoftOptimumInfeasibleCount !== 0 ||
    gap === null ||
    BigInt(gap) <= BigInt(tolerance) * (1n << 1074n)
  )
    throw new Error('Independent MILP and exact near-optimal margin disagree');
  const defaults = defaultPenalties(p);
  rows.push({
    variables: m * n,
    calibratedOneHot: c.calibrated.penaltyOneHot,
    calibratedCapacity: c.calibrated.penaltyCapacity,
    defaultOneHot: defaults.oneHot,
    defaultCapacity: defaults.capacity,
    margin: Number(BigInt(gap) >> 1074n),
    solver: artifact.solverVersion,
  });
}
console.log(
  JSON.stringify({
    cases: rows.length,
    allExactHardFeasible: true,
    allMarginGreaterThanTwo: true,
    rows,
  }),
);
