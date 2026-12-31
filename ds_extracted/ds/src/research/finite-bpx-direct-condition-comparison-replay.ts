import { boundedComplexRational, serializeSignedRational } from './bounded-complex-rational.js';
import { verifyFiniteBpxDyadicSpectralBracket } from './finite-bpx-dyadic-spectral-search-replay.js';
import type { FiniteBpxDyadicSpectralSearchRequest } from './finite-bpx-dyadic-spectral-search.js';
import type { certifyFiniteBpxDirectConditionComparison } from './finite-bpx-direct-condition-comparison.js';
export type FiniteBpxDirectConditionComparisonReport = ReturnType<
  typeof certifyFiniteBpxDirectConditionComparison
>;
/** Independently use the boundary-edge count to reconstruct constant and
 * checkerboard Rayleigh quotients, and verify the full BPX spectrum bound.
 * Prove strict condition-number separation only, not a quantum speedup. */
export function verifyFiniteBpxDirectConditionComparison(
  input: FiniteBpxDyadicSpectralSearchRequest,
  claimed: FiniteBpxDirectConditionComparisonReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    A = boundedComplexRational(r.maxIntegerBits);
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    v = verifyFiniteBpxDyadicSpectralBracket(r, c.spectralSearchProof);
  if (!v.certificate)
    return { status: 'BPX-direct-condition-replay-withheld' as const, certificate: null };
  const grid = 2 ** r.finestLevel - 1,
    low = A.f(BigInt(2 * r.spatialDimension), BigInt(grid)),
    high = A.sub(A.f(BigInt(4 * r.spatialDimension)), low),
    direct = A.f(BigInt(2 * grid - 1)),
    bound = v.certificate.positiveSpectrumConditionUpper,
    bpx = A.pc({
      realNumerator: bound.numerator,
      imaginaryNumerator: 0,
      denominator: bound.denominator,
    }).re,
    improve = bpx.n * direct.d < direct.n * bpx.d;
  if (
    JSON.stringify([
      c.independentSearchReplay,
      c.directConstantRayleigh,
      c.directCheckerboardRayleigh,
      c.directConditionLower,
      c.bpxPositiveConditionUpper,
      c.strictConditionImprovementEstablished,
      c.endToEndQuantumSpeedupEstablished,
      c.hardwareExecuted,
    ]) !==
    JSON.stringify([
      v,
      serializeSignedRational(low),
      serializeSignedRational(high),
      serializeSignedRational(direct),
      bound,
      improve,
      false,
      false,
    ])
  )
    return { status: 'proof-mismatch' as const, certificate: null };
  return {
    status: 'verified-finite-BPX-direct-condition-comparison' as const,
    certificate: {
      directConditionLower: serializeSignedRational(direct),
      bpxPositiveConditionUpper: bound,
      strictConditionImprovementEstablished: improve,
      endToEndQuantumSpeedupEstablished: false as const,
    },
  };
}
