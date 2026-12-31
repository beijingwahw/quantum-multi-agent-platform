import { createHash } from 'node:crypto';
export interface FiniteThetaCacheAngleCountBoundRequest {
  /** Target approximation epsilon = 2^(-precisionBits), exact dyadic. */
  readonly precisionBits: number;
  readonly proposedOnlineTCount: number;
}
/** Theorem 1 spectral-count necessary condition for coverage of every
 * angle by unitary Clifford+T exact-return catalysts. The upper bound
 * on the covered fraction is min(1,2^(E(t)-precisionBits)); no individual
 * angle exclusion and no sufficient construction are inferred. */
export function certifyFiniteThetaCacheAngleCountBound(
  input: FiniteThetaCacheAngleCountBoundRequest,
) {
  const r = structuredClone(input),
    scope =
      'dyadic-precision-unitary-Clifford-T-universal-angle-coverage-necessary-count-bound' as const,
    safe = (x: number, min: number, max: number) => Number.isSafeInteger(x) && x >= min && x <= max;
  if (!safe(r.precisionBits, 1, 1000000000) || !safe(r.proposedOnlineTCount, 0, 1000000000))
    throw new RangeError('Invalid finite theta cache angle count declaration');
  const p = BigInt(r.precisionBits),
    E = (t: bigint) => (t * (t + 1n)) / 2n + 2n * t + 3n;
  let lo = 0n,
    hi = p;
  while (lo < hi) {
    const m = (lo + hi) / 2n;
    if (E(m) < p) lo = m + 1n;
    else hi = m;
  }
  const exponent = E(BigInt(r.proposedOnlineTCount)),
    deficit = p > exponent ? p - exponent : 0n,
    certificate = {
      spectralCountUpperPowerOfTwoExponent: String(exponent),
      coveredAngleFractionUpperPowerOfTwoNegativeExponent: String(deficit),
      universalAngleCoverageExcludedByCount: deficit > 0n,
      necessaryWorstAngleOnlineTCountLowerBound: String(lo),
      individualAngleLowerBoundEstablished: false as const,
      universalAngleCoverageSufficiencyEstablished: false as const,
      offlinePreparationCostIncluded: false as const,
      measurementOrFallbackIncluded: false as const,
    };
  return {
    status: 'certified-dyadic-theta-cache-angle-count-bound' as const,
    scope,
    certificate: {
      ...certificate,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, certificate]))
        .digest('hex'),
    },
  };
}
