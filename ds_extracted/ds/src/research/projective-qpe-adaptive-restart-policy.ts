import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import {
  optimizeProjectiveQpeDeadlineFilters,
  type ProjectiveQpeDeadlineFilterOptimizationRequest,
} from './projective-qpe-deadline-filter-optimization.js';
import { verifyProjectiveQpeDeadlineFilterOptimization } from './projective-qpe-deadline-filter-optimization-replay.js';
export interface ProjectiveQpeAdaptiveRestartPolicyRequest {
  readonly fixedPlanMenu: ProjectiveQpeDeadlineFilterOptimizationRequest;
  readonly maximumPolicyWork: number;
  readonly maximumPolicyStates: number;
  /** Optional cap on every declared reached action resource. */
  readonly maximumPeakPhysicalQubits?: number;
}
/** Exact finite-horizon Bellman policy selecting a declared filter order at
 * each fresh IID attempt based only on remaining time/attempt count.
 * The complete fixed-plan population is independently verified first. */
export function certifyProjectiveQpeAdaptiveRestartPolicy(
  input: ProjectiveQpeAdaptiveRestartPolicyRequest,
) {
  const r = structuredClone(input),
    d = r.fixedPlanMenu.deadline,
    scope = 'exact-finite-IID-projective-QPE-adaptive-restart-policy' as const,
    safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b;
  if (
    !safe(r.maximumPolicyWork, 1, 100000000) ||
    !safe(r.maximumPolicyStates, 1, 1000000) ||
    (r.maximumPeakPhysicalQubits !== undefined &&
      !safe(r.maximumPeakPhysicalQubits, 1, Number.MAX_SAFE_INTEGER))
  )
    throw new RangeError('Invalid QPE adaptive policy caps');
  const proof = optimizeProjectiveQpeDeadlineFilters(r.fixedPlanMenu),
    replay = verifyProjectiveQpeDeadlineFilterOptimization(r.fixedPlanMenu, proof);
  if (!proof.certificate || !replay.certificate)
    return {
      status: 'projective-QPE-adaptive-menu-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const rows = proof.certificate.rows,
    eligible = rows.flatMap((row, index) =>
      r.maximumPeakPhysicalQubits === undefined ||
      row.proof.certificate.ledger.projected.peakPhysicalQubits <= r.maximumPeakPhysicalQubits
        ? [{ row, index }]
        : [],
    ),
    states = BigInt(d.maximumAttempts) * BigInt(d.deadlineTicks + 1),
    perState = eligible.reduce(
      (sum, x) => sum + BigInt(x.row.proof.certificate.attemptFailures.length + 1),
      0n,
    ),
    capScan = r.maximumPeakPhysicalQubits === undefined ? 0n : BigInt(rows.length);
  if (eligible.length === 0)
    return {
      status: 'projective-QPE-adaptive-no-peak-admissible-plan' as const,
      scope,
      certificate: null,
    };
  if (
    states > BigInt(r.maximumPolicyStates) ||
    states * perState + capScan > BigInt(r.maximumPolicyWork)
  )
    return {
      status: 'projective-QPE-adaptive-policy-work-withheld' as const,
      scope,
      certificate: null,
    };
  const A = boundedComplexRational(d.ledger.maxRationalBits),
    zero = A.f(0n),
    parse = (x: { numerator: string; denominator: string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    cmp = (x: SignedRational, y: SignedRational) => x.n * y.d - y.n * x.d;
  try {
    const menus = eligible.map((x) => {
      const c = x.row.proof.certificate;
      return {
        index: x.index,
        ticks: c.attemptQualifiedTicks,
        q: parse(c.attemptQualifiedProbability),
        failures: c.attemptFailures.map((y) => ({ ticks: y.ticks, p: parse(y.probability) })),
      };
    });
    let previous = Array<SignedRational>(d.deadlineTicks + 1).fill(zero);
    const table = [];
    for (let a = 1; a <= d.maximumAttempts; a++) {
      const values: SignedRational[] = [],
        decisions: number[] = [];
      for (let t = 0; t <= d.deadlineTicks; t++) {
        let best = zero,
          selected = menus[0]!.index;
        for (const m of menus) {
          const q = m.failures.reduce(
            (s, x) => (x.ticks <= t ? A.add(s, A.mul(x.p, previous[t - x.ticks]!)) : s),
            m.ticks <= t ? m.q : zero,
          );
          if (cmp(q, best) > 0n) {
            best = q;
            selected = m.index;
          }
        }
        values.push(best);
        decisions.push(selected);
      }
      table.push({
        remainingAttempts: a,
        values: values.map(serializeSignedRational),
        selectedPlanIndices: decisions,
      });
      previous = values;
    }
    const success = previous[d.deadlineTicks]!,
      fixed = eligible
        .map((x) => parse(x.row.proof.certificate.successWithinDeadline))
        .reduce((a, b) => (cmp(a, b) >= 0n ? a : b)),
      target = parse(d.minimumJointSuccess);
    if (cmp(success, fixed) < 0n)
      throw new Error('Adaptive policy cannot underperform complete fixed-plan optimum');
    return {
      status: 'certified-optimal-projective-QPE-adaptive-restart-policy' as const,
      scope,
      certificate: {
        fixedPlanProof: proof,
        independentFixedPlanReplay: replay,
        eligiblePlanIndices: eligible.map((x) => x.index),
        table,
        maximumJointSuccess: serializeSignedRational(success),
        bestFixedPlanSuccess: serializeSignedRational(fixed),
        minimumJointSuccessEstablished: cmp(success, target) >= 0n,
        strictAdaptiveImprovementEstablished: cmp(success, fixed) > 0n,
        completeDeclaredStateDependentPolicyOptimalityEstablished: true as const,
        independentStationaryRestartsRequired: true as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'projective-QPE-adaptive-integer-budget-withheld' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
