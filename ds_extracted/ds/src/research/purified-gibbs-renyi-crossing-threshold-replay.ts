import { createHash } from 'node:crypto';
import type {
  PurifiedGibbsRenyiCrossingThresholdRequest,
  evaluatePurifiedGibbsRenyiCrossingThreshold,
} from './purified-gibbs-renyi-crossing-threshold.js';
type Result = ReturnType<typeof evaluatePurifiedGibbsRenyiCrossingThreshold>;
/** Alternate pair eigenvalues derived from sinh²(x)/cosh(2x).
 * Small populations are checked by explicit finite product Schmidt
 * spectra; large populations use log-domain independent binary entropy
 * evaluation. This is numerical agreement, not interval proof. */
export function verifyPurifiedGibbsRenyiCrossingThreshold(
  r: PurifiedGibbsRenyiCrossingThresholdRequest,
  p: Result,
) {
  const c = p.certificate,
    fail = (reason: string) => ({ status: 'proof-mismatch' as const, reason, certificate: null });
  try {
    const h = r.betaTimesTotalCrossingStrength;
    if (
      !Object.is(p.status, 'evaluated-purified-Gibbs-renyi-crossing-threshold') ||
      !Object.is(
        p.scope,
        'finite-numerical-purified-Gibbs-crossing-pair-Renyi-threshold-profile',
      ) ||
      !Number.isFinite(h) ||
      h < 0 ||
      h > 100000 ||
      r.pairCounts.length < 1 ||
      r.pairCounts.length > 128 ||
      r.orders.length < 1 ||
      r.orders.length > 64 ||
      new Set(r.pairCounts).size !== r.pairCounts.length ||
      new Set(r.orders).size !== r.orders.length ||
      r.pairCounts.some((x) => !Number.isSafeInteger(x) || x < 1 || x > 10000000) ||
      r.orders.some((x) => x !== 'infinity' && (!Number.isFinite(x) || x < 0.001 || x > 1000)) ||
      c.rows.length !== r.pairCounts.length ||
      !Object.is(c.numericalValuesNotRigorousEnclosures, true) ||
      !Object.is(c.globalTensorNetworkRuntimeOrHardwareEstablished, false)
    )
      return fail('scope or bounds');
    const close = (a: number, b: number, scale = 1) =>
      Number.isFinite(a) &&
      Number.isFinite(b) &&
      Math.abs(a - b) <= 1e-8 * Math.max(scale, Math.abs(a), Math.abs(b));
    if (
      c.halfRenyiUniformUpperNats !== h ||
      c.lowOrderStrengthOnlyBoundInvalidInGeneral !==
        r.orders.some((x) => x !== 'infinity' && x < 0.5)
    )
      return fail('threshold summary mismatch');
    for (const [i, N] of r.pairCounts.entries()) {
      const row = c.rows[i]!,
        x = h / N,
        q =
          x < 1
            ? Math.sinh(x / 2) ** 2 / Math.cosh(x)
            : 0.5 - Math.exp(-x) / (1 + Math.exp(-2 * x)),
        logP = Math.log1p(-q),
        logQ = q === 0 ? -Infinity : Math.log(q);
      if (
        row.pairs !== N ||
        row.physicalQubits !== 2 * N ||
        !close(row.perPairBetaStrength, x) ||
        !close(row.smallSchmidtSquared, q) ||
        row.exactRankPowerOfTwo !== (h === 0 ? 0 : N) ||
        row.values.length !== r.orders.length
      )
        return fail('pair spectrum mismatch');
      const entropy = (a: number | 'infinity') => {
        if (q === 0) return 0;
        if (a === 'infinity') return -N * logP;
        if (N <= 10 && Math.abs(a - 1) > 1e-5) {
          const weights = Array.from({ length: 2 ** N }, (_, mask) => {
            let count = 0;
            while (mask) {
              count += mask & 1;
              mask >>= 1;
            }
            return q ** count * (1 - q) ** (N - count);
          });
          return Math.log(weights.reduce((s, x) => s + x ** a, 0)) / (1 - a);
        }
        if (a === 1) return -N * ((1 - q) * logP + q * logQ);
        if (Math.abs(a - 1) < 0.01)
          return (
            (N *
              Math.log1p((1 - q) * Math.expm1((a - 1) * logP) + q * Math.expm1((a - 1) * logQ))) /
            (1 - a)
          );
        return (N * (a * logP + Math.log1p(Math.exp(a * (logQ - logP))))) / (1 - a);
      };
      if (
        !close(row.halfRenyiNats, entropy(0.5), h) ||
        row.halfRenyiNats > h + 1e-8 * Math.max(1, h)
      )
        return fail('half Renyi bound mismatch');
      for (const [j, a] of r.orders.entries()) {
        const z = row.values[j]!;
        if (
          z.order !== a ||
          z.strengthOnlyTheoremDomain !== (a === 'infinity' || a >= 0.5) ||
          !close(z.entropyNats, entropy(a))
        )
          return fail('Renyi order or value mismatch');
      }
    }
    const { artifactDigest, ...payload } = c;
    if (
      createHash('sha256')
        .update(JSON.stringify([r, payload]))
        .digest('hex') !== artifactDigest
    )
      return fail('digest mismatch');
    return {
      status: 'verified-purified-Gibbs-renyi-threshold-numerically' as const,
      certificate: {
        artifactDigest,
        verifiedPairCounts: c.rows.length,
        numericalNotRigorous: true as const,
      },
    };
  } catch (e) {
    return fail(e instanceof Error ? e.message : 'invalid threshold proof');
  }
}
