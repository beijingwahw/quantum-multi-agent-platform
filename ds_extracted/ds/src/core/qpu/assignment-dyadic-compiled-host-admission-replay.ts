import { decodeCouplingKey, toAssignmentQubo } from '../quantum-optimizer.js';
import { exactBinary64Units } from '../../utils/exact-binary64.js';
import { verifyAssignmentDyadicHostPlanningArtifact } from './assignment-dyadic-host-planning-artifact-replay.js';
import { evaluateDyadicHostQubo } from './dyadic-lexicographic-host-planning-artifact.js';
import type {
  AssignmentDyadicCompiledHostAdmissionRequest,
  certifyAssignmentDyadicCompiledHostAdmission,
} from './assignment-dyadic-compiled-host-admission.js';
export type AssignmentDyadicCompiledHostAdmissionReport = ReturnType<
  typeof certifyAssignmentDyadicCompiledHostAdmission
>;
/** Recompile the chosen actual assignment penalties, independently classify
 * hard bits via row/agent counts and compare every actual model energy. */
export function verifyAssignmentDyadicCompiledHostAdmission(
  input: AssignmentDyadicCompiledHostAdmissionRequest,
  claimed: AssignmentDyadicCompiledHostAdmissionReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    problem = r.planning.problem;
  if (
    !Number.isSafeInteger(r.maximumCompiledWork) ||
    r.maximumCompiledWork < 1 ||
    r.maximumCompiledWork > 100000000
  )
    throw new RangeError('Invalid actual compiled host replay cap');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    v = verifyAssignmentDyadicHostPlanningArtifact(r.planning, c.planningProof),
    planning = c.planningProof.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (
    !v.certificate ||
    Object.is(planning, null) ||
    planning.decision !== 'admitted-opt-in-classical-host-plan' ||
    !planning.plan ||
    JSON.stringify(v) !== JSON.stringify(c.independentPlanningReplay)
  )
    return mismatch('actual assignment planning proof differs');
  const base =
      planning.hostProof.certificate.evaluationSelectionProof.certificate.hostAdmissionProof
        .certificate.baseProof.certificate,
    a = BigInt(base.weights[0]!),
    b = BigInt(base.weights[1]!);
  if (
    a > 1000000000000n ||
    b > 1000000000000n ||
    Number(a) !== c.calibratedPenaltyOneHot ||
    Number(b) !== c.calibratedPenaltyCapacity
  )
    return mismatch('actual compiler penalty range or value differs');
  const compiled = toAssignmentQubo({
      ...problem,
      penaltyOneHot: Number(a),
      penaltyCapacity: Number(b),
    }),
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
  if (
    work > r.maximumCompiledWork ||
    JSON.stringify(q) !== JSON.stringify(c.actualRoundedQubo) ||
    planning.plan.method !== c.evaluationMethod
  )
    return mismatch('actual rounded compiled model or work differs');
  const population: Array<{ feasible: boolean; welfare: bigint; exact: bigint; host: bigint }> = [];
  for (let state = 0; state < S; state++) {
    const bits = Array.from({ length: N }, (_, i) => (state >> i) & 1),
      agent = new Set<number>();
    let feasible = true;
    for (let t = 0; t < m; t++) {
      let count = 0;
      for (let a = 0; a < n; a++)
        if (bits[t * n + a] === 1) {
          count++;
          if (problem.ineligible[t]![a] || agent.has(a)) feasible = false;
          agent.add(a);
        }
      if (count !== 1) feasible = false;
    }
    const welfare =
        problem.weights
          .flat()
          .reduce((s, x, i) => s + BigInt(bits[i]!) * exactBinary64Units(x), 0n) +
        [...problem.couplings].reduce((s, [key, x]) => {
          const { q1, q2 } = decodeCouplingKey(key, N);
          return s + BigInt(bits[q1]! * bits[q2]!) * exactBinary64Units(x);
        }, 0n),
      exact =
        exactBinary64Units(q.constant) +
        q.linear.reduce((s, x, i) => s + BigInt(bits[i]!) * exactBinary64Units(x), 0n) +
        q.couplings.reduce(
          (s, x) => s + BigInt(bits[x.i]! * bits[x.j]!) * exactBinary64Units(x.coefficient),
          0n,
        ),
      host = evaluateDyadicHostQubo(q, bits, planning.plan.method);
    if (host === null) return mismatch('actual selected host evaluator overflow');
    population.push({ feasible, welfare, exact, host: exactBinary64Units(host) });
  }
  const good = population.filter((x) => x.feasible);
  if (!good.length) return mismatch('hard-feasible population missing');
  const best = good.map((x) => x.welfare).reduce((a, b) => (a > b ? a : b)),
    eps = BigInt(base.declaredAdditiveToleranceUnits);
  if (-best !== BigInt(planning.exactNegativeWelfareUnits))
    return mismatch('independent hard optimum differs from assignment planning proof');
  const audit = (which: 'exact' | 'host') => {
    const min = population.map((x) => x[which]).reduce((a, b) => (a < b ? a : b)),
      minGood = good.map((x) => x[which]).reduce((a, b) => (a < b ? a : b)),
      bad = population.filter((x) => !x.feasible).map((x) => x[which]),
      gap = bad.length ? bad.reduce((a, b) => (a < b ? a : b)) - minGood : null;
    return {
      minimumHardInfeasibleMinusFeasibleUnits: gap === null ? null : String(gap),
      everyToleranceResponseHardFeasible: gap === null || gap > eps,
      allGroundStatesHardOptimal: population
        .filter((x) => x[which] === min)
        .every((x) => x.feasible && x.welfare === best),
    };
  };
  const ca = audit('exact'),
    ha = audit('host'),
    admission =
      ca.everyToleranceResponseHardFeasible &&
      ca.allGroundStatesHardOptimal &&
      ha.everyToleranceResponseHardFeasible &&
      ha.allGroundStatesHardOptimal
        ? 'admitted-actual-compiled-host-priorities'
        : 'withhold-actual-compiled-host-priorities';
  if (
    JSON.stringify([
      p.status,
      p.scope,
      c.coefficientAudit,
      c.hostAudit,
      c.exactBestHardWelfareUnits,
      c.admission,
      c.configuredPenaltiesMutated,
      c.hardwareExecuted,
    ]) !==
    JSON.stringify([
      'certified-actual-assignment-dyadic-compiled-host-audit',
      'actual-assignment-rounded-QUBO-dyadic-host-admission',
      ca,
      ha,
      String(best),
      admission,
      false,
      false,
    ])
  )
    return mismatch('actual compiled assignment feasibility, welfare or gap differs');
  return {
    status: 'verified-actual-assignment-dyadic-compiled-host-audit' as const,
    certificate: {
      admission,
      exactBestHardWelfareUnits: String(best),
      hardwareExecuted: false as const,
    },
  };
}
