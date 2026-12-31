import { createHash } from 'node:crypto';
export interface PurifiedGibbsRenyiCrossingThresholdRequest {
  readonly betaTimesTotalCrossingStrength: number;
  readonly pairCounts: readonly number[];
  readonly orders: ReadonlyArray<number | 'infinity'>;
}
const valid = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
const logCosh = (x: number) =>
  x < 0.5 ? Math.log1p(2 * Math.sinh(x / 2) ** 2) : x + Math.log1p(Math.exp(-2 * x)) - Math.log(2);
/** Numerically evaluate the explicit weak-crossing-pair family from
 * arXiv:2612.48681v1 Theorem 4. Fixed total boundary strength is not a
 * universal Rényi bound for orders below 1/2. Natural-log entropy. */
export function evaluatePurifiedGibbsRenyiCrossingThreshold(
  input: PurifiedGibbsRenyiCrossingThresholdRequest,
) {
  const r = structuredClone(input),
    scope = 'finite-numerical-purified-Gibbs-crossing-pair-Renyi-threshold-profile' as const,
    h = r.betaTimesTotalCrossingStrength;
  if (
    !Number.isFinite(h) ||
    h < 0 ||
    h > 100000 ||
    r.pairCounts.length < 1 ||
    r.pairCounts.length > 128 ||
    r.pairCounts.some((x) => !valid(x, 1, 10000000)) ||
    new Set(r.pairCounts).size !== r.pairCounts.length ||
    r.orders.length < 1 ||
    r.orders.length > 64 ||
    r.orders.some((x) => x !== 'infinity' && (!Number.isFinite(x) || x < 0.001 || x > 1000)) ||
    new Set(r.orders).size !== r.orders.length
  )
    throw new RangeError('Invalid finite crossing-pair Renyi profile');
  const rows = r.pairCounts.map((N) => {
    const ratio = Math.tanh(h / (2 * N)),
      q = (ratio * ratio) / (1 + ratio * ratio),
      logP = -Math.log1p(ratio * ratio),
      logQ = q === 0 ? -Infinity : 2 * Math.log(ratio) + logP;
    const entropy = (a: number | 'infinity') => {
      if (q === 0) return 0;
      if (a === 'infinity') return -N * logP;
      if (a === 1) return -N * ((1 - q) * logP + q * logQ);
      if (a === 0.5) return h - N * logCosh(h / N);
      if (Math.abs(a - 1) < 0.001)
        return (
          (N * Math.log1p((1 - q) * Math.expm1((a - 1) * logP) + q * Math.expm1((a - 1) * logQ))) /
          (1 - a)
        );
      return (N * (a * logP + Math.log1p(Math.exp(a * (logQ - logP))))) / (1 - a);
    };
    const values = r.orders.map((order) => ({
      order,
      entropyNats: entropy(order),
      strengthOnlyTheoremDomain: order === 'infinity' || order >= 0.5,
    }));
    if (values.some((x) => !Number.isFinite(x.entropyNats) || x.entropyNats < -1e-8))
      throw new Error('Invalid numerical entropy');
    return {
      pairs: N,
      physicalQubits: 2 * N,
      perPairBetaStrength: h / N,
      smallSchmidtSquared: q,
      exactRankPowerOfTwo: h === 0 ? 0 : N,
      halfRenyiNats: h - N * logCosh(h / N),
      values,
    };
  });
  const payload = {
    rows,
    halfRenyiUniformUpperNats: h,
    lowOrderStrengthOnlyBoundInvalidInGeneral: r.orders.some((x) => x !== 'infinity' && x < 0.5),
    numericalValuesNotRigorousEnclosures: true as const,
    globalTensorNetworkRuntimeOrHardwareEstablished: false as const,
  };
  return {
    status: 'evaluated-purified-Gibbs-renyi-crossing-threshold' as const,
    scope,
    certificate: {
      ...payload,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, payload]))
        .digest('hex'),
    },
  };
}
