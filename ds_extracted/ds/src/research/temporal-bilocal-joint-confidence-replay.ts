import { boundedComplexRational, serializeSignedRational } from './bounded-complex-rational.js';
import { verifyTemporalMemoryRank } from './temporal-memory-rank-replay.js';
import { verifyTemporalBilocalParity } from './temporal-bilocal-parity-replay.js';
import type {
  TemporalBilocalJointConfidenceRequest,
  certifyTemporalBilocalJointConfidence,
} from './temporal-bilocal-joint-confidence.js';
export type TemporalBilocalJointConfidenceReport = ReturnType<
  typeof certifyTemporalBilocalJointConfidence
>;
/** Independently replay exact rank and parity results under their
 * distinct allocated failure probabilities and verify a rational union
 * confidence bound, with no test-statistic independence assumption. */
export function verifyTemporalBilocalJointConfidence(
  input: TemporalBilocalJointConfidenceRequest,
  claimed: TemporalBilocalJointConfidenceReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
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
        throw new RangeError('Invalid explicit failure allocation');
      return A.f(BigInt(x.numerator), BigInt(x.denominator));
    };
  if (r.table.links !== 2 || r.table.centralOutcomes !== 4)
    throw new RangeError('Invalid joint temporal parity table');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    rankBudget = prob(r.rankFailureProbability),
    parityBudget = prob(r.parityFailureProbability),
    max = prob(r.maximumJointFailureProbability),
    joint = A.add(rankBudget, parityBudget);
  if (joint.n * max.d > max.n * joint.d)
    return mismatch('joint confidence allocation exceeds declared cap');
  const rank = verifyTemporalMemoryRank(
      { ...r.table, mode: 'independent-shot-counts', failureProbability: r.rankFailureProbability },
      c.rankProof,
    ),
    parity = verifyTemporalBilocalParity(
      {
        table: {
          ...r.table,
          mode: 'independent-shot-counts',
          failureProbability: r.parityFailureProbability,
        },
        rankProof: c.parityRankProof,
      },
      c.parityProof,
    );
  if (!rank.certificate || !parity.certificate)
    return mismatch('one or both independent witness replays withheld');
  const assumptions = c.rankProof.assumptionsSufficient && c.parityProof.assumptionsSufficient,
    both =
      assumptions &&
      rank.certificate.conditionallyCertifiedQuantumMemories === 2 &&
      parity.certificate.conditionallyCertifiesBothMemories;
  if (
    !Object.is(p.status, 'certified-conditional-temporal-bilocal-joint-confidence') ||
    !Object.is(p.scope, 'conditional-temporal-bilocal-rank-and-parity-joint-confidence') ||
    JSON.stringify([
      c.assumptionsSufficient,
      c.declaredRankFailureProbability,
      c.declaredParityFailureProbability,
      c.jointFailureUpper,
      c.conditionallyRankCertifiedMemories,
      c.conditionallyParityCertifiesBothMemories,
      c.jointlyReportsBothMemoryWitnesses,
      c.independentRankReplay,
      c.independentParityReplay,
      c.statisticIndependenceAssumed,
      c.hardwareExecuted,
    ]) !==
      JSON.stringify([
        assumptions,
        serializeSignedRational(rankBudget),
        serializeSignedRational(parityBudget),
        serializeSignedRational(joint),
        rank.certificate.conditionallyCertifiedQuantumMemories,
        parity.certificate.conditionallyCertifiesBothMemories,
        both,
        rank,
        parity,
        false,
        false,
      ])
  )
    return mismatch('joint statistical envelope or witness census differs');
  return {
    status: 'verified-conditional-temporal-bilocal-joint-confidence' as const,
    certificate: {
      jointFailureUpper: serializeSignedRational(joint),
      conditionalBothWitnesses: both,
      hardwareExecuted: false as const,
    },
  };
}
