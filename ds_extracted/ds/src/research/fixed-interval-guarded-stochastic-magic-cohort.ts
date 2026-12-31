import {
  scheduleFixedIntervalGuardedCliffordT,
  type FixedIntervalGuardedCliffordTScheduleRequest,
} from './fixed-interval-guarded-clifford-t-schedule.js';
import { verifyFixedIntervalGuardedCliffordTSchedule } from './fixed-interval-guarded-clifford-t-schedule-replay.js';
import {
  evaluateProbabilisticMagicSupply,
  type ProbabilisticMagicSupplyRequest,
} from './probabilistic-magic-supply.js';
import {
  exactProbability,
  parseExactProbabilityFraction,
  serializeExactProbability,
} from './exact-probability.js';
export interface FixedIntervalGuardedStochasticPool extends Omit<
  ProbabilisticMagicSupplyRequest,
  'contextId' | 'factories' | 'demands' | 'minimumSuccessNumerator' | 'minimumSuccessDenominator'
> {
  readonly maxFactories: number;
  readonly physicalQubitsPerFactory: number;
}
export interface FixedIntervalGuardedStochasticMagicCohortRequest {
  readonly schedule: FixedIntervalGuardedCliffordTScheduleRequest;
  readonly maxScheduleReplayGates: number;
  readonly tSupply: FixedIntervalGuardedStochasticPool;
  readonly tdgSupply: FixedIntervalGuardedStochasticPool;
  readonly maximumJointFailure: { readonly numerator: string; readonly denominator: string };
  readonly maxFactoryPhysicalQubits: number;
  readonly maxCohortEvaluations: number;
  readonly maxPairWork: number;
  readonly maxJointIntegerBits: number;
}
/** Complete bounded census of typed pool cohorts under exact within-pool
 * independent acceptance. A capped sum of miss probabilities is a robust
 * union bound and does not assume cross-pool independence. Minimize declared
 * factory footprint among pairs satisfying that sufficient bound. */
export function selectFixedIntervalGuardedStochasticMagicCohort(
  input: FixedIntervalGuardedStochasticMagicCohortRequest,
) {
  const r = structuredClone(input),
    scope = 'minimum-declared-typed-factory-footprint-under-exact-union-deadline-bound' as const;
  const common = { scope, quantumAdvantageClaimAllowed: false as const };
  const safe = (v: number, min: number, max: number) =>
    Number.isSafeInteger(v) && v >= min && v <= max;
  if (
    !safe(r.maxFactoryPhysicalQubits, 0, Number.MAX_SAFE_INTEGER) ||
    !safe(r.maxCohortEvaluations, 1, 64) ||
    !safe(r.maxPairWork, 1, 1024) ||
    !safe(r.maxJointIntegerBits, 1, 65536) ||
    [r.tSupply, r.tdgSupply].some(
      (x) =>
        !safe(x.maxFactories, 1, 32) ||
        !safe(x.physicalQubitsPerFactory, 1, Number.MAX_SAFE_INTEGER),
    )
  )
    throw new RangeError('Invalid typed stochastic magic cohort bounds');
  const cap = parseExactProbabilityFraction(
    r.maximumJointFailure.numerator,
    r.maximumJointFailure.denominator,
    r.maxJointIntegerBits,
  );
  const p = scheduleFixedIntervalGuardedCliffordT(r.schedule);
  if (p.certificate === null)
    return { ...common, status: 'schedule-withheld' as const, certificate: null };
  const verified = verifyFixedIntervalGuardedCliffordTSchedule(
    r.schedule,
    p,
    r.maxScheduleReplayGates,
  );
  if (verified.certificate === null)
    return { ...common, status: 'schedule-replay-withheld' as const, certificate: null };
  const c = verified.certificate;
  type Arm = {
    factories: number;
    footprint: bigint;
    miss: ReturnType<typeof exactProbability>;
    evidence: ReturnType<typeof evaluateProbabilisticMagicSupply> | null;
  };
  const pools = (['t', 'tdg'] as const).map((kind) => {
    const config = kind === 't' ? r.tSupply : r.tdgSupply;
    const demands = c.magicDemand
      .filter((x) => x[kind] > 0)
      .map((x) => ({
        id: `${kind}-${x.tick}`,
        releaseTick: x.tick,
        deadlineTick: x.tick,
        states: x[kind],
      }));
    return { kind, config, demands };
  });
  const required = pools.reduce((s, x) => s + (x.demands.length ? x.config.maxFactories : 0), 0),
    pairCount = pools.reduce((s, x) => s * (x.demands.length ? x.config.maxFactories : 1), 1);
  if (required > r.maxCohortEvaluations || pairCount > r.maxPairWork)
    return { ...common, status: 'cohort-census-budget-exhausted' as const, certificate: null };
  try {
    const arms = pools.map(({ kind, config, demands }) => {
      const result: Arm[] = [];
      if (!demands.length)
        return [
          {
            factories: 0,
            footprint: 0n,
            miss: exactProbability(0n, 1n, r.maxJointIntegerBits),
            evidence: null,
          },
        ];
      const { maxFactories, physicalQubitsPerFactory, ...parameters } = config;
      for (let factories = 1; factories <= maxFactories; factories++) {
        const evidence = evaluateProbabilisticMagicSupply({
          ...parameters,
          contextId: `${c.programDigest}:${kind}`,
          factories,
          demands,
          minimumSuccessNumerator: 0,
          minimumSuccessDenominator: 1,
        });
        const miss = parseExactProbabilityFraction(
          evidence.probabilityMiss.numerator,
          evidence.probabilityMiss.denominator,
          r.maxJointIntegerBits,
        );
        result.push({
          factories,
          footprint: BigInt(factories) * BigInt(physicalQubitsPerFactory),
          miss,
          evidence,
        });
      }
      return result;
    });
    let selected: {
      a: Arm;
      b: Arm;
      footprint: bigint;
      failure: ReturnType<typeof exactProbability>;
    } | null = null;
    let pairs = 0,
      admitted = 0;
    for (const a of arms[0]!)
      for (const b of arms[1]!) {
        pairs++;
        const den = a.miss.q * b.miss.q,
          num = a.miss.p * b.miss.q + b.miss.p * a.miss.q;
        const failure = exactProbability(num > den ? den : num, den, r.maxJointIntegerBits),
          footprint = a.footprint + b.footprint;
        if (failure.p * cap.q > cap.p * failure.q || footprint > BigInt(r.maxFactoryPhysicalQubits))
          continue;
        admitted++;
        if (
          selected === null ||
          footprint < selected.footprint ||
          (footprint === selected.footprint &&
            a.factories + b.factories < selected.a.factories + selected.b.factories)
        )
          selected = { a, b, footprint, failure };
      }
    const serialize = (a: Arm) => ({
      factories: a.factories,
      factoryPhysicalQubits: a.footprint.toString(),
      miss: serializeExactProbability(a.miss),
      evidence: a.evidence,
    });
    if (selected === null)
      return {
        ...common,
        status: 'no-cohort-under-declared-union-bound' as const,
        certificate: {
          programDigest: c.programDigest,
          cohortEvaluations: required,
          pairs,
          admitted,
          selected: null,
        },
      };
    return {
      ...common,
      status: 'certified-minimum-footprint' as const,
      certificate: {
        programDigest: c.programDigest,
        cohortEvaluations: required,
        pairs,
        admitted,
        selected: {
          t: serialize(selected.a),
          tdg: serialize(selected.b),
          jointFailureUpper: serializeExactProbability(selected.failure),
          totalFactoryPhysicalQubits: selected.footprint.toString(),
        },
      },
    };
  } catch (e) {
    if (
      e instanceof RangeError &&
      /budget exceeded|budget$|bit budget exceeded|exceeds work budget/.test(e.message)
    )
      return {
        ...common,
        status: 'cohort-arithmetic-budget-exhausted' as const,
        certificate: null,
      };
    throw e;
  }
}
