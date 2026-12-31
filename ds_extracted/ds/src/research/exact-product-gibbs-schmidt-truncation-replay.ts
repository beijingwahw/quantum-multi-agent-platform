import { createHash } from 'node:crypto';
import type {
  ExactProductGibbsSchmidtTruncationRequest,
  evaluateExactProductGibbsSchmidtTruncation,
} from './exact-product-gibbs-schmidt-truncation.js';
type Result = ReturnType<typeof evaluateExactProductGibbsSchmidtTruncation>;
/** Independent direct binomial shell reconstruction (separate exponent
 * products rather than recurrence in the per-eigenvalue weight). */
export function verifyExactProductGibbsSchmidtTruncation(
  r: ExactProductGibbsSchmidtTruncationRequest,
  p: Result,
) {
  const c = p.certificate,
    fail = (reason: string) => ({ status: 'proof-mismatch' as const, reason, certificate: null });
  if (!c) return { status: 'producer-withheld' as const, certificate: null };
  try {
    const v = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h,
      N = r.crossingPairs,
      A = BigInt(r.relativeAmplitudeNumerator) ** 2n,
      B = BigInt(r.relativeAmplitudeDenominator) ** 2n,
      D = A + B;
    if (
      !Object.is(p.status, 'certified-exact-product-Gibbs-Schmidt-truncation') ||
      !Object.is(
        p.scope,
        'finite-exact-rational-product-crossing-pair-Schmidt-mass-rank-truncation',
      ) ||
      !v(N, 1, 10000) ||
      !v(r.relativeAmplitudeDenominator, 1, 1000000) ||
      !v(r.relativeAmplitudeNumerator, 0, r.relativeAmplitudeDenominator) ||
      !v(r.maximumDiscardedWeightDenominator, 1, 1000000000) ||
      !v(r.maximumDiscardedWeightNumerator, 0, r.maximumDiscardedWeightDenominator - 1) ||
      !v(r.maximumIntegerBits, 1, 1000000) ||
      !v(c.selectedShell, 0, N) ||
      !Object.is(c.oneCutMinimumEstablished, true) ||
      !Object.is(c.globalTensorNetworkRuntimeOrHardwareEstablished, false)
    )
      return fail('scope or bounds');
    const den = D ** BigInt(N);
    if (
      den.toString(2).length > r.maximumIntegerBits ||
      c.massDenominator !== String(den) ||
      c.singlePairDenominator !== String(D) ||
      JSON.stringify(c.singlePairSchmidtSquaredNumerators) !==
        JSON.stringify([String(B), String(A)]) ||
      c.fullSchmidtRank !== String(A === 0n ? 1n : 1n << BigInt(N))
    )
      return fail('Schmidt distribution identity');
    // Direct powers are intentionally limited to avoid huge repeated replay.
    if ((c.selectedShell + 1) * den.toString(2).length > 30000000)
      return {
        status: 'independent-Schmidt-shell-replay-work-withheld' as const,
        certificate: null,
      };
    let rank = 0n,
      kept = 0n,
      mult = 1n,
      last = 0n;
    const final = BigInt(c.selectedInFinalShell);
    for (let j = 0; j <= c.selectedShell; j++) {
      const weight = A ** BigInt(j) * B ** BigInt(N - j);
      const count = j === c.selectedShell ? final : mult;
      if (count < 1n || count > mult || weight === 0n) return fail('invalid selected shell count');
      rank += count;
      kept += count * weight;
      last = weight;
      mult = (mult * BigInt(N - j)) / BigInt(j + 1);
    }
    const ED = BigInt(r.maximumDiscardedWeightDenominator),
      EN = BigInt(r.maximumDiscardedWeightNumerator),
      target = den * (ED - EN);
    if (
      kept * ED < target ||
      (kept - last) * ED >= target ||
      c.minimumRetainedSchmidtRank !== String(rank) ||
      c.retainedMassNumerator !== String(kept) ||
      c.discardedMassNumerator !== String(den - kept) ||
      c.lastRetainedWeightNumerator !== String(last)
    )
      return fail('rank or retained mass not minimal');
    const { artifactDigest, ...payload } = c;
    if (
      createHash('sha256')
        .update(JSON.stringify([r, payload]))
        .digest('hex') !== artifactDigest
    )
      return fail('digest mismatch');
    return {
      status: 'verified-exact-product-Gibbs-Schmidt-truncation' as const,
      certificate: {
        artifactDigest,
        verifiedMinimumRank: String(rank),
        oneCutMinimumEstablished: true as const,
      },
    };
  } catch (e) {
    return fail(e instanceof Error ? e.message : 'invalid Schmidt proof');
  }
}
