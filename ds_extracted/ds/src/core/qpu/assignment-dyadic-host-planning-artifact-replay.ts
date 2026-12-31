import { createHash } from 'node:crypto';
import { decodeCouplingKey, isValidAssignment } from '../quantum-optimizer.js';
import { prepareAssignmentQuboMilp } from '../../research/assignment-qubo-milp-evidence.js';
import type { LexicographicQuboCriterion } from '../../research/lexicographic-qubo-calibration.js';
import { verifyDyadicLexicographicHostPlanningArtifact } from './dyadic-lexicographic-host-planning-artifact-replay.js';
import type {
  AssignmentDyadicHostPlanningArtifactRequest,
  compileAssignmentDyadicHostPlanningArtifact,
} from './assignment-dyadic-host-planning-artifact.js';
export type AssignmentDyadicHostPlanningArtifactReport = ReturnType<
  typeof compileAssignmentDyadicHostPlanningArtifact
>;
/** Independently construct assignment criteria from index relationships and
 * rebind the exact verified host model, assignment and welfare to the digest. */
export function verifyAssignmentDyadicHostPlanningArtifact(
  input: AssignmentDyadicHostPlanningArtifactRequest,
  claimed: AssignmentDyadicHostPlanningArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    problem = r.problem,
    m = problem.taskIds.length,
    n = problem.agentIds.length,
    N = m * n,
    digest = prepareAssignmentQuboMilp({
      ...problem,
      penaltyOneHot: 0,
      penaltyCapacity: 0,
    }).assignmentDigest;
  if (N > 16) throw new RangeError('Assignment dyadic replay exceeds sixteen variables');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    onehot: Array<LexicographicQuboCriterion['couplings'][number]> = [],
    capacity: Array<LexicographicQuboCriterion['couplings'][number]> = [];
  for (let i = 0; i < N; i++)
    for (let j = i + 1; j < N; j++)
      if (Math.floor(i / n) === Math.floor(j / n)) onehot.push({ i, j, coefficient: 2 });
  for (let a = 0; a < n; a++)
    for (let i = a; i < N; i += n)
      for (let j = i + n; j < N; j += n) capacity.push({ i, j, coefficient: 1 });
  const criteria: LexicographicQuboCriterion[] = [
      {
        id: 'onehot-and-eligibility',
        constant: m,
        linear: Array.from({ length: N }, (_, i) =>
          problem.ineligible[Math.floor(i / n)]![i % n] ? 1 : -1,
        ),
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
        linear: Array.from({ length: N }, (_, i) => -problem.weights[Math.floor(i / n)]![i % n]!),
        couplings: Array.from(problem.couplings, ([key, value]) => {
          const { q1, q2 } = decodeCouplingKey(key, N);
          return { i: q1, j: q2, coefficient: -value };
        }),
      },
    ],
    request = {
      selection: {
        host: {
          calibration: { ...r.calibration, variables: N, criteria },
          maximumHostWork: r.maximumHostWork,
        },
        maximumEvaluationWork: r.maximumEvaluationWork,
      },
      maximumEnergyRows: r.maximumEnergyRows,
    },
    v = verifyDyadicLexicographicHostPlanningArtifact(request, c.hostProof),
    host = c.hostProof.certificate;
  if (
    !v.certificate ||
    Object.is(host, null) ||
    JSON.stringify([request, v, digest]) !==
      JSON.stringify([c.hostRequest, c.independentHostReplay, c.assignmentDigest])
  )
    return mismatch('assignment-bound host criteria or identity differs');
  const base =
      host.evaluationSelectionProof.certificate.hostAdmissionProof.certificate.baseProof
        .certificate,
    feasible =
      base.lexicographicMinimumUnits[0] === '0' && base.lexicographicMinimumUnits[1] === '0',
    assignment = feasible
      ? Array.from(
          { length: m },
          (_, t) =>
            Array.from({ length: n }, (_, a) => a).find(
              (a) => (base.state & (1 << (t * n + a))) !== 0,
            ) ?? -1,
        )
      : null;
  if (assignment && !isValidAssignment(problem, assignment))
    return mismatch('optimal state is not a hard-feasible assignment');
  const decision = !feasible
      ? 'hard-infeasible'
      : !v.certificate.plan
        ? 'withhold-host-priority-guarantee'
        : 'admitted-opt-in-classical-host-plan',
    plan = decision === 'admitted-opt-in-classical-host-plan' ? v.certificate.plan : null,
    artifactDigest = createHash('sha256')
      .update(JSON.stringify([digest, request, v.certificate, decision, assignment, plan]))
      .digest('hex');
  if (
    JSON.stringify([
      p.status,
      p.scope,
      c.artifactDigest,
      c.decision,
      c.assignment,
      c.plan,
      c.exactNegativeWelfareUnits,
      c.originalConfiguredPenaltiesRetained,
      c.schedulerDefaultEvaluatorChanged,
      c.hardwareExecuted,
    ]) !==
    JSON.stringify([
      'compiled-verified-assignment-dyadic-host-planning-artifact',
      'verified-dyadic-host-assignment-priority-planning',
      artifactDigest,
      decision,
      assignment,
      plan,
      base.lexicographicMinimumUnits[2]!,
      true,
      false,
      false,
    ])
  )
    return mismatch('assignment plan, exact welfare or scope differs');
  return {
    status: 'verified-assignment-dyadic-host-planning-artifact' as const,
    certificate: { artifactDigest, decision, assignment, hardwareExecuted: false as const },
  };
}
