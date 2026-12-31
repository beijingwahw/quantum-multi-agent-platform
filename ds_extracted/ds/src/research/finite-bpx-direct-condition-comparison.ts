import { boundedComplexRational, serializeSignedRational } from './bounded-complex-rational.js';
import {
  searchFiniteBpxDyadicSpectralBracket,
  type FiniteBpxDyadicSpectralSearchRequest,
} from './finite-bpx-dyadic-spectral-search.js';
import { verifyFiniteBpxDyadicSpectralBracket } from './finite-bpx-dyadic-spectral-search-replay.js';
/** Use exact constant and checkerboard Rayleigh witnesses to lower-bound
 * the unpreconditioned Dirichlet Laplacian condition number. Compare with
 * the independently proved positive-spectrum BPX upper bound. Strict
 * separation certifies condition improvement, not end-to-end speedup. */
export function certifyFiniteBpxDirectConditionComparison(
  input: FiniteBpxDyadicSpectralSearchRequest,
) {
  const r = structuredClone(input),
    A = boundedComplexRational(r.maxIntegerBits),
    scope = 'finite-BPX-vs-direct-condition-bound-comparison' as const,
    p = searchFiniteBpxDyadicSpectralBracket(r),
    v = verifyFiniteBpxDyadicSpectralBracket(r, p);
  if (!p.certificate || !v.certificate || !p.certificate.finalProof.certificate)
    return { status: 'BPX-direct-condition-proof-withheld' as const, scope, certificate: null };
  const K = p.certificate.finalProof.certificate.dimensionlessLaplacian.map((row) =>
      row.map((x) => A.pc(x).re),
    ),
    N = K.length,
    grid = 2 ** r.finestLevel - 1,
    signs = Array.from({ length: N }, (_, i) => {
      let parity = 0;
      for (let k = 0; k < r.spatialDimension; k++) parity += Math.floor(i / grid ** k) % grid;
      return parity % 2 ? -1n : 1n;
    });
  try {
    let constant = A.f(0n),
      checker = A.f(0n);
    for (let i = 0; i < N; i++)
      for (let j = 0; j < N; j++) {
        const x = K[i]![j]!;
        constant = A.add(constant, x);
        checker = A.add(checker, A.scale(x, signs[i]! * signs[j]!));
      }
    const low = A.scale(constant, 1n, BigInt(N)),
      high = A.scale(checker, 1n, BigInt(N)),
      direct = A.scale(high, low.d, low.n),
      bound = v.certificate.positiveSpectrumConditionUpper,
      bpx = A.pc({
        realNumerator: bound.numerator,
        imaginaryNumerator: 0,
        denominator: bound.denominator,
      }).re;
    return {
      status: 'certified-finite-BPX-direct-condition-comparison' as const,
      scope,
      certificate: {
        spectralSearchProof: p,
        independentSearchReplay: v,
        directConstantRayleigh: serializeSignedRational(low),
        directCheckerboardRayleigh: serializeSignedRational(high),
        directConditionLower: serializeSignedRational(direct),
        bpxPositiveConditionUpper: bound,
        strictConditionImprovementEstablished: bpx.n * direct.d < direct.n * bpx.d,
        endToEndQuantumSpeedupEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'BPX-direct-condition-integer-budget-exhausted' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
