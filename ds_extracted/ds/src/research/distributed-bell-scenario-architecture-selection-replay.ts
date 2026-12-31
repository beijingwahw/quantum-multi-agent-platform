import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import { verifyDistributedBellFiniteScenarioAdmission } from './distributed-bell-finite-scenario-admission-replay.js';
import type {
  DistributedBellScenarioArchitectureSelectionRequest,
  certifyDistributedBellScenarioArchitectureSelection,
} from './distributed-bell-scenario-architecture-selection.js';
export type DistributedBellScenarioArchitectureSelectionReport = ReturnType<
  typeof certifyDistributedBellScenarioArchitectureSelection
>;
/** Independently audit matched trace distributions and each architecture's
 * finite admission bracket, then compare lower and upper endpoints. */
export function verifyDistributedBellScenarioArchitectureSelection(
  input: DistributedBellScenarioArchitectureSelectionRequest,
  claimed: DistributedBellScenarioArchitectureSelectionReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b;
  if (
    !safe(r.architectures.length, 1, 32) ||
    !safe(r.maximumArchitectures, 1, 32) ||
    new Set(r.architectures.map((x) => x.id)).size !== r.architectures.length ||
    r.architectures.some((x) => !x.id || !x.scenarios.length)
  )
    throw new RangeError('Invalid matched Bell architecture replay menu');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    A = boundedComplexRational(r.common.maxRationalBits),
    f = (x: { numerator: string; denominator: string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    cmp = (x: SignedRational, y: SignedRational) => x.n * y.d - y.n * x.d,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    first = r.architectures[0]!.scenarios,
    model = first[0]!.model,
    context = JSON.stringify([
      model.timing.gates,
      model.minimumConsumedPairFidelity,
      model.maximumIntegerBits,
    ]);
  if (
    r.architectures.length > r.maximumArchitectures ||
    c.rows.length !== r.architectures.length ||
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
    return mismatch('matched architecture context or population differs');
  try {
    const values = [];
    for (const [i, a] of r.architectures.entries()) {
      const row = c.rows[i]!,
        v = verifyDistributedBellFiniteScenarioAdmission(
          { ...r.common, scenarios: a.scenarios },
          row.proof,
        );
      if (row.id !== a.id || !v.certificate || JSON.stringify(v) !== JSON.stringify(row.replay))
        return mismatch('scenario architecture proof differs');
      values.push({
        id: a.id,
        lower: f(v.certificate.admissionProbabilityLower),
        upper: f(v.certificate.admissionProbabilityUpper),
      });
    }
    const winner = values.reduce((x, y) => (cmp(x.lower, y.lower) >= 0n ? x : y)),
      others = values.filter((x) => x.id !== winner.id),
      nonWorse = others.every((x) => cmp(winner.lower, x.upper) >= 0n),
      strict = others.length > 0 && others.every((x) => cmp(winner.lower, x.upper) > 0n);
    if (
      JSON.stringify([
        p.status,
        p.scope,
        c.selectedArchitectureId,
        c.selectedAdmissionProbabilityLower,
        c.certifiedNonWorseThanEveryDeclaredAlternative,
        c.certifiedStrictlyBetterThanEveryDeclaredAlternative,
        c.physicalScenarioDistributionAuthenticated,
        c.hardwareExecuted,
      ]) !==
      JSON.stringify([
        'certified-Bell-scenario-architecture-selection-bracket',
        'matched-finite-declared-Bell-architecture-probability-brackets',
        winner.id,
        serializeSignedRational(winner.lower),
        nonWorse,
        strict,
        false,
        false,
      ])
    )
      return mismatch('architecture bracket ranking or scope differs');
    return {
      status: 'verified-Bell-scenario-architecture-selection-bracket' as const,
      certificate: {
        selectedArchitectureId: winner.id,
        selectedAdmissionProbabilityLower: serializeSignedRational(winner.lower),
        certifiedNonWorseThanEveryDeclaredAlternative: nonWorse,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'Bell-scenario-architecture-replay-integer-budget-withheld' as const,
        certificate: null,
      };
    throw e;
  }
}
