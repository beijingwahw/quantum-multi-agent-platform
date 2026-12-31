import { boundedComplexRational } from './bounded-complex-rational.js';
import { verifyFiniteBpxDiscreteSpectralBracket } from './finite-bpx-discrete-spectral-bracket-replay.js';
import type {
  FiniteBpxDyadicSpectralSearchRequest,
  searchFiniteBpxDyadicSpectralBracket,
} from './finite-bpx-dyadic-spectral-search.js';
export type FiniteBpxDyadicSpectralSearchReport = ReturnType<
  typeof searchFiniteBpxDyadicSpectralBracket
>;
/** Replay conservative seed and final bracket exactly; check nested
 * dyadic bounds and bounded telemetry. The trial search trace and grid
 * optimality are explicitly not certified. */
export function verifyFiniteBpxDyadicSpectralBracket(
  input: FiniteBpxDyadicSpectralSearchRequest,
  claimed: FiniteBpxDyadicSpectralSearchReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    A = boundedComplexRational(r.maxIntegerBits);
  if (
    !Number.isSafeInteger(r.dyadicBits) ||
    r.dyadicBits < 3 ||
    r.dyadicBits > 12 ||
    !Number.isSafeInteger(r.maxPsdChecks) ||
    r.maxPsdChecks < 1 ||
    r.maxPsdChecks > 64
  )
    throw new RangeError('Invalid BPX spectral search replay');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    base = {
      spatialDimension: r.spatialDimension,
      finestLevel: r.finestLevel,
      maxFineNodes: r.maxFineNodes,
      maxIntegerBits: r.maxIntegerBits,
    },
    seedRequest = {
      ...base,
      lambdaLower: { numerator: 1, denominator: 8 },
      lambdaUpper: { numerator: 24 * r.spatialDimension, denominator: 1 },
    },
    sv = verifyFiniteBpxDiscreteSpectralBracket(seedRequest, c.seedProof);
  if (!sv.certificate) return mismatch('conservative seed replay withheld');
  const req = { ...base, lambdaLower: c.lambdaLower, lambdaUpper: c.lambdaUpper };
  if (
    JSON.stringify(req) !== JSON.stringify(c.finalRequest) ||
    !Number.isSafeInteger(c.psdChecks) ||
    c.psdChecks < 1 ||
    c.psdChecks > r.maxPsdChecks
  )
    return mismatch('final request binding or PSD telemetry differs');
  const v = verifyFiniteBpxDiscreteSpectralBracket(req, c.finalProof),
    f = (x: { numerator: number | string; denominator: number | string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re;
  if (!v.certificate) return mismatch('final finite spectral bracket replay withheld');
  try {
    const lo = f(c.lambdaLower),
      hi = f(c.lambdaUpper),
      unit = 1n << BigInt(r.dyadicBits);
    if (
      lo.n * 8n < lo.d ||
      hi.n > BigInt(24 * r.spatialDimension) * hi.d ||
      (lo.n * unit) % lo.d !== 0n ||
      (hi.n * unit) % hi.d !== 0n ||
      JSON.stringify([
        c.seedReplay,
        c.finalReplay,
        c.positiveSpectrumConditionUpper,
        c.gridOptimalityEstablished,
        c.searchTraceIndependentlyReplayed,
      ]) !== JSON.stringify([sv, v, v.certificate.positiveSpectrumConditionUpper, false, false])
    )
      return mismatch('nested dyadic bracket or search scope differs');
    return {
      status: 'verified-BPX-dyadic-spectral-bracket-search' as const,
      certificate: {
        lambdaLower: c.lambdaLower,
        lambdaUpper: c.lambdaUpper,
        positiveSpectrumConditionUpper: v.certificate.positiveSpectrumConditionUpper,
        gridOptimalityEstablished: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'BPX-dyadic-search-replay-integer-budget-exhausted' as const,
        certificate: null,
      };
    throw e;
  }
}
