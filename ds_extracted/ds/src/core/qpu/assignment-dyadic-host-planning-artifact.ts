import { createHash } from 'node:crypto';
import {
  decodeCouplingKey,
  isValidAssignment,
  type AssignmentProblem,
} from '../quantum-optimizer.js';
import { prepareAssignmentQuboMilp } from '../../research/assignment-qubo-milp-evidence.js';
import type { LexicographicQuboCriterion } from '../../research/lexicographic-qubo-calibration.js';
import type { DyadicLexicographicQuboRequest } from '../../research/dyadic-lexicographic-qubo-calibration.js';
import {
  compileDyadicLexicographicHostPlanningArtifact,
  type DyadicLexicographicHostPlanningArtifactRequest,
} from './dyadic-lexicographic-host-planning-artifact.js';
import { verifyDyadicLexicographicHostPlanningArtifact } from './dyadic-lexicographic-host-planning-artifact-replay.js';
export interface AssignmentDyadicHostPlanningArtifactRequest {
  readonly problem: AssignmentProblem;
  readonly calibration: Omit<DyadicLexicographicQuboRequest, 'variables' | 'criteria'>;
  readonly maximumHostWork: number;
  readonly maximumEvaluationWork: number;
  readonly maximumEnergyRows: number;
}
/** Bind the opt-in verified dyadic CPU planner to actual assignment welfare,
 * eligibility and unit capacity constraints. No configured penalty mutation,
 * scheduler default change, or QPU backend call. */
export function compileAssignmentDyadicHostPlanningArtifact(
  input: AssignmentDyadicHostPlanningArtifactRequest,
) {
  const r = structuredClone(input),
    problem = r.problem,
    scope = 'verified-dyadic-host-assignment-priority-planning' as const,
    identity = prepareAssignmentQuboMilp({
      ...problem,
      penaltyOneHot: 0,
      penaltyCapacity: 0,
    }).assignmentDigest,
    m = problem.taskIds.length,
    n = problem.agentIds.length,
    N = m * n;
  if (N > 16) throw new RangeError('Dyadic assignment planner bound exceeds sixteen variables');
  const onehot: Array<LexicographicQuboCriterion['couplings'][number]> = [],
    capacity: Array<LexicographicQuboCriterion['couplings'][number]> = [];
  for (let t = 0; t < m; t++)
    for (let a = 0; a < n; a++)
      for (let b = a + 1; b < n; b++) onehot.push({ i: t * n + a, j: t * n + b, coefficient: 2 });
  for (let a = 0; a < n; a++)
    for (let t = 0; t < m; t++)
      for (let b = t + 1; b < m; b++) capacity.push({ i: t * n + a, j: b * n + a, coefficient: 1 });
  const criteria: LexicographicQuboCriterion[] = [
      {
        id: 'onehot-and-eligibility',
        constant: m,
        linear: problem.ineligible.flat().map((x) => (x ? 1 : -1)),
        couplings: onehot,
      },
      {
        id: 'unit-agent-capacity',
        constant: 0,
        linear: Array<number>(N).fill(0),
        couplings: capacity,
      },
      {
        id: 'negative-welfare',
        constant: 0,
        linear: problem.weights.flat().map((x) => -x),
        couplings: [...problem.couplings].map(([key, value]) => {
          const { q1, q2 } = decodeCouplingKey(key, N);
          return { i: q1, j: q2, coefficient: -value };
        }),
      },
    ],
    request: DyadicLexicographicHostPlanningArtifactRequest = {
      selection: {
        host: {
          calibration: { ...r.calibration, variables: N, criteria },
          maximumHostWork: r.maximumHostWork,
        },
        maximumEvaluationWork: r.maximumEvaluationWork,
      },
      maximumEnergyRows: r.maximumEnergyRows,
    },
    proof = compileDyadicLexicographicHostPlanningArtifact(request),
    replay = verifyDyadicLexicographicHostPlanningArtifact(request, proof);
  if (!proof.certificate || !replay.certificate)
    return { status: 'assignment-dyadic-host-proof-withheld' as const, scope, certificate: null };
  const c = proof.certificate,
    base =
      c.evaluationSelectionProof.certificate.hostAdmissionProof.certificate.baseProof.certificate,
    feasible =
      base.lexicographicMinimumUnits[0] === '0' && base.lexicographicMinimumUnits[1] === '0',
    bits = Array.from({ length: N }, (_, i) => (base.state >> i) & 1),
    assignment = feasible
      ? Array.from({ length: m }, (_, t) => bits.slice(t * n, (t + 1) * n).indexOf(1))
      : null;
  if (assignment && !isValidAssignment(problem, assignment))
    throw new Error('Independent hard assignment feasibility mismatch');
  const decision = !feasible
      ? ('hard-infeasible' as const)
      : !replay.certificate.plan
        ? ('withhold-host-priority-guarantee' as const)
        : ('admitted-opt-in-classical-host-plan' as const),
    plan = decision === 'admitted-opt-in-classical-host-plan' ? replay.certificate.plan : null,
    digest = createHash('sha256')
      .update(JSON.stringify([identity, request, replay.certificate, decision, assignment, plan]))
      .digest('hex');
  return {
    status: 'compiled-verified-assignment-dyadic-host-planning-artifact' as const,
    scope,
    certificate: {
      artifactDigest: digest,
      assignmentDigest: identity,
      hostRequest: request,
      hostProof: proof,
      independentHostReplay: replay,
      decision,
      assignment,
      plan,
      exactNegativeWelfareUnits: base.lexicographicMinimumUnits[2]!,
      originalConfiguredPenaltiesRetained: true as const,
      schedulerDefaultEvaluatorChanged: false as const,
      hardwareExecuted: false as const,
    },
  };
}
