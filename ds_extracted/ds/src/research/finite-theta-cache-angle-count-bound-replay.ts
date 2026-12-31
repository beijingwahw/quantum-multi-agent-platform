import { createHash } from 'node:crypto';
import type {
  FiniteThetaCacheAngleCountBoundRequest,
  certifyFiniteThetaCacheAngleCountBound,
} from './finite-theta-cache-angle-count-bound.js';
export type FiniteThetaCacheAngleCountBoundReport = ReturnType<
  typeof certifyFiniteThetaCacheAngleCountBound
>;
/** Replay minimal integer boundary using exact monotone inequalities,
 * not the producer's bisection. */
export function verifyFiniteThetaCacheAngleCountBound(
  input: FiniteThetaCacheAngleCountBoundRequest,
  claimed: FiniteThetaCacheAngleCountBoundReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  try {
    const safe = (x: number, min: number) => Number.isSafeInteger(x) && x >= min && x <= 1000000000;
    if (
      !safe(r.precisionBits, 1) ||
      !safe(r.proposedOnlineTCount, 0) ||
      !/^(0|[1-9][0-9]{0,9})$/.test(c.necessaryWorstAngleOnlineTCountLowerBound)
    )
      return mismatch('Original theta cache count inputs invalid');
    const bits = BigInt(r.precisionBits),
      t = BigInt(r.proposedOnlineTCount),
      lower = BigInt(c.necessaryWorstAngleOnlineTCountLowerBound),
      E = (v: bigint) => (v * v + 5n * v + 6n) / 2n;
    if (lower > bits || E(lower) < bits || (lower > 0n && E(lower - 1n) >= bits))
      return mismatch('Original theta cache necessary integer boundary not minimal');
    const exponent = E(t),
      deficit = bits > exponent ? bits - exponent : 0n,
      expected = {
        spectralCountUpperPowerOfTwoExponent: String(exponent),
        coveredAngleFractionUpperPowerOfTwoNegativeExponent: String(deficit),
        universalAngleCoverageExcludedByCount: deficit > 0n,
        necessaryWorstAngleOnlineTCountLowerBound: String(lower),
        individualAngleLowerBoundEstablished: false as const,
        universalAngleCoverageSufficiencyEstablished: false as const,
        offlinePreparationCostIncluded: false as const,
        measurementOrFallbackIncluded: false as const,
      },
      digest = createHash('sha256')
        .update(JSON.stringify([r, expected]))
        .digest('hex');
    if (
      !Object.is(p.status, 'certified-dyadic-theta-cache-angle-count-bound') ||
      !Object.is(
        p.scope,
        'dyadic-precision-unitary-Clifford-T-universal-angle-coverage-necessary-count-bound',
      ) ||
      JSON.stringify(c) !== JSON.stringify({ ...expected, artifactDigest: digest })
    )
      return mismatch('Original theta cache count certificate differs');
    return {
      status: 'verified-dyadic-theta-cache-angle-count-bound' as const,
      certificate: { ...expected, artifactDigest: digest },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
