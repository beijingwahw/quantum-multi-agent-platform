import { validateSyndromePartition } from './syndrome-partition.js';
import {
  certifyEarlySwitchSyndromeDeadline,
  type EarlySwitchSyndromeDeadlineRequest,
} from './exact-early-switch-syndrome-deadline.js';
import { certifyIndependentDurationBlocks } from './exact-independent-duration-blocks.js';
import type { DurationMass } from './exact-two-subset-duration-coupling.js';
import {
  exactProbability,
  parseExactProbabilityFraction,
  serializeExactProbability,
} from './exact-probability.js';
export interface ExactSyndromeBlockDeadlineRequest extends Omit<
  EarlySwitchSyndromeDeadlineRequest,
  'assumption'
> {
  readonly assumption: 'independent-declared-subset-blocks';
  readonly blocks: ReadonlyArray<{
    readonly id: string;
    readonly subsetIndices: readonly number[];
  }>;
}
/** Compose actual bounded HEG subset duration marginals with an explicitly
 * declared independent-block dependency partition. Each pair block permits
 * arbitrary cross-subset dependence; within-subset acquisitions remain
 * independent by the stated model. */
export function certifyExactSyndromeBlockDeadline(input: ExactSyndromeBlockDeadlineRequest) {
  const r = structuredClone(input),
    assumption: unknown = r.assumption;
  if (
    assumption !== 'independent-declared-subset-blocks' ||
    r.groups.length > 32 ||
    r.checks.length > 64 ||
    r.blocks.length < 1 ||
    r.blocks.length > 16 ||
    r.cutoffRanges.length !== r.groups.length ||
    r.profiles.length !== r.checks.length ||
    !Number.isSafeInteger(r.maxWork) ||
    r.maxWork < 1 ||
    r.maxWork > 2000000 ||
    !validateSyndromePartition(r.moduleCount, r.checks, r.groups).valid
  )
    throw new RangeError('Invalid syndrome dependence-block deadline model');
  const seen = new Set<number>(),
    blockIds = new Set<string>();
  for (const b of r.blocks) {
    if (
      typeof b.id !== 'string' ||
      !b.id.trim() ||
      b.id.length > 256 ||
      blockIds.has(b.id) ||
      b.subsetIndices.length < 1 ||
      b.subsetIndices.length > 2
    )
      throw new RangeError('Invalid or duplicate syndrome dependence block');
    blockIds.add(b.id);
    for (const i of b.subsetIndices) {
      if (!Number.isSafeInteger(i) || i < 0 || i >= r.groups.length || seen.has(i))
        throw new RangeError('Invalid or reused syndrome subset index');
      seen.add(i);
    }
  }
  if (seen.size !== r.groups.length)
    throw new RangeError('Incomplete syndrome dependence block partition');
  const profileIds = new Set(r.profiles.map((p) => p.checkId));
  if (profileIds.size !== r.checks.length || r.checks.some((c) => !profileIds.has(c.id)))
    throw new RangeError('Incomplete syndrome block acquisition profiles');
  const bits = r.maxRationalBits,
    target = parseExactProbabilityFraction(
      r.targetAllAcquired.numerator,
      r.targetAllAcquired.denominator,
      bits,
    );
  const scope =
    'actual-declared-heg-marginals-independent-subset-blocks-conservative-deadline-bound' as const;
  const marginals: Array<readonly DurationMass[]> = [];
  let work = 0;
  for (const [i, g] of r.groups.entries()) {
    if (work === r.maxWork)
      return { status: 'work-budget-exhausted' as const, scope, certificate: null };
    const own = new Set(g.checkIds);
    const result = certifyEarlySwitchSyndromeDeadline({
      ...r,
      assumption: 'independent-check-acquisition-and-subset-durations',
      checks: r.checks.filter((c) => own.has(c.id)),
      groups: [g],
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
    marginals.push([
      ...result.certificate.completionMass,
      {
        slots: null,
        probability: serializeExactProbability(
          exactProbability(complete.q - complete.p, complete.q, bits),
        ),
      },
    ]);
  }
  if (work === r.maxWork)
    return { status: 'work-budget-exhausted' as const, scope, certificate: null };
  const report = certifyIndependentDurationBlocks({
    blocks: r.blocks.map((b) => ({
      id: b.id,
      marginals: b.subsetIndices.map((i) => marginals[i]!),
    })),
    assumption: 'independent-blocks-arbitrary-dependence-within-two-member-blocks',
    deadline: r.maximumRoundSlots,
    maxRationalBits: bits,
    maxWork: r.maxWork - work,
  });
  if (report.certificate === null) return { status: report.status, scope, certificate: null };
  work += report.certificate.work;
  const p = parseExactProbabilityFraction(
    report.certificate.completeAllByDeadlineLower.numerator,
    report.certificate.completeAllByDeadlineLower.denominator,
    bits,
  );
  return {
    status: 'certified-conservative-deadline-lower-bound' as const,
    scope,
    certificate: {
      marginals,
      blocks: r.blocks,
      blockBound: report.certificate,
      meetsDeclaredTarget: p.p * target.q >= target.p * p.q,
      work,
      empiricalHardwareClaimAllowed: false as const,
    },
  };
}
