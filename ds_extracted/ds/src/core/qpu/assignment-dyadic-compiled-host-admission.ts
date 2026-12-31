import { decodeCouplingKey, isValidAssignment, toAssignmentQubo } from '../quantum-optimizer.js';
import { exactBinary64Units } from '../../utils/exact-binary64.js';
import {
  compileAssignmentDyadicHostPlanningArtifact,
  type AssignmentDyadicHostPlanningArtifactRequest,
} from './assignment-dyadic-host-planning-artifact.js';
import { verifyAssignmentDyadicHostPlanningArtifact } from './assignment-dyadic-host-planning-artifact-replay.js';
import { evaluateDyadicHostQubo } from './dyadic-lexicographic-host-planning-artifact.js';
export interface AssignmentDyadicCompiledHostAdmissionRequest {
  readonly planning: AssignmentDyadicHostPlanningArtifactRequest;
  readonly maximumCompiledWork: number;
}
/** Replay selected finite dyadic integer penalties through the actual
 * assignment QUBO compiler, then audit both rounded polynomial and opt-in
 * classical evaluator response populations against the original hard model. */
export function certifyAssignmentDyadicCompiledHostAdmission(
  input: AssignmentDyadicCompiledHostAdmissionRequest,
) {
  const r = structuredClone(input),
    problem = r.planning.problem,
    scope = 'actual-assignment-rounded-QUBO-dyadic-host-admission' as const;
  if (
    !Number.isSafeInteger(r.maximumCompiledWork) ||
    r.maximumCompiledWork < 1 ||
    r.maximumCompiledWork > 100000000
  )
    throw new RangeError('Invalid actual assignment compiled work cap');
  const proof = compileAssignmentDyadicHostPlanningArtifact(r.planning),
    replay = verifyAssignmentDyadicHostPlanningArtifact(r.planning, proof);
  if (
    !proof.certificate ||
    !replay.certificate ||
    proof.certificate.decision !== 'admitted-opt-in-classical-host-plan' ||
    !proof.certificate.plan
  )
    return {
      status: 'assignment-dyadic-compiled-planning-withheld' as const,
      scope,
      certificate: null,
    };
  const method = proof.certificate.plan.method;
  const c = proof.certificate,
    base =
      c.hostProof.certificate.evaluationSelectionProof.certificate.hostAdmissionProof.certificate
        .baseProof.certificate,
    a = BigInt(base.weights[0]!),
    b = BigInt(base.weights[1]!);
  if (a > 1000000000000n || b > 1000000000000n)
    return {
      status: 'assignment-dyadic-compiled-penalty-range-withheld' as const,
      scope,
      certificate: null,
    };
  const calibrated = {
      ...structuredClone(problem),
      penaltyOneHot: Number(a),
      penaltyCapacity: Number(b),
    },
    compiled = toAssignmentQubo(calibrated),
    N = compiled.nVariables,
    n = problem.agentIds.length,
    m = problem.taskIds.length,
    S = 2 ** N,
    q = {
      constant: compiled.offset,
      linear: compiled.linear,
      couplings: [...compiled.quadratic].map(([key, coefficient]) => {
        const { q1, q2 } = decodeCouplingKey(key, N);
        return { i: q1, j: q2, coefficient };
      }),
    },
    work = S * (2 * (q.linear.length + q.couplings.length + 1) + N + problem.couplings.size + 4);
  if (work > r.maximumCompiledWork)
    return {
      status: 'assignment-dyadic-compiled-work-withheld' as const,
      scope,
      certificate: null,
    };
  const hard: boolean[] = [],
    welfare: bigint[] = [],
    exact: bigint[] = [],
    host: bigint[] = [],
    eps = base.declaredAdditiveToleranceUnits;
  let bestWelfare: bigint | null = null;
  for (let state = 0; state < S; state++) {
    const bits = Array.from({ length: N }, (_, i) => (state >> i) & 1),
      assignment = Array.from({ length: m }, (_, t) => {
        const row = bits.slice(t * n, t * n + n);
        return row.reduce((s, x) => s + x, 0) === 1 ? row.indexOf(1) : -1;
      }),
      valid = isValidAssignment(problem, assignment);
    let w = problem.weights
      .flat()
      .reduce((s, v, i) => s + (bits[i] === 1 ? exactBinary64Units(v) : 0n), 0n);
    for (const [key, v] of problem.couplings) {
      const { q1, q2 } = decodeCouplingKey(key, N);
      if (bits[q1] === 1 && bits[q2] === 1) w += exactBinary64Units(v);
    }
    hard.push(valid);
    welfare.push(w);
    if (valid && (bestWelfare === null || w > bestWelfare)) bestWelfare = w;
    const exactEnergy =
        exactBinary64Units(q.constant) +
        q.linear.reduce((s, v, i) => s + (bits[i] === 1 ? exactBinary64Units(v) : 0n), 0n) +
        q.couplings.reduce(
          (s, e) =>
            s + (bits[e.i] === 1 && bits[e.j] === 1 ? exactBinary64Units(e.coefficient) : 0n),
          0n,
        ),
      hostEnergy = evaluateDyadicHostQubo(q, bits, method);
    if (hostEnergy === null)
      return {
        status: 'assignment-dyadic-compiled-host-overflow-withheld' as const,
        scope,
        certificate: null,
      };
    exact.push(exactEnergy);
    host.push(exactBinary64Units(hostEnergy));
  }
  if (bestWelfare === null) throw new Error('Admitted assignment lacks hard-feasible population');
  const tolerance = BigInt(eps),
    best = bestWelfare;
  const audit = (energies: bigint[]) => {
    const good = energies.filter((_, i) => hard[i]),
      bad = energies.filter((_, i) => !hard[i]),
      minimum = energies.reduce((a, b) => (a < b ? a : b)),
      minGood = good.reduce((a, b) => (a < b ? a : b)),
      gap = bad.length ? bad.reduce((a, b) => (a < b ? a : b)) - minGood : null,
      allGroundStatesHardOptimal = energies.every(
        (e, i) => e !== minimum || (hard[i] === true && welfare[i] === best),
      );
    return {
      minimumHardInfeasibleMinusFeasibleUnits: gap === null ? null : String(gap),
      everyToleranceResponseHardFeasible: gap === null || gap > tolerance,
      allGroundStatesHardOptimal,
    };
  };
  const coefficientAudit = audit(exact),
    hostAudit = audit(host),
    admission =
      coefficientAudit.everyToleranceResponseHardFeasible &&
      coefficientAudit.allGroundStatesHardOptimal &&
      hostAudit.everyToleranceResponseHardFeasible &&
      hostAudit.allGroundStatesHardOptimal;
  return {
    status: 'certified-actual-assignment-dyadic-compiled-host-audit' as const,
    scope,
    certificate: {
      planningProof: proof,
      independentPlanningReplay: replay,
      calibratedPenaltyOneHot: Number(a),
      calibratedPenaltyCapacity: Number(b),
      actualRoundedQubo: q,
      evaluationMethod: method,
      coefficientAudit,
      hostAudit,
      exactBestHardWelfareUnits: String(best),
      admission: admission
        ? ('admitted-actual-compiled-host-priorities' as const)
        : ('withhold-actual-compiled-host-priorities' as const),
      configuredPenaltiesMutated: false as const,
      hardwareExecuted: false as const,
    },
  };
}
