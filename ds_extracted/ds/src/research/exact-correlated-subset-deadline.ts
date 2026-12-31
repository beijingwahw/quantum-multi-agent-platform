import { validateSyndromePartition } from './syndrome-partition.js';
import {
  certifyEarlySwitchSyndromeDeadline,
  type EarlySwitchSyndromeDeadlineRequest,
} from './exact-early-switch-syndrome-deadline.js';
import {
  certifyExactTwoSubsetDurationCoupling,
  type DurationMass,
} from './exact-two-subset-duration-coupling.js';
import {
  exactProbability,
  parseExactProbabilityFraction,
  serializeExactProbability,
} from './exact-probability.js';
export interface ExactCorrelatedSubsetDeadlineRequest extends Omit<
  EarlySwitchSyndromeDeadlineRequest,
  'assumption'
> {
  readonly assumption: 'independent-within-each-subset-only';
}
/** Derive both exact capped completion-duration marginals from the declared
 * HEG acquisition model and then certify their worst cross-subset coupling. */
export function certifyExactCorrelatedSubsetDeadline(input: ExactCorrelatedSubsetDeadlineRequest) {
  const r = structuredClone(input),
    assumption: unknown = r.assumption;
  if (
    assumption !== 'independent-within-each-subset-only' ||
    r.groups.length !== 2 ||
    r.checks.length > 64 ||
    r.cutoffRanges.length !== 2 ||
    r.profiles.length !== r.checks.length ||
    !Number.isSafeInteger(r.maxWork) ||
    r.maxWork < 1 ||
    r.maxWork > 2000000 ||
    !validateSyndromePartition(r.moduleCount, r.checks, r.groups).valid
  )
    throw new RangeError('Invalid two-subset correlated deadline declaration');
  const ids = new Set(r.checks.map((c) => c.id)),
    profileIds = new Set(r.profiles.map((p) => p.checkId));
  if (profileIds.size !== ids.size || [...ids].some((id) => !profileIds.has(id)))
    throw new RangeError('Incomplete correlated subset profiles');
  const bits = r.maxRationalBits,
    target = parseExactProbabilityFraction(
      r.targetAllAcquired.numerator,
      r.targetAllAcquired.denominator,
      bits,
    );
  const scope =
    'sharp-declared-two-subset-deadline-under-arbitrary-cross-subset-correlation-not-physical-qec' as const;
  let work = 0;
  const marginals: Array<readonly DurationMass[]> = [];
  for (const [i, group] of r.groups.entries()) {
    if (work === r.maxWork)
      return { status: 'work-budget-exhausted' as const, scope, certificate: null };
    const own = new Set(group.checkIds);
    const result = certifyEarlySwitchSyndromeDeadline({
      ...r,
      assumption: 'independent-check-acquisition-and-subset-durations',
      checks: r.checks.filter((c) => own.has(c.id)),
      groups: [group],
      profiles: r.profiles.filter((p) => own.has(p.checkId)),
      cutoffRanges: [r.cutoffRanges[i]!],
      maxWork: r.maxWork - work,
    });
    if (result.certificate === null) return { status: result.status, scope, certificate: null };
    work += result.certificate.work;
    const complete = parseExactProbabilityFraction(
      result.certificate.completeAllByDeadline.numerator,
      result.certificate.completeAllByDeadline.denominator,
      bits,
    );
    const failed = exactProbability(complete.q - complete.p, complete.q, bits);
    marginals.push([
      ...result.certificate.completionMass,
      { slots: null, probability: serializeExactProbability(failed) },
    ]);
  }
  if (work === r.maxWork)
    return { status: 'work-budget-exhausted' as const, scope, certificate: null };
  const coupling = certifyExactTwoSubsetDurationCoupling({
    first: marginals[0]!,
    second: marginals[1]!,
    deadline: r.maximumRoundSlots,
    maxRationalBits: bits,
    maxWork: Math.min(1000000, r.maxWork - work),
  });
  if (coupling.certificate === null) return { status: coupling.status, scope, certificate: null };
  work += coupling.certificate.work;
  const lower = parseExactProbabilityFraction(
    coupling.certificate.minimumCompleteByDeadline.numerator,
    coupling.certificate.minimumCompleteByDeadline.denominator,
    bits,
  );
  return {
    status: 'certified-sharp-deadline-lower-bound' as const,
    scope,
    certificate: {
      marginals,
      coupling: coupling.certificate,
      meetsDeclaredTarget: lower.p * target.q >= target.p * lower.q,
      work,
      empiricalHardwareClaimAllowed: false as const,
    },
  };
}
