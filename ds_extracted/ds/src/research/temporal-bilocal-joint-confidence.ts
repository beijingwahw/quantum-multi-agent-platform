import { boundedComplexRational, serializeSignedRational } from './bounded-complex-rational.js';
import {
  auditTemporalMemoryRank,
  auditTemporalBilocalParity,
  type TemporalMemoryRankRequest,
} from './temporal-memory-rank.js';
import { verifyTemporalMemoryRank } from './temporal-memory-rank-replay.js';
import { verifyTemporalBilocalParity } from './temporal-bilocal-parity-replay.js';
export interface TemporalBilocalJointConfidenceRequest {
  readonly table: Omit<TemporalMemoryRankRequest, 'mode' | 'failureProbability'>;
  readonly rankFailureProbability: { readonly numerator: number; readonly denominator: number };
  readonly parityFailureProbability: { readonly numerator: number; readonly denominator: number };
  readonly maximumJointFailureProbability: {
    readonly numerator: number;
    readonly denominator: number;
  };
}
/** Explicitly split the rank and bilocal parity confidence budgets on
 * the same declared independent-shot table. Union bound is valid even
 * when the two statistical tests use the same data; no independence
 * between test statistics is assumed. */
export function certifyTemporalBilocalJointConfidence(
  input: TemporalBilocalJointConfidenceRequest,
) {
  const r = structuredClone(input),
    scope = 'conditional-temporal-bilocal-rank-and-parity-joint-confidence' as const,
    A = boundedComplexRational(256),
    prob = (x: { numerator: number; denominator: number }) => {
      if (
        !Number.isSafeInteger(x.numerator) ||
        x.numerator < 1 ||
        x.numerator > 1000000000 ||
        !Number.isSafeInteger(x.denominator) ||
        x.denominator < 1 ||
        x.denominator > 1000000000 ||
        x.numerator >= x.denominator
      )
        throw new RangeError('Invalid explicit temporal failure allocation');
      return A.f(BigInt(x.numerator), BigInt(x.denominator));
    };
  if (r.table.links !== 2 || r.table.centralOutcomes !== 4)
    throw new RangeError('Joint temporal witness requires a bilocal parity table');
  const rankBudget = prob(r.rankFailureProbability),
    parityBudget = prob(r.parityFailureProbability),
    cap = prob(r.maximumJointFailureProbability),
    joint = A.add(rankBudget, parityBudget);
  if (joint.n * cap.d > cap.n * joint.d)
    return {
      status: 'temporal-joint-confidence-budget-withheld' as const,
      scope,
      certificate: null,
    };
  const rankTable = {
      ...r.table,
      mode: 'independent-shot-counts' as const,
      failureProbability: r.rankFailureProbability,
    },
    rankProof = auditTemporalMemoryRank(rankTable),
    rankReplay = verifyTemporalMemoryRank(rankTable, rankProof),
    parityTable = {
      ...r.table,
      mode: 'independent-shot-counts' as const,
      failureProbability: r.parityFailureProbability,
    },
    parityRankProof = auditTemporalMemoryRank(parityTable),
    parityProof = auditTemporalBilocalParity(parityTable),
    parityReplay = verifyTemporalBilocalParity(
      { table: parityTable, rankProof: parityRankProof },
      parityProof,
    );
  if (!rankReplay.certificate || !parityReplay.certificate)
    return {
      status: 'temporal-joint-confidence-evidence-withheld' as const,
      scope,
      certificate: null,
    };
  const assumptions = rankProof.assumptionsSufficient && parityProof.assumptionsSufficient;
  return {
    status: 'certified-conditional-temporal-bilocal-joint-confidence' as const,
    scope,
    certificate: {
      assumptionsSufficient: assumptions,
      declaredRankFailureProbability: serializeSignedRational(rankBudget),
      declaredParityFailureProbability: serializeSignedRational(parityBudget),
      jointFailureUpper: serializeSignedRational(joint),
      conditionallyRankCertifiedMemories:
        rankReplay.certificate.conditionallyCertifiedQuantumMemories,
      conditionallyParityCertifiesBothMemories:
        parityReplay.certificate.conditionallyCertifiesBothMemories,
      jointlyReportsBothMemoryWitnesses:
        assumptions &&
        rankReplay.certificate.conditionallyCertifiedQuantumMemories === 2 &&
        parityReplay.certificate.conditionallyCertifiesBothMemories,
      rankProof,
      independentRankReplay: rankReplay,
      parityRankProof,
      parityProof,
      independentParityReplay: parityReplay,
      statisticIndependenceAssumed: false as const,
      hardwareExecuted: false as const,
    },
  };
}
