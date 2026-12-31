import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import {
  compileDistributedBellDemandPlanningArtifact,
  type DistributedBellDemandPlanningArtifactRequest,
} from '../core/qpu/distributed-bell-demand-planning-artifact.js';
import { verifyDistributedBellDemandPlanningArtifact } from '../core/qpu/distributed-bell-demand-planning-artifact-replay.js';
export interface DistributedBellFiniteScenarioAdmissionRequest {
  readonly scenarios: ReadonlyArray<{
    readonly id: string;
    readonly probability: { readonly numerator: string; readonly denominator: string };
    readonly model: DistributedBellDemandPlanningArtifactRequest['model'];
  }>;
  readonly caps: Omit<DistributedBellDemandPlanningArtifactRequest, 'model'>;
  readonly minimumAdmissionProbability: {
    readonly numerator: string;
    readonly denominator: string;
  };
  readonly maximumScenarios: number;
  readonly maxRationalBits: number;
}
/** Weighted finite declared trace scenarios. Independently verified admission
 * contributes lower-bound mass, verified rejection excludes upper mass,
 * unresolved proof is not silently counted as success or mathematical failure. */
export function certifyDistributedBellFiniteScenarioAdmission(
  input: DistributedBellFiniteScenarioAdmissionRequest,
) {
  const r = structuredClone(input),
    scope = 'finite-declared-distributed-Bell-trace-admission-probability-bracket' as const,
    safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b;
  if (
    !safe(r.maximumScenarios, 1, 64) ||
    !safe(r.scenarios.length, 1, 64) ||
    new Set(r.scenarios.map((s) => s.id)).size !== r.scenarios.length ||
    r.scenarios.some((s) => !s.id)
  )
    throw new RangeError('Invalid finite Bell scenario menu');
  if (r.scenarios.length > r.maximumScenarios)
    return { status: 'Bell-finite-scenario-cap-withheld' as const, scope, certificate: null };
  const model = r.scenarios[0]!.model,
    context = JSON.stringify([
      model.timing.gates,
      model.minimumConsumedPairFidelity,
      model.maximumIntegerBits,
    ]);
  if (
    r.scenarios.some(
      (x) =>
        JSON.stringify([
          x.model.timing.gates,
          x.model.minimumConsumedPairFidelity,
          x.model.maximumIntegerBits,
        ]) !== context,
    )
  )
    return {
      status: 'Bell-finite-scenario-incomparable-context-withheld' as const,
      scope,
      certificate: null,
    };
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
    throw new RangeError('Invalid Bell finite scenario probability distribution');
  let admitted = zero,
    rejected = zero,
    unresolved = zero;
  const rows = [];
  try {
    for (const [i, s] of r.scenarios.entries()) {
      const req = { ...r.caps, model: s.model },
        proof = compileDistributedBellDemandPlanningArtifact(req),
        replay = verifyDistributedBellDemandPlanningArtifact(req, proof),
        classification = !replay.certificate
          ? ('unresolved-proof' as const)
          : replay.certificate.admitted
            ? ('admitted' as const)
            : ('verified-rejected' as const);
      if (classification === 'admitted') admitted = A.add(admitted, weights[i]!);
      else if (classification === 'verified-rejected') rejected = A.add(rejected, weights[i]!);
      else unresolved = A.add(unresolved, weights[i]!);
      rows.push({ id: s.id, proof, replay, classification });
    }
    const upper = A.add(admitted, unresolved),
      decision =
        cmp(admitted, target) >= 0n
          ? ('target-established' as const)
          : cmp(upper, target) < 0n
            ? ('target-excluded-in-declared-menu' as const)
            : ('target-unresolved' as const);
    return {
      status: 'certified-Bell-finite-scenario-admission-bracket' as const,
      scope,
      certificate: {
        rows,
        admittedProbability: serializeSignedRational(admitted),
        verifiedRejectedProbability: serializeSignedRational(rejected),
        unresolvedProbability: serializeSignedRational(unresolved),
        admissionProbabilityLower: serializeSignedRational(admitted),
        admissionProbabilityUpper: serializeSignedRational(upper),
        decision,
        allScenarioProofsResolved: rows.every((x) => x.classification !== 'unresolved-proof'),
        physicalProbabilityAuthenticated: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'Bell-finite-scenario-integer-budget-withheld' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
