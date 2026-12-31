import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import {
  certifyDistributedBellFiniteScenarioAdmission,
  type DistributedBellFiniteScenarioAdmissionRequest,
} from './distributed-bell-finite-scenario-admission.js';
import { verifyDistributedBellFiniteScenarioAdmission } from './distributed-bell-finite-scenario-admission-replay.js';
export interface DistributedBellScenarioArchitectureSelectionRequest {
  readonly architectures: ReadonlyArray<{
    readonly id: string;
    readonly scenarios: DistributedBellFiniteScenarioAdmissionRequest['scenarios'];
  }>;
  readonly common: Omit<DistributedBellFiniteScenarioAdmissionRequest, 'scenarios'>;
  readonly maximumArchitectures: number;
}
/** Compare matched weighted finite trace scenario populations. A selected
 * architecture is globally non-worse only if its certified lower bound
 * dominates every alternative's upper bound. */
export function certifyDistributedBellScenarioArchitectureSelection(
  input: DistributedBellScenarioArchitectureSelectionRequest,
) {
  const r = structuredClone(input),
    scope = 'matched-finite-declared-Bell-architecture-probability-brackets' as const,
    safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b;
  if (
    !safe(r.architectures.length, 1, 32) ||
    !safe(r.maximumArchitectures, 1, 32) ||
    new Set(r.architectures.map((x) => x.id)).size !== r.architectures.length ||
    r.architectures.some((x) => !x.id || !x.scenarios.length)
  )
    throw new RangeError('Invalid matched Bell architecture menu');
  if (r.architectures.length > r.maximumArchitectures)
    return { status: 'Bell-scenario-architecture-cap-withheld' as const, scope, certificate: null };
  const A = boundedComplexRational(r.common.maxRationalBits),
    f = (x: { numerator: string; denominator: string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    cmp = (x: SignedRational, y: SignedRational) => x.n * y.d - y.n * x.d,
    first = r.architectures[0]!.scenarios,
    model = first[0]!.model,
    context = JSON.stringify([
      model.timing.gates,
      model.minimumConsumedPairFidelity,
      model.maximumIntegerBits,
    ]);
  if (
    r.architectures.some(
      (a) =>
        a.scenarios.length !== first.length ||
        a.scenarios.some(
          (x, i) =>
            x.id !== first[i]!.id ||
            cmp(f(x.probability), f(first[i]!.probability)) !== 0n ||
            JSON.stringify([
              x.model.timing.gates,
              x.model.minimumConsumedPairFidelity,
              x.model.maximumIntegerBits,
            ]) !== context,
        ),
    )
  )
    return {
      status: 'Bell-scenario-architecture-incomparable-context-withheld' as const,
      scope,
      certificate: null,
    };
  const rows = [];
  let best: { id: string; lower: SignedRational } | null = null;
  try {
    for (const a of r.architectures) {
      const req = { ...r.common, scenarios: a.scenarios },
        proof = certifyDistributedBellFiniteScenarioAdmission(req),
        replay = verifyDistributedBellFiniteScenarioAdmission(req, proof);
      if (!proof.certificate || !replay.certificate)
        return {
          status: 'Bell-scenario-architecture-proof-withheld' as const,
          scope,
          certificate: null,
        };
      const lower = f(replay.certificate.admissionProbabilityLower);
      if (!best || cmp(lower, best.lower) > 0n) best = { id: a.id, lower };
      rows.push({ id: a.id, proof, replay });
    }
    if (!best) throw new Error('Complete architecture population invariant');
    const winner = best,
      others = rows.filter((x) => x.id !== winner.id),
      nonWorse = others.every(
        (x) => cmp(winner.lower, f(x.replay.certificate.admissionProbabilityUpper)) >= 0n,
      ),
      strict =
        others.length > 0 &&
        others.every(
          (x) => cmp(winner.lower, f(x.replay.certificate.admissionProbabilityUpper)) > 0n,
        );
    return {
      status: 'certified-Bell-scenario-architecture-selection-bracket' as const,
      scope,
      certificate: {
        rows,
        selectedArchitectureId: winner.id,
        selectedAdmissionProbabilityLower: serializeSignedRational(winner.lower),
        certifiedNonWorseThanEveryDeclaredAlternative: nonWorse,
        certifiedStrictlyBetterThanEveryDeclaredAlternative: strict,
        physicalScenarioDistributionAuthenticated: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'Bell-scenario-architecture-integer-budget-withheld' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
