import {
  decodeAssignment,
  isValidAssignment,
  type AssignmentProblem,
} from '../core/quantum-optimizer.js';
import { exactQpuWelfareModel } from '../core/qpu/exact-assignment-welfare.js';
import {
  compareAssignmentPenaltyAblation,
  type AssignmentPenaltyAblationRequest,
} from './assignment-penalty-ablation.js';
import {
  optimizeAssignmentQaoaBudgeted,
  replayBudgetedFinalHistogram,
  type BudgetedAssignmentQaoaRequest,
  type BudgetedAssignmentQaoaReport,
} from './budgeted-assignment-qaoa.js';
export interface AssignmentPenaltySimulatorAblationRequest {
  readonly calibration: AssignmentPenaltyAblationRequest;
  readonly experiment: BudgetedAssignmentQaoaRequest;
  readonly maxTotalSimulatorWork: number;
}
const int = (v: number, lo: number, hi: number) => Number.isSafeInteger(v) && v >= lo && v <= hi;
/** Matched finite-shot classical simulation for the same hard assignment
 * objective and penalty variants (arXiv:2612.46761v1). Each distinct model
 * uses the same optimizer budget, seed and initial-angle convention.
 * Training energies are not compared across normalizations: only fresh
 * final raw feasible/optimal shots and exact same hard welfare are.
 */
export async function simulateAssignmentPenaltyAblation(
  problem: AssignmentProblem,
  r: AssignmentPenaltySimulatorAblationRequest,
) {
  const ablation = compareAssignmentPenaltyAblation(problem, r.calibration),
    q = r.experiment;
  if (ablation.status !== 'compared') return { status: ablation.status, ablation, experiments: [] };
  const n = problem.taskIds.length * problem.agentIds.length,
    dim = 2 ** n;
  if (
    !int(n, 1, 14) ||
    !int(q.layers, 1, 16) ||
    !int(q.maxEvaluations, 1, 1_000_000) ||
    !int(q.maxShots, 1, 1_000_000) ||
    !int(r.maxTotalSimulatorWork, 1, 100_000_000)
  )
    throw new RangeError('Invalid matched simulator ablation budget');
  const distinct = ablation.arms.filter(
    (a) => a.status === 'evaluated' && a.sameCompiledModelAs === null,
  );
  const trainingUpper =
    (q.maxEvaluations + 1) * dim * q.layers * (n + 1) +
    q.maxShots * dim +
    dim * (2 * n + 2 * problem.couplings.size + 1);
  const replayUpper =
    dim * q.layers * (n + 1) + dim * q.maxShots + dim * (n + problem.couplings.size + 1);
  if (
    trainingUpper > (q.maxSimulatorWork ?? 20_000_000) ||
    trainingUpper > 20_000_000 ||
    replayUpper > 20_000_000 ||
    (trainingUpper + replayUpper) * distinct.length > r.maxTotalSimulatorWork
  )
    return { status: 'simulator-work-budget-unavailable' as const, ablation, experiments: [] };
  const hard = exactQpuWelfareModel(problem),
    best = BigInt(ablation.hardBestWelfareNumerator!);
  const experiments: Array<{
    arm: string;
    modelDigest: string;
    status: string;
    report: BudgetedAssignmentQaoaReport;
    hardOptimalShots: number | null;
    finalHistogramReplayed: boolean;
  }> = [];
  for (const arm of distinct) {
    if (arm.penaltyOneHot === null || arm.penaltyCapacity === null || arm.modelDigest === null)
      throw new Error('Missing evaluated penalty arm');
    const variant = {
      ...structuredClone(problem),
      penaltyOneHot: arm.penaltyOneHot,
      penaltyCapacity: arm.penaltyCapacity,
    };
    const report = await optimizeAssignmentQaoaBudgeted(variant, {
      ...q,
      ...(q.initialAngles === undefined ? {} : { initialAngles: [...q.initialAngles] }),
    });
    if (!report.finalValidationComplete || report.optimizer.status !== 'complete') {
      experiments.push({
        arm: arm.name,
        modelDigest: arm.modelDigest,
        status: 'incomplete-simulation',
        report,
        hardOptimalShots: null,
        finalHistogramReplayed: false,
      });
      if (q.signal?.aborted) break;
      continue;
    }
    if (report.enumeratedHardFeasibleWelfare?.numerator !== best.toString())
      throw new Error('Same-instance simulated hard objective optimum mismatch');
    const replay = replayBudgetedFinalHistogram(
      variant,
      report.circuitProvenance,
      report.angles,
      report.optimizer.records,
    );
    if (JSON.stringify(replay) !== JSON.stringify(report.observedFinalHistogram))
      throw new Error('Simulated held-out histogram replay mismatch');
    let feasible = 0,
      optimal = 0,
      total = 0;
    for (const row of replay) {
      let bits = 0;
      for (let i = 0; i < n; i++) if (row.bits[i] === '1') bits |= 1 << i;
      total += row.count;
      const assignment = decodeAssignment(bits, problem.taskIds.length, problem.agentIds.length);
      if (!isValidAssignment(problem, assignment)) continue;
      feasible += row.count;
      if (hard.score(assignment) === best) optimal += row.count;
    }
    if (total !== report.observedFinalShots || feasible !== report.observedFeasibleShots)
      throw new Error('Same-instance held-out raw population mismatch');
    experiments.push({
      arm: arm.name,
      modelDigest: arm.modelDigest,
      status: 'complete',
      report,
      hardOptimalShots: optimal,
      finalHistogramReplayed: true,
    });
  }
  return {
    status:
      experiments.length === distinct.length && experiments.every((e) => e.status === 'complete')
        ? ('compared' as const)
        : ('partial' as const),
    ablation,
    experiments,
    declaredSimulatorWorkUpper: (trainingUpper + replayUpper) * distinct.length,
    scope:
      'matched-seed-classical-statevector-simulator-not-independent-hardware-or-quantum-advantage' as const,
  };
}
