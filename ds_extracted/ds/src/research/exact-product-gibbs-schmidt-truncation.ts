import { createHash } from 'node:crypto';
export interface ExactProductGibbsSchmidtTruncationRequest {
  readonly crossingPairs: number;
  /** Ratio of the two nonnegative Schmidt amplitudes per pair. */
  readonly relativeAmplitudeNumerator: number;
  readonly relativeAmplitudeDenominator: number;
  readonly maximumDiscardedWeightNumerator: number;
  readonly maximumDiscardedWeightDenominator: number;
  readonly maximumIntegerBits: number;
}
const valid = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
const bits = (x: bigint) => x.toString(2).length;
/** Exact rational two-amplitude commuting crossing-pair family underlying
 * arXiv:2612.48681v1 Theorem 4. Computes the minimum Schmidt rank retaining
 * a specified squared-weight mass, including partial degenerate shells.
 * This concerns one cut only, not a global MPO complexity guarantee. */
export function evaluateExactProductGibbsSchmidtTruncation(
  input: ExactProductGibbsSchmidtTruncationRequest,
) {
  const r = structuredClone(input),
    scope = 'finite-exact-rational-product-crossing-pair-Schmidt-mass-rank-truncation' as const,
    N = r.crossingPairs;
  if (
    !valid(N, 1, 10000) ||
    !valid(r.relativeAmplitudeDenominator, 1, 1000000) ||
    !valid(r.relativeAmplitudeNumerator, 0, r.relativeAmplitudeDenominator) ||
    !valid(r.maximumDiscardedWeightDenominator, 1, 1000000000) ||
    !valid(r.maximumDiscardedWeightNumerator, 0, r.maximumDiscardedWeightDenominator - 1) ||
    !valid(r.maximumIntegerBits, 1, 1000000)
  )
    throw new RangeError('Invalid product Gibbs truncation bounds');
  const A = BigInt(r.relativeAmplitudeNumerator) ** 2n,
    B = BigInt(r.relativeAmplitudeDenominator) ** 2n,
    D = A + B;
  if (N * Math.log2(Number(D)) > r.maximumIntegerBits)
    return { status: 'product-Gibbs-integer-budget-withheld' as const, scope, certificate: null };
  const den = D ** BigInt(N),
    eD = BigInt(r.maximumDiscardedWeightDenominator),
    eN = BigInt(r.maximumDiscardedWeightNumerator),
    target = den * (eD - eN);
  if (bits(den) > r.maximumIntegerBits)
    return { status: 'product-Gibbs-integer-budget-withheld' as const, scope, certificate: null };
  let kept = 0n,
    rank = 0n,
    multiplicity = 1n,
    weight = B ** BigInt(N),
    finalShell = -1,
    selectedInShell = 0n,
    lastWeight = 0n;
  for (let j = 0; j <= N; j++) {
    if (weight === 0n) break;
    const shell = multiplicity * weight;
    if ((kept + shell) * eD >= target) {
      const remaining = target - kept * eD,
        choose = (remaining + weight * eD - 1n) / (weight * eD);
      if (choose <= 0n || choose > multiplicity) throw new Error('Invalid terminal Schmidt shell');
      rank += choose;
      kept += choose * weight;
      finalShell = j;
      selectedInShell = choose;
      lastWeight = weight;
      break;
    }
    kept += shell;
    rank += multiplicity;
    multiplicity = (multiplicity * BigInt(N - j)) / BigInt(j + 1);
    weight = (weight * A) / B;
  }
  if (finalShell < 0 || kept * eD < target || (kept - lastWeight) * eD >= target)
    throw new Error('Truncation rank not minimal');
  const payload = {
    singlePairSchmidtSquaredNumerators: [String(B), String(A)],
    singlePairDenominator: String(D),
    fullSchmidtRank: String(A === 0n ? 1n : 1n << BigInt(N)),
    minimumRetainedSchmidtRank: String(rank),
    selectedShell: finalShell,
    selectedInFinalShell: String(selectedInShell),
    retainedMassNumerator: String(kept),
    massDenominator: String(den),
    discardedMassNumerator: String(den - kept),
    lastRetainedWeightNumerator: String(lastWeight),
    oneCutMinimumEstablished: true as const,
    globalTensorNetworkRuntimeOrHardwareEstablished: false as const,
  };
  return {
    status: 'certified-exact-product-Gibbs-Schmidt-truncation' as const,
    scope,
    certificate: {
      ...payload,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, payload]))
        .digest('hex'),
    },
  };
}
