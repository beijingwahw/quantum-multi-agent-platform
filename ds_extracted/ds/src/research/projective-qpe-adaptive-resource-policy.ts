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
export interface ProjectiveQpeAdaptiveResourcePolicyRequest {
  readonly fixedPlanMenu: ProjectiveQpeDeadlineFilterOptimizationRequest;
  /** Hard cumulative pathwise qubit-ticks, not an expected-volume cap. */
  readonly maximumQubitTicks: number;
  readonly maximumPeakPhysicalQubits?: number;
  readonly maximumPolicyStates: number;
  readonly maximumPolicyWork: number;
}
/** Exact finite IID restart policy on attempts, time and remaining
 * pathwise resource. Starting an action is permitted only if every
 * positive-probability full-attempt outcome fits the remaining volume.
 * Deadline is a qualification cutoff, not a physical cancellation claim. */
export function certifyProjectiveQpeAdaptiveResourcePolicy(
  input: ProjectiveQpeAdaptiveResourcePolicyRequest,
) {
  const r = structuredClone(input),
    d = r.fixedPlanMenu.deadline,
    l = d.ledger,
    scope = 'exact-finite-IID-projective-QPE-pathwise-resource-restart-policy' as const;
  const safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b;
  if (
    !safe(r.maximumQubitTicks, 0, 100000) ||
    !safe(r.maximumPolicyStates, 1, 1000000) ||
    !safe(r.maximumPolicyWork, 1, 100000000) ||
    (r.maximumPeakPhysicalQubits !== undefined &&
      !safe(r.maximumPeakPhysicalQubits, 1, Number.MAX_SAFE_INTEGER))
  )
    throw new RangeError('Invalid cumulative QPE resource policy caps');
  const proof = optimizeProjectiveQpeDeadlineFilters(r.fixedPlanMenu),
    replay = verifyProjectiveQpeDeadlineFilterOptimization(r.fixedPlanMenu, proof);
  if (!proof.certificate || !replay.certificate)
    return {
      status: 'projective-QPE-resource-menu-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const eligible = proof.certificate.rows.flatMap((row, index) =>
    r.maximumPeakPhysicalQubits === undefined ||
    row.proof.certificate.ledger.projected.peakPhysicalQubits <= r.maximumPeakPhysicalQubits
      ? [{ row, index }]
      : [],
  );
  const states =
      BigInt(d.maximumAttempts) * BigInt(d.deadlineTicks + 1) * BigInt(r.maximumQubitTicks + 1),
    perState = eligible.reduce(
      (sum, x) => sum + BigInt(x.row.proof.certificate.attemptFailures.length + 1),
      1n,
    );
  if (
    states > BigInt(r.maximumPolicyStates) ||
    states * perState + BigInt(proof.certificate.rows.length) > BigInt(r.maximumPolicyWork)
  )
    return {
      status: 'projective-QPE-resource-policy-work-withheld' as const,
      scope,
      certificate: null,
    };
  const A = boundedComplexRational(l.maxRationalBits),
    zero = A.f(0n),
    f = (x: { numerator: string; denominator: string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    cmp = (x: SignedRational, y: SignedRational) => x.n * y.d - y.n * x.d;
  const vol = (x: { ticks: number; physicalQubits: number }) =>
    BigInt(x.ticks) * BigInt(x.physicalQubits);
  const width = r.maximumQubitTicks + 1,
    grid = (d.deadlineTicks + 1) * width;
  try {
    const actions = eligible.map(({ row, index }) => {
      const c = row.proof.certificate,
        prefix: bigint[] = [];
      let volume = vol(l.preparation);
      for (const i of row.order) {
        volume += vol(l.filters[i]!.resources);
        prefix.push(volume);
      }
      volume += vol(l.phaseEstimation);
      prefix.push(volume);
      if (prefix.length !== c.attemptFailures.length)
        throw new Error('Original deadline failure resource population differs');
      const q = f(c.attemptQualifiedProbability),
        failures = c.attemptFailures.map((x, i) => ({
          ticks: x.ticks,
          p: f(x.probability),
          volume: prefix[i]!,
        }));
      const maxVolume = [
        ...(q.n > 0n ? [volume] : []),
        ...failures.filter((x) => x.p.n > 0n).map((x) => x.volume),
      ].reduce((a, b) => (a > b ? a : b), 0n);
      return { index, q, ticks: c.attemptQualifiedTicks, volume, failures, maxVolume };
    });
    let previous = Array<SignedRational>(grid).fill(zero);
    const table = [];
    const at = (t: number, v: number) => t * width + v;
    for (let attempt = 1; attempt <= d.maximumAttempts; attempt++) {
      const values: SignedRational[] = [],
        choices: Array<number | null> = [];
      for (let t = 0; t <= d.deadlineTicks; t++)
        for (let v = 0; v <= r.maximumQubitTicks; v++) {
          let best = zero,
            choice: number | null = null;
          for (const action of actions) {
            if (action.maxVolume > BigInt(v)) continue;
            let score = action.ticks <= t && action.volume <= BigInt(v) ? action.q : zero;
            for (const x of action.failures)
              if (x.p.n > 0n && x.ticks <= t && x.volume <= BigInt(v))
                score = A.add(score, A.mul(x.p, previous[at(t - x.ticks, v - Number(x.volume))]!));
            if (cmp(score, best) > 0n) {
              best = score;
              choice = action.index;
            }
          }
          values.push(best);
          choices.push(choice);
        }
      table.push({
        remainingAttempts: attempt,
        values: values.map(serializeSignedRational),
        selectedPlanIndices: choices,
      });
      previous = values;
    }
    const success = previous[at(d.deadlineTicks, r.maximumQubitTicks)]!,
      target = f(d.minimumJointSuccess);
    return {
      status: 'certified-projective-QPE-pathwise-resource-restart-policy' as const,
      scope,
      certificate: {
        fixedPlanProof: proof,
        independentFixedPlanReplay: replay,
        eligiblePlanIndices: eligible.map((x) => x.index),
        actionMaximumQubitTicks: actions.map((x) => ({
          planIndex: x.index,
          maximumQubitTicks: String(x.maxVolume),
        })),
        table,
        maximumJointSuccess: serializeSignedRational(success),
        minimumJointSuccessEstablished: cmp(success, target) >= 0n,
        independentStationaryRestartsRequired: true as const,
        hardPathwiseQubitTickCapEstablished: true as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    if (error instanceof RangeError && error.message.includes('integer budget exceeded'))
      return {
        status: 'projective-QPE-resource-integer-budget-withheld' as const,
        scope,
        certificate: null,
      };
    throw error;
  }
}
