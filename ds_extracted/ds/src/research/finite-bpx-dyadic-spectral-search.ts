import { boundedComplexRational, serializeSignedRational } from './bounded-complex-rational.js';
import { certifyExactHermitianPsdFactor } from './exact-hermitian-psd-factor.js';
import { verifyExactHermitianPsdFactor } from './exact-hermitian-psd-factor-replay.js';
import {
  certifyFiniteBpxDiscreteSpectralBracket,
  type FiniteBpxDiscreteSpectralBracketRequest,
} from './finite-bpx-discrete-spectral-bracket.js';
import { verifyFiniteBpxDiscreteSpectralBracket } from './finite-bpx-discrete-spectral-bracket-replay.js';
export interface FiniteBpxDyadicSpectralSearchRequest extends Omit<
  FiniteBpxDiscreteSpectralBracketRequest,
  'lambdaLower' | 'lambdaUpper'
> {
  readonly dyadicBits: number;
  readonly maxPsdChecks: number;
}
/** Tighten a conservatively seeded exact BPX bracket using bounded dyadic
 * monotone PSD trials on the independently admitted K^-1 and R. Every
 * accepted replacement is verified. Budget exhaustion retains the last
 * verified bracket; no search trace or grid-optimality claim is made. */
export function searchFiniteBpxDyadicSpectralBracket(input: FiniteBpxDyadicSpectralSearchRequest) {
  const r = structuredClone(input),
    A = boundedComplexRational(r.maxIntegerBits),
    scope = 'bounded-dyadic-BPX-positive-spectrum-bracket-search' as const;
  if (
    !Number.isSafeInteger(r.dyadicBits) ||
    r.dyadicBits < 3 ||
    r.dyadicBits > 12 ||
    !Number.isSafeInteger(r.maxPsdChecks) ||
    r.maxPsdChecks < 1 ||
    r.maxPsdChecks > 64
  )
    throw new RangeError('Invalid BPX dyadic spectral search');
  const base = {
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
    seed = certifyFiniteBpxDiscreteSpectralBracket(seedRequest),
    sv = verifyFiniteBpxDiscreteSpectralBracket(seedRequest, seed);
  if (!seed.certificate || !sv.certificate)
    return { status: 'BPX-dyadic-search-seed-withheld' as const, scope, certificate: null };
  const unit = 1n << BigInt(r.dyadicBits),
    R = seed.certificate.dimensionlessBpx.map((row) => row.map((x) => A.pc(x).re)),
    KI = seed.certificate.laplacianInverse.map((row) => row.map((x) => A.pc(x).re));
  let lower = unit / 8n,
    upper = BigInt(24 * r.spatialDimension) * unit,
    checks = 0;
  try {
    function test(value: bigint, side: 'lower' | 'upper') {
      checks++;
      const matrix = R.map((row, i) =>
          row.map((x, j) => {
            const e = A.sub(x, A.scale(KI[i]![j]!, value, unit)),
              v = side === 'lower' ? e : A.neg(e);
            return {
              realNumerator: v.n.toString(),
              imaginaryNumerator: '0',
              denominator: v.d.toString(),
            };
          }),
        ),
        req = { matrix, maxIntegerBits: r.maxIntegerBits },
        p = certifyExactHermitianPsdFactor(req);
      if (verifyExactHermitianPsdFactor(req, p).certificate) return 'admitted' as const;
      if (p.status === 'matrix-not-positive-semidefinite') return 'excluded' as const;
      return 'unresolved' as const;
    }
    let lo = lower,
      hi = upper;
    while (lo < hi && checks < r.maxPsdChecks) {
      const mid = (lo + hi + 1n) / 2n,
        decision = test(mid, 'lower');
      if (decision === 'admitted') {
        lo = mid;
        lower = mid;
      } else if (decision === 'excluded') hi = mid - 1n;
      else break;
    }
    lo = lower;
    hi = upper;
    while (lo < hi && checks < r.maxPsdChecks) {
      const mid = (lo + hi) / 2n,
        decision = test(mid, 'upper');
      if (decision === 'admitted') {
        hi = mid;
        upper = mid;
      } else if (decision === 'excluded') lo = mid + 1n;
      else break;
    }
    const finalRequest = {
        ...base,
        lambdaLower: serializeSignedRational(A.f(lower, unit)),
        lambdaUpper: serializeSignedRational(A.f(upper, unit)),
      },
      proof = certifyFiniteBpxDiscreteSpectralBracket(finalRequest),
      v = verifyFiniteBpxDiscreteSpectralBracket(finalRequest, proof);
    if (!v.certificate)
      return {
        status: 'BPX-dyadic-search-final-proof-withheld' as const,
        scope,
        certificate: null,
      };
    return {
      status: 'certified-BPX-dyadic-spectral-bracket-search' as const,
      scope,
      certificate: {
        seedProof: seed,
        seedReplay: sv,
        finalRequest,
        finalProof: proof,
        finalReplay: v,
        psdChecks: checks,
        lambdaLower: finalRequest.lambdaLower,
        lambdaUpper: finalRequest.lambdaUpper,
        positiveSpectrumConditionUpper: v.certificate.positiveSpectrumConditionUpper,
        gridOptimalityEstablished: false as const,
        searchTraceIndependentlyReplayed: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'BPX-dyadic-search-integer-budget-exhausted' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
