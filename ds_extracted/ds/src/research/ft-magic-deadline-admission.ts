import { createHash } from 'node:crypto';
import {
  estimateFtCircuit,
  DEFAULT_FT_ASSUMPTIONS,
  type LogicalCircuitProfile,
  type FtCodeSpec,
  type FtEstimateAssumptions,
} from '../core/qpu/ft-estimate.js';
import { exactBinary64Units } from '../utils/exact-binary64.js';
import {
  evaluateProbabilisticMagicSupply,
  type ProbabilisticMagicSupplyRequest,
} from './probabilistic-magic-supply.js';
/** Joint declared FT estimate + accepted-magic deadline admission. The
 * original compiler schedule is declared, not independently authenticated. */
export interface FtMagicDeadlineRequest {
  readonly contextId: string;
  readonly programDigest: string;
  readonly profile: LogicalCircuitProfile;
  readonly code: FtCodeSpec;
  readonly assumptions?: Partial<FtEstimateAssumptions>;
  readonly supply: Omit<
    ProbabilisticMagicSupplyRequest,
    'contextId' | 'factories' | 'minimumSuccessNumerator' | 'minimumSuccessDenominator'
  >;
  readonly maximumFactories: number;
  readonly maximumPhysicalQubits: number;
  readonly requireDeclaredSynthesisError: boolean;
}
const positive = (n: number) => Number.isSafeInteger(n) && n > 0;
export function selectFtMagicDeadlineCohort(r: FtMagicDeadlineRequest) {
  const target: unknown = r.requireDeclaredSynthesisError;
  if (
    typeof r.contextId !== 'string' ||
    !r.contextId.trim() ||
    typeof r.programDigest !== 'string' ||
    !/^[0-9a-f]{64}$/.test(r.programDigest) ||
    !positive(r.maximumFactories) ||
    r.maximumFactories > 32 ||
    !positive(r.maximumPhysicalQubits) ||
    typeof target !== 'boolean'
  )
    throw new RangeError('Invalid FT magic deadline admission context');
  const a: FtEstimateAssumptions = {
    ...DEFAULT_FT_ASSUMPTIONS,
    ...r.assumptions,
    tFactory: { ...(r.assumptions?.tFactory ?? DEFAULT_FT_ASSUMPTIONS.tFactory) },
  };
  const estimate = estimateFtCircuit({ ...r.profile }, { ...r.code }, a);
  const supply = r.supply;
  if (
    !positive(supply.periodTicks) ||
    BigInt(supply.periodTicks) * exactBinary64Units(a.cycleTimeUs) * 1000n <
      exactBinary64Units(a.tFactory.nsPerT)
  )
    throw new RangeError('Magic production period contradicts declared FT factory throughput');
  let total = 0;
  for (const d of supply.demands) {
    if (
      !positive(d.states) ||
      !Number.isSafeInteger(d.deadlineTick) ||
      d.deadlineTick > estimate.syndromeRoundsTotal
    )
      throw new RangeError('Magic demand exceeds declared FT runtime or has invalid count');
    total += d.states;
    if (!Number.isSafeInteger(total)) throw new RangeError('Magic demand count overflow');
  }
  if (total !== estimate.tGatesTotal)
    throw new RangeError('Magic demand count must equal estimated original T count');
  const remainingQubits = BigInt(r.maximumPhysicalQubits) - BigInt(estimate.physicalQubits);
  const maxByFootprint =
    remainingQubits < 0n ? 0n : remainingQubits / BigInt(a.tFactory.physicalQubits);
  const cap = Number(
    maxByFootprint < BigInt(r.maximumFactories) ? maxByFootprint : BigInt(r.maximumFactories),
  );
  const fixedReasons: string[] = [];
  if (!estimate.meetsBudget) fixedReasons.push('logical-error-budget');
  if (r.requireDeclaredSynthesisError && estimate.epsilonSynthesis === null)
    fixedReasons.push('missing-declared-synthesis-budget');
  if (cap < 1) fixedReasons.push('physical-qubit-budget');
  const unit = 1n << 1074n,
    targetUnits = exactBinary64Units(a.targetCircuitError),
    logicalUnits = exactBinary64Units(estimate.epsilonTotal);
  let probes = 0;
  function probe(factories: number) {
    const v = evaluateProbabilisticMagicSupply({
      ...supply,
      contextId: r.contextId + ':' + r.programDigest,
      factories,
      minimumSuccessNumerator: 0,
      minimumSuccessDenominator: 1,
    });
    probes++;
    const failure = BigInt(v.probabilityMiss.numerator),
      den = BigInt(v.probabilityMiss.denominator);
    // Conservative union of the declared logical-model error upper bound
    // and probability of any accepted-state supply deadline miss.
    const N = logicalUnits * den + unit * failure,
      D = unit * den;
    const physical =
      BigInt(estimate.physicalQubits) + BigInt(factories) * BigInt(a.tFactory.physicalQubits);
    const meets = N <= targetUnits * den && physical <= BigInt(r.maximumPhysicalQubits);
    return {
      factories,
      physicalQubits: physical.toString(),
      supply: v,
      combinedFailureUpper: { numerator: N.toString(), denominator: D.toString() },
      meetsBudget: meets,
    };
  }
  let selected: ReturnType<typeof probe> | null = null,
    smaller: ReturnType<typeof probe> | null = null,
    capEvidence: ReturnType<typeof probe> | null = null;
  if (fixedReasons.length === 0) {
    capEvidence = probe(cap);
    if (!capEvidence.meetsBudget) fixedReasons.push('deadline-reliability-budget');
    else {
      let lo = 1,
        hi = cap;
      while (lo < hi) {
        const mid = Math.floor((lo + hi) / 2);
        if (probe(mid).meetsBudget) hi = mid;
        else lo = mid + 1;
      }
      selected = probe(lo);
      smaller = lo === 1 ? null : probe(lo - 1);
      if (!selected.meetsBudget || smaller?.meetsBudget)
        throw new Error('FT magic cohort minimum invariant failed');
    }
  }
  return {
    contextDigest: createHash('sha256')
      .update(
        JSON.stringify({
          contextId: r.contextId,
          programDigest: r.programDigest,
          profile: r.profile,
          code: r.code,
          assumptions: a,
          supply,
          rMaximumFactories: r.maximumFactories,
          maximumPhysicalQubits: r.maximumPhysicalQubits,
          requireDeclaredSynthesisError: r.requireDeclaredSynthesisError,
        }),
      )
      .digest('hex'),
    estimate,
    selected,
    smaller,
    capEvidence,
    reasons: fixedReasons,
    eligible: fixedReasons.length === 0,
    probes,
    scope: 'declared-ft-profile-and-independent-magic-deadline-trace' as const,
    compilerScheduleIndependentlyVerified: false as const,
  };
}
