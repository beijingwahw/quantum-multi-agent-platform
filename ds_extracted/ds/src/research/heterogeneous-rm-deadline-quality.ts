import { createHash } from 'node:crypto';
import { evaluateHeterogeneousRm15 } from './heterogeneous-rm-distillation.js';
import {
  evaluateHeterogeneousProbabilisticMagicSupply,
  type HeterogeneousProbabilisticMagicSupplyRequest,
} from './probabilistic-magic-supply.js';
import {
  exactProbability,
  parseExactProbabilityFraction,
  serializeExactProbability,
} from './exact-probability.js';
type Fraction = { readonly numerator: number | string; readonly denominator: number | string };

export interface HeterogeneousRmDeadlineQualityRequest extends Omit<
  HeterogeneousProbabilisticMagicSupplyRequest,
  'factoryAcceptances'
> {
  /** One declared independent input phase-error profile per factory, repeated
   * independently for every attempt. No physical independence inferred. */
  readonly factoryInputProfiles: ReadonlyArray<
    ReadonlyArray<{ readonly numerator: string; readonly denominator: string }>
  >;
  readonly minimumJointSuccess: Fraction;
}

/** Derive each acceptance and accepted-output logical-error probability from
 * actual ideal RM15 reference, then separate deadline and quality evidence.
 * Conditional union bound is conservative even under differing factory rates;
 * FIFO consumption is driven only by acceptance, not hidden logical errors. */
export function certifyHeterogeneousRmDeadlineQuality(
  input: HeterogeneousRmDeadlineQualityRequest,
) {
  const r = structuredClone(input);
  if (
    r.factoryInputProfiles.length < 1 ||
    r.factoryInputProfiles.length > 32 ||
    r.initialStored !== 0
  )
    throw new RangeError(
      'RM cohort quality proof requires nonempty bounded profiles and no uncharacterized initial stock',
    );
  const bits = r.maxIntegerBits,
    requested = parseExactProbabilityFraction(
      r.minimumJointSuccess.numerator,
      r.minimumJointSuccess.denominator,
      bits,
    );
  const factoryReports = r.factoryInputProfiles.map((profile) => {
    const q = evaluateHeterogeneousRm15(profile);
    return {
      acceptance: q.acceptance,
      conditionalLogicalError: q.conditionalAnyLogicalError,
      minimumInput: q.inputMinimum,
    };
  });
  const supply = evaluateHeterogeneousProbabilisticMagicSupply({
    ...r,
    factoryAcceptances: factoryReports.map((f) => f.acceptance),
  });
  const total = r.demands.reduce((sum, d) => sum + d.states, 0);
  const errors = factoryReports.map((f) =>
    parseExactProbabilityFraction(
      f.conditionalLogicalError.numerator,
      f.conditionalLogicalError.denominator,
      bits,
    ),
  );
  const worst = errors.reduce((a, b) => (a.p * b.q >= b.p * a.q ? a : b));
  const badNumerator = BigInt(total) * worst.p;
  const qualityLower =
    badNumerator >= worst.q
      ? exactProbability(0n, 1n, bits)
      : exactProbability(worst.q - badNumerator, worst.q, bits);
  const deadline = parseExactProbabilityFraction(
    supply.probabilityAllDeadlines.numerator,
    supply.probabilityAllDeadlines.denominator,
    bits,
  );
  const joint = exactProbability(deadline.p * qualityLower.p, deadline.q * qualityLower.q, bits);
  const eligible = supply.eligible && joint.p * requested.q >= requested.p * joint.q;
  const qualityModelDigest = createHash('sha256')
    .update(
      JSON.stringify({
        basis: 'heterogeneous-rm15-joint-quality-v1',
        supplyDigest: supply.modelDigest,
        profiles: r.factoryInputProfiles,
        factories: factoryReports,
        threshold: r.minimumJointSuccess,
      }),
    )
    .digest('hex');
  return {
    qualityModelDigest,
    status: eligible
      ? ('declared-deadline-and-quality-admitted' as const)
      : ('declared-deadline-and-quality-not-admitted' as const),
    scope:
      'ideal-declared-independent-rm15-attempts-acceptance-driven-fifo-union-bound-not-physical-noise-calibration' as const,
    factories: factoryReports,
    supply,
    consumedStates: total,
    worstConditionalOutputError: serializeExactProbability(worst),
    conditionalAllConsumedCorrectLower:
      deadline.p === 0n ? null : serializeExactProbability(qualityLower),
    probabilityDeadlinesAndNoConsumedLogicalErrorLower: serializeExactProbability(joint),
    eligible,
    quantumAdvantageClaimAllowed: false as const,
  };
}
