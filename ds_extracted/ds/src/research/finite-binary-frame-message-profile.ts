import { createHash } from 'node:crypto';
import { parseExactProbabilityFraction, type ExactProbability } from './exact-probability.js';
import {
  optimizeFiniteBinaryFramePublicMixture,
  type FiniteBinaryFramePublicMixtureRequest,
} from './finite-binary-frame-public-mixture.js';
export interface FiniteBinaryFrameMessageProfileRequest extends Omit<
  FiniteBinaryFramePublicMixtureRequest,
  'bitBudget'
> {
  readonly maxBitBudget: number;
  readonly riskTarget: { readonly numerator: string; readonly denominator: string };
}
/** Exact finite public-coin risk profile for every message budget from zero
 * through a bounded maximum. Each row includes the complete encoder hull.
 * Withhold the minimum claim unless every lower budget has been assessed. */
export function certifyFiniteBinaryFrameMessageProfile(
  input: FiniteBinaryFrameMessageProfileRequest,
) {
  const r = structuredClone(input);
  if (!Number.isSafeInteger(r.maxBitBudget) || r.maxBitBudget < 0 || r.maxBitBudget > 4)
    throw new RangeError('Invalid finite message profile budget');
  const f = (q: { numerator: string; denominator: string }) =>
      parseExactProbabilityFraction(q.numerator, q.denominator, r.law.maxIntegerBits),
    target = f(r.riskTarget),
    rows: Array<{
      bitBudget: number;
      result: ReturnType<typeof optimizeFiniteBinaryFramePublicMixture>;
    }> = [],
    scope = 'exact-finite-one-way-public-coin-risk-profile-and-minimum-budget' as const;
  let previous: ExactProbability | null = null,
    minimum: number | null = null;
  for (let bitBudget = 0; bitBudget <= r.maxBitBudget; bitBudget++) {
    const result = optimizeFiniteBinaryFramePublicMixture({ ...r, bitBudget });
    if (!result.certificate)
      return {
        status: 'message-profile-row-withheld' as const,
        scope,
        failedBitBudget: bitBudget,
        certificate: null,
      };
    const risk = f(result.certificate.selectiveRisk);
    if (previous !== null && risk.p * previous.q > previous.p * risk.q)
      throw new Error('Message budget monotonicity violated');
    previous = risk;
    if (minimum === null && risk.p * target.q <= target.p * risk.q) minimum = bitBudget;
    rows.push({ bitBudget, result });
  }
  const digests = rows.map((x) => x.result.certificate?.modelDigest);
  return {
    status: 'certified-exact-finite-message-profile' as const,
    scope,
    certificate: {
      modelDigest: createHash('sha256')
        .update(JSON.stringify([r, digests]))
        .digest('hex'),
      rows,
      minimumFeasibleBits: minimum,
      allBudgetsThrough: r.maxBitBudget,
      oneWayPublicCoinModel: true as const,
      interactiveProtocolOptimalityEstablished: false as const,
    },
  };
}
