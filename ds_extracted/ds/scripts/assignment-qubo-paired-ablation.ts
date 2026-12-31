/** Optional actual SciPy/HiGHS reference crosscheck against the QAOA simulator. */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import {
  couplingKey,
  defaultPenalties,
  isValidAssignment,
  qaoaSolve,
  type AssignmentProblem,
} from '../src/core/quantum-optimizer.js';
import {
  evaluateAssignmentQuboBits,
  prepareAssignmentQuboMilp,
  verifyAssignmentQuboMilp,
  type AssignmentQuboMilpArtifact,
} from '../src/research/assignment-qubo-milp-evidence.js';

const script = fileURLToPath(new URL('./assignment-qubo-milp.py', import.meta.url));
let state = 0x7819aa;
function rng(n: number): number {
  state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
  return state % n;
}
function build(m: number, n: number): AssignmentProblem {
  const p: AssignmentProblem = {
    taskIds: Array.from({ length: m }, (_, i) => 't' + i),
    agentIds: Array.from({ length: n }, (_, i) => 'a' + i),
    weights: Array.from({ length: m }, () => Array.from({ length: n }, () => rng(11) - 5)),
    ineligible: Array.from({ length: m }, (_, i) =>
      Array.from({ length: n }, (_, j) => i !== j && rng(5) === 0),
    ),
    couplings: new Map(),
    penaltyOneHot: 0,
    penaltyCapacity: 0,
  };
  for (let i = 0; i < m * n; i++)
    for (let j = i + 1; j < m * n; j++)
      if (rng(5) === 0) {
        const c = rng(7) - 3;
        if (c !== 0) p.couplings.set(couplingKey(i, j, m * n), c);
      }
  return p;
}
let cases = 0,
  hardFeasibleSoftOptima = 0,
  weakInvalidOptima = 0,
  qaoaFeasible = 0,
  strongFeasible = 0;
const rows = [];
for (let trial = 0; trial < 12; trial++) {
  const m = 1 + (trial % 3),
    n = m + 1;
  const base = build(m, n);
  const baseDigest = prepareAssignmentQuboMilp(base).assignmentDigest;
  const penalties = defaultPenalties(base);
  for (const strong of [true, false]) {
    const p: AssignmentProblem = {
      ...base,
      penaltyOneHot: strong ? penalties.oneHot : 0,
      penaltyCapacity: strong ? penalties.capacity : 0,
    };
    const model = prepareAssignmentQuboMilp(p);
    const run = spawnSync(process.env.PYTHON ?? 'python', [script], {
      input: JSON.stringify({ model, timeLimitSeconds: 10 }),
      encoding: 'utf8',
      timeout: 30000,
    });
    if (run.error || run.status !== 0)
      throw new Error(`Optional SciPy MILP failed: ${run.error?.message ?? run.stderr}`);
    const artifact = JSON.parse(run.stdout) as AssignmentQuboMilpArtifact;
    const report = verifyAssignmentQuboMilp(p, artifact);
    if (!report.independentlyProvenOptimal)
      throw new Error('Independent bounded exact QUBO verification failed');
    if (strong && report.exactSoftOptimumInfeasibleCount !== 0)
      throw new Error('Strong-penalty fixture has infeasible soft optimum');
    if (report.hardConstraintFeasible) hardFeasibleSoftOptima++;
    if (strong && report.hardConstraintFeasible) strongFeasible++;
    if (!strong && !report.hardConstraintFeasible) weakInvalidOptima++;
    const start = performance.now();
    const candidate = qaoaSolve(p, {
      layers: 1,
      shots: 128,
      seed: trial + 1,
      select: 'shots-best',
      objectiveModel: 'hardware-qubo',
      maxOptimizationEvaluations: 256,
    });
    const qaoaWallMs = performance.now() - start;
    const valid = isValidAssignment(p, candidate.assignment);
    let qaoaSoftGapNumerator: string | null = null,
      qaoaHardGapNumerator: string | null = null;
    if (valid) {
      qaoaFeasible++;
      const bits = new Array<number>(model.nVariables).fill(0);
      candidate.assignment.forEach((a, i) => {
        bits[i * n + a] = 1;
      });
      const witness = evaluateAssignmentQuboBits(p, bits);
      const e = BigInt(witness.exactObjectiveNumerator);
      qaoaSoftGapNumerator = (e - BigInt(report.exactSoftOptimumNumerator!)).toString();
      qaoaHardGapNumerator =
        report.exactBestHardFeasibleEnergyNumerator === null
          ? null
          : (e - BigInt(report.exactBestHardFeasibleEnergyNumerator)).toString();
    }
    cases++;
    rows.push({
      strong,
      trial,
      baseDigest,
      seed: trial + 1,
      shots: 128,
      layers: 1,
      maxOptimizationEvaluations: 256,
      m,
      n,
      modelDigest: model.problemDigest,
      solver: artifact.solver,
      solverVersion: artifact.solverVersion,
      milpWallMs: report.wallClockMs,
      independentlyProvenOptimal: report.independentlyProvenOptimal,
      hardFeasibleSoftOptimum: report.hardConstraintFeasible,
      exactPenaltySeparationNumerator: report.exactPenaltySeparationNumerator,
      exactInfeasibleMinusFeasibleGapNumerator: report.exactInfeasibleMinusFeasibleGapNumerator,
      exactSoftOptimumFeasibleCount: report.exactSoftOptimumFeasibleCount,
      exactSoftOptimumInfeasibleCount: report.exactSoftOptimumInfeasibleCount,
      qaoaObjectiveModel: candidate.objectiveModel,
      qaoaHardFeasible: valid,
      qaoaWallMs,
      qaoaEvaluations: candidate.evaluations,
      qaoaSoftGapNumerator,
      qaoaHardGapNumerator,
    });
  }
}
console.log(
  JSON.stringify(
    {
      cases,
      pairedBaseInstances: 12,
      hardFeasibleSoftOptima,
      strongFeasible,
      weakInvalidOptima,
      qaoaFeasible,
      scope:
        'paired seeded synthetic assignment models; only penalties vary within pairs; QAOA local state-vector simulator vs actual SciPy/HiGHS; no equal-runtime or hardware claim',
      quantumAdvantageClaimAllowed: false,
      rows,
    },
    null,
    2,
  ),
);
