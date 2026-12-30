import {
  certifyFixedIntervalGuardedSweep,
  type FixedIntervalGuardedSweepRequest,
} from './fixed-interval-guarded-sweep.js';
import { scheduleFixedIntervalGuardedCliffordT } from './fixed-interval-guarded-clifford-t-schedule.js';
import {
  selectFixedIntervalGuardedStochasticMagicCohort,
  type FixedIntervalGuardedStochasticMagicCohortRequest,
} from './fixed-interval-guarded-stochastic-magic-cohort.js';
import {
  certifyExactIndependentShotMinimum,
  type ExactIndependentShotMinimumRequest,
} from './exact-independent-shot-minimum.js';
import {
  exactProbability,
  parseExactProbabilityFraction,
  serializeExactProbability,
  type ExactProbability,
} from './exact-probability.js';
type Fraction = { readonly numerator: string; readonly denominator: string };
export interface FixedIntervalGuardedRobustPreparationRequest {
  readonly ideal: FixedIntervalGuardedSweepRequest;
  readonly factory: FixedIntervalGuardedStochasticMagicCohortRequest;
  /** Uniform conditional bound for every consumed accepted state, including
   * whatever selection was used by the declared factory model. */
  readonly consumedTFailureUpper: Fraction;
  readonly consumedTdgFailureUpper: Fraction;
  readonly otherCircuitFailureUpper: Fraction;
  readonly shotPolicy: Omit<ExactIndependentShotMinimumRequest, 'perShotSuccess'>;
  readonly maxErrorIntegerBits: number;
  /** This is a declared model premise, never inferred from simulated data. */
  readonly independentPreparations: boolean;
}
/** Couple ideal exact optimum mass to actual compiled T demand, sufficient
 * typed factory supply and declared uniform conditional fault bounds. A
 * failure-event union subtracts from ideal success; repeated independent
 * preparations use that lower bound rather than claiming true hardware rate. */
export function certifyFixedIntervalGuardedRobustPreparation(
  input: FixedIntervalGuardedRobustPreparationRequest,
) {
  const r = structuredClone(input),
    scope =
      'conditional-conservative-preparation-success-lower-bound-with-typed-compiled-fault-union' as const;
  const flag: unknown = r.independentPreparations;
  if (
    typeof flag !== 'boolean' ||
    !Number.isSafeInteger(r.maxErrorIntegerBits) ||
    r.maxErrorIntegerBits < 1 ||
    r.maxErrorIntegerBits > 65536
  )
    throw new RangeError('Invalid guarded robust preparation premise');
  const bits = r.maxErrorIntegerBits,
    parse = (x: Fraction) => parseExactProbabilityFraction(x.numerator, x.denominator, bits);
  const tError = parse(r.consumedTFailureUpper),
    tdgError = parse(r.consumedTdgFailureUpper),
    other = parse(r.otherCircuitFailureUpper);
  const ideal = certifyFixedIntervalGuardedSweep(r.ideal);
  if (ideal.certificate === null)
    return { status: 'ideal-reference-withheld' as const, scope, certificate: null };
  const schedule = scheduleFixedIntervalGuardedCliffordT(r.factory.schedule);
  if (schedule.certificate === null)
    return { status: 'compiled-schedule-withheld' as const, scope, certificate: null };
  const v = schedule.certificate,
    p = ideal.certificate;
  if (v.modelDigest !== p.modelDigest || JSON.stringify(v.order) !== JSON.stringify(p.order))
    throw new RangeError('Robust preparation ideal and compiled circuit identity mismatch');
  const factory = selectFixedIntervalGuardedStochasticMagicCohort(r.factory);
  if (factory.certificate?.selected == null)
    return { status: 'factory-reference-withheld' as const, scope, certificate: null };
  if (factory.certificate.programDigest !== v.programDigest)
    throw new Error('Factory and compiled program identity mismatch');
  const supply = parse(factory.certificate.selected.jointFailureUpper),
    countT = v.magicDemand.reduce((s, x) => s + x.t, 0),
    countTdg = v.magicDemand.reduce((s, x) => s + x.tdg, 0);
  const idealRate = parse({ numerator: p.optimalProbabilityNumerator, denominator: p.denominator });
  const cap = (a: ExactProbability, b: ExactProbability) => {
    const den = a.q * b.q,
      num = a.p * b.q + b.p * a.q;
    return exactProbability(num > den ? den : num, den, bits);
  };
  const multiply = (a: ExactProbability, count: number) => {
    const num = a.p * BigInt(count);
    return exactProbability(num > a.q ? a.q : num, a.q, bits);
  };
  const totalFault = cap(
    cap(supply, multiply(tError, countT)),
    cap(multiply(tdgError, countTdg), other),
  );
  const diff = idealRate.p * totalFault.q - totalFault.p * idealRate.q,
    lower = exactProbability(diff > 0n ? diff : 0n, idealRate.q * totalFault.q, bits);
  const shot = flag
    ? certifyExactIndependentShotMinimum({
        ...r.shotPolicy,
        perShotSuccess: serializeExactProbability(lower),
      })
    : null;
  return {
    status: flag
      ? ('conditional-bound-certified' as const)
      : ('conditional-single-preparation-bound-only' as const),
    scope,
    certificate: {
      modelDigest: p.modelDigest,
      programDigest: v.programDigest,
      idealOptimalProbability: serializeExactProbability(idealRate),
      supplyFailureUpper: serializeExactProbability(supply),
      consumedT: countT,
      consumedTdg: countTdg,
      totalFaultUnionUpper: serializeExactProbability(totalFault),
      optimalProbabilityLower: serializeExactProbability(lower),
      independentPreparationPremise: flag,
      shotStatus: shot?.status ?? null,
      sufficientPreparationCount: shot?.certificate?.minimumShots ?? null,
      quantumAdvantageClaimAllowed: false as const,
    },
  };
}
