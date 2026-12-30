import {
  evaluateCssFiniteJointFaultMemory,
  type CssFiniteJointFaultMemoryRequest,
} from './css-finite-joint-fault-memory.js';
import { verifyCssFiniteJointFaultMemory } from './css-finite-joint-fault-memory-replay.js';
export interface CssFiniteJointLocationSensitivityRequest extends CssFiniteJointFaultMemoryRequest {
  readonly locationIds: readonly string[];
  readonly maxArmEvaluations: number;
  readonly maxMemoryReplayTransitions: number;
  readonly maxTotalReplayReservation: number;
}
type Fraction = { numerator: string; denominator: string };
const difference = (a: Fraction, b: Fraction) => ({
  numerator: (
    BigInt(a.numerator) * BigInt(b.denominator) -
    BigInt(b.numerator) * BigInt(a.denominator)
  ).toString(),
  denominator: (BigInt(a.denominator) * BigInt(b.denominator)).toString(),
});
/** Exact finite matched intervention: replace one declared categorical
 * location by deterministic identity and retain all others. Do not assume
 * monotonic improvement, since XOR cancellation can reverse the sign. */
export function compareCssFiniteJointLocationSensitivity(
  input: CssFiniteJointLocationSensitivityRequest,
) {
  const r = structuredClone(input),
    scope =
      'matched-finite-single-location-identity-counterfactual-under-declared-Pauli-law' as const;
  const ids = new Set(r.distribution.locations.map((x) => x.id));
  if (r.subsequentDistributions !== undefined)
    throw new RangeError(
      'This matched intervention currently requires a stationary original joint fault law',
    );
  if (
    !Number.isSafeInteger(r.maxArmEvaluations) ||
    r.maxArmEvaluations < 1 ||
    r.maxArmEvaluations > 33 ||
    !Number.isSafeInteger(r.maxMemoryReplayTransitions) ||
    r.maxMemoryReplayTransitions < 1 ||
    r.maxMemoryReplayTransitions > 2_000_000 ||
    !Number.isSafeInteger(r.maxTotalReplayReservation) ||
    r.maxTotalReplayReservation < 1 ||
    r.locationIds.length < 1 ||
    r.locationIds.length > 32 ||
    new Set(r.locationIds).size !== r.locationIds.length ||
    r.locationIds.some((x) => !ids.has(x))
  )
    throw new RangeError('Invalid finite joint location sensitivity menu');
  const required = r.locationIds.length + 1;
  if (
    required > r.maxArmEvaluations ||
    required * r.maxMemoryReplayTransitions > r.maxTotalReplayReservation
  )
    return { status: 'menu-work-budget-exhausted' as const, scope, certificate: null };
  const evaluate = (locationId: string | null) => {
    const distribution = {
      ...r.distribution,
      locations: r.distribution.locations.map((l) =>
        l.id === locationId
          ? {
              id: l.id,
              denominator: '1',
              outcomes: [
                {
                  data: '0'.repeat(r.distribution.qubits),
                  syndrome: '0'.repeat(r.distribution.checks),
                  numerator: '1',
                },
              ],
            }
          : l,
      ),
    };
    const request = {
        distribution,
        memory: r.memory,
        maxJointReplayWork: r.maxJointReplayWork,
        ...(r.distributionAlgorithm === undefined
          ? {}
          : { distributionAlgorithm: r.distributionAlgorithm }),
      },
      evaluation = evaluateCssFiniteJointFaultMemory(request),
      replay = verifyCssFiniteJointFaultMemory(request, evaluation, r.maxMemoryReplayTransitions);
    return { locationId, evaluation, replay };
  };
  const baseline = evaluate(null),
    arms = r.locationIds.map(evaluate);
  if (
    baseline.evaluation.certificate === null ||
    baseline.replay.certificate === null ||
    arms.some((x) => x.evaluation.certificate === null || x.replay.certificate === null)
  )
    return { status: 'menu-incomplete' as const, scope, certificate: null };
  const b = baseline.evaluation.certificate.rounds.at(-1)!;
  return {
    status: 'compared-exact-finite' as const,
    scope,
    certificate: {
      baselineModelDigest: baseline.evaluation.certificate.modelDigest,
      baselineFailure: b.logicalFailure,
      baselineFirstPassage: b.firstPassageTerminalFailure,
      arms: arms.map((x) => {
        const c = x.evaluation.certificate!,
          last = c.rounds.at(-1)!;
        return {
          locationId: x.locationId,
          modelDigest: c.modelDigest,
          failure: last.logicalFailure,
          firstPassage: last.firstPassageTerminalFailure,
          baselineMinusFailure: difference(b.logicalFailure, last.logicalFailure),
          baselineMinusFirstPassage: difference(
            b.firstPassageTerminalFailure,
            last.firstPassageTerminalFailure,
          ),
        };
      }),
      familyThresholdClaimAllowed: false as const,
    },
  };
}
