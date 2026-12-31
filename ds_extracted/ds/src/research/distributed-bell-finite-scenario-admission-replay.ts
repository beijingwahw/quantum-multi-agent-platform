import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import { verifyDistributedBellDemandPlanningArtifact } from '../core/qpu/distributed-bell-demand-planning-artifact-replay.js';
import type {
  DistributedBellFiniteScenarioAdmissionRequest,
  certifyDistributedBellFiniteScenarioAdmission,
} from './distributed-bell-finite-scenario-admission.js';
export type DistributedBellFiniteScenarioAdmissionReport = ReturnType<
  typeof certifyDistributedBellFiniteScenarioAdmission
>;
/** Independently replay each declared scenario and reconstruct the exact
 * admitted/rejected/unresolved probability partition and threshold bracket. */
export function verifyDistributedBellFiniteScenarioAdmission(
  input: DistributedBellFiniteScenarioAdmissionRequest,
  claimed: DistributedBellFiniteScenarioAdmissionReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b;
  if (
    !safe(r.maximumScenarios, 1, 64) ||
    !safe(r.scenarios.length, 1, 64) ||
    new Set(r.scenarios.map((s) => s.id)).size !== r.scenarios.length ||
    r.scenarios.some((s) => !s.id)
  )
    throw new RangeError('Invalid finite Bell scenario replay menu');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    model = r.scenarios[0]!.model,
    context = JSON.stringify([
      model.timing.gates,
      model.minimumConsumedPairFidelity,
      model.maximumIntegerBits,
    ]);
  if (
    r.scenarios.length > r.maximumScenarios ||
    c.rows.length !== r.scenarios.length ||
    r.scenarios.some(
      (x) =>
        JSON.stringify([
          x.model.timing.gates,
          x.model.minimumConsumedPairFidelity,
          x.model.maximumIntegerBits,
        ]) !== context,
    )
  )
    return mismatch('complete matched scenario population differs');
  const A = boundedComplexRational(r.maxRationalBits),
    zero = A.f(0n),
    one = A.f(1n),
    f = (x: { numerator: string; denominator: string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    cmp = (x: SignedRational, y: SignedRational) => x.n * y.d - y.n * x.d,
    target = f(r.minimumAdmissionProbability),
    weights = r.scenarios.map((x) => f(x.probability));
  if (
    target.n < 0n ||
    target.n > target.d ||
    weights.some((x) => x.n < 0n || x.n > x.d) ||
    cmp(weights.reduce(A.add, zero), one) !== 0n
  )
    throw new RangeError('Invalid finite Bell replay probabilities');
  try {
    const classes: Array<'admitted' | 'verified-rejected' | 'unresolved-proof'> = [];
    for (const [i, x] of r.scenarios.entries()) {
      const row = c.rows[i]!,
        v = verifyDistributedBellDemandPlanningArtifact({ ...r.caps, model: x.model }, row.proof),
        classification = v.certificate
          ? v.certificate.admitted
            ? 'admitted'
            : 'verified-rejected'
          : 'unresolved-proof';
      if (
        row.id !== x.id ||
        row.classification !== classification ||
        JSON.stringify(v) !== JSON.stringify(row.replay)
      )
        return mismatch('scenario admission classification differs');
      classes.push(classification);
    }
    const mass = (kind: string) =>
        weights.reduce((sum, x, i) => (classes[i] === kind ? A.add(sum, x) : sum), zero),
      low = mass('admitted'),
      bad = mass('verified-rejected'),
      unresolved = mass('unresolved-proof'),
      high = A.sub(one, bad),
      decision =
        cmp(low, target) >= 0n
          ? 'target-established'
          : cmp(high, target) < 0n
            ? 'target-excluded-in-declared-menu'
            : 'target-unresolved';
    if (
      JSON.stringify([
        p.status,
        p.scope,
        c.admittedProbability,
        c.verifiedRejectedProbability,
        c.unresolvedProbability,
        c.admissionProbabilityLower,
        c.admissionProbabilityUpper,
        c.decision,
        c.allScenarioProofsResolved,
        c.physicalProbabilityAuthenticated,
        c.hardwareExecuted,
      ]) !==
      JSON.stringify([
        'certified-Bell-finite-scenario-admission-bracket',
        'finite-declared-distributed-Bell-trace-admission-probability-bracket',
        serializeSignedRational(low),
        serializeSignedRational(bad),
        serializeSignedRational(unresolved),
        serializeSignedRational(low),
        serializeSignedRational(high),
        decision,
        classes.every((x) => x !== 'unresolved-proof'),
        false,
        false,
      ])
    )
      return mismatch('exact finite scenario probability bracket or scope differs');
    return {
      status: 'verified-Bell-finite-scenario-admission-bracket' as const,
      certificate: {
        admissionProbabilityLower: serializeSignedRational(low),
        admissionProbabilityUpper: serializeSignedRational(high),
        decision,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'Bell-finite-scenario-replay-integer-budget-withheld' as const,
        certificate: null,
      };
    throw e;
  }
}
