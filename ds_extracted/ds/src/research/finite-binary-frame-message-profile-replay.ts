import { createHash } from 'node:crypto';
import { parseExactProbabilityFraction, type ExactProbability } from './exact-probability.js';
import { verifyFiniteBinaryFramePublicMixture } from './finite-binary-frame-public-mixture-replay.js';
import type {
  certifyFiniteBinaryFrameMessageProfile,
  FiniteBinaryFrameMessageProfileRequest,
} from './finite-binary-frame-message-profile.js';
export type FiniteBinaryFrameMessageProfileReport = ReturnType<
  typeof certifyFiniteBinaryFrameMessageProfile
>;
/** Independently reconstruct each complete supporting-line hull and verify
 * ascending message budgets, monotonicity, and the first feasible row. */
export function verifyFiniteBinaryFrameMessageProfile(
  input: FiniteBinaryFrameMessageProfileRequest,
  claimed: FiniteBinaryFrameMessageProfileReport,
  maxSubsetBranches: number,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed);
  if (!Number.isSafeInteger(r.maxBitBudget) || r.maxBitBudget < 0 || r.maxBitBudget > 4)
    throw new RangeError('Invalid finite profile replay budget');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (
    c.rows.length !== r.maxBitBudget + 1 ||
    c.allBudgetsThrough !== r.maxBitBudget ||
    JSON.stringify([c.oneWayPublicCoinModel, c.interactiveProtocolOptimalityEstablished]) !==
      JSON.stringify([true, false])
  )
    return mismatch('incomplete profile or incorrect scope');
  const f = (x: { numerator: string; denominator: string }) =>
      parseExactProbabilityFraction(x.numerator, x.denominator, r.law.maxIntegerBits),
    target = f(r.riskTarget),
    digests: string[] = [];
  let previous: ExactProbability | null = null,
    minimum: number | null = null;
  for (const [bitBudget, row] of c.rows.entries()) {
    if (row.bitBudget !== bitBudget) return mismatch('unordered or missing budget row');
    const result = verifyFiniteBinaryFramePublicMixture(
      { ...r, bitBudget },
      row.result,
      maxSubsetBranches,
    );
    if (!result.certificate)
      return {
        status: 'message-profile-row-replay-withheld' as const,
        failedBitBudget: bitBudget,
        certificate: null,
      };
    digests.push(result.certificate.modelDigest);
    const risk = f(result.certificate.selectiveRisk);
    if (previous !== null && risk.p * previous.q > previous.p * risk.q)
      return mismatch('risk monotonicity failure');
    previous = risk;
    if (minimum === null && risk.p * target.q <= target.p * risk.q) minimum = bitBudget;
  }
  const digest = createHash('sha256')
    .update(JSON.stringify([r, digests]))
    .digest('hex');
  if (digest !== c.modelDigest || minimum !== c.minimumFeasibleBits)
    return mismatch('incorrect profile digest or budget selection');
  return {
    status: 'verified-exact-finite-message-profile' as const,
    certificate: {
      modelDigest: digest,
      minimumFeasibleBits: minimum,
      allBudgetsThrough: r.maxBitBudget,
      oneWayPublicCoinModel: true as const,
    },
  };
}
