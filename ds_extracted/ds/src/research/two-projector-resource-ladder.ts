import { boundedComplexRational, serializeSignedRational } from './bounded-complex-rational.js';
export interface TwoProjectorResourceRequest {
  readonly overlapSquaredNumerator: number;
  readonly overlapSquaredDenominator: number;
  readonly particles: number;
  readonly referenceAvailable: boolean;
  readonly conjugateProbeAvailable: boolean;
  readonly jointReadoutAvailable: boolean;
  readonly particleLabelsAvailable: boolean;
  readonly bellProbeAvailable: boolean;
}
const int = (x: number, lo: number, hi: number) => Number.isSafeInteger(x) && x >= lo && x <= hi;
function sqrtFloor(x: bigint) {
  if (x < 2n) return x;
  let y = 1n << BigInt(Math.ceil(x.toString(2).length / 2));
  for (;;) {
    const next = (y + x / y) >> 1n;
    if (next >= y) return y;
    y = next;
  }
}
/** Exact two-projector resource-ladder domains, arXiv:2612.46821v1
 * Eq.39–45 and Eq.49. Uses overlap squared, not a rounded square root.
 * Probe compatibility is separate from the required entangling readout
 * and particle-label resources. Bell rung is scoped to two particles.
 */
export function certifyTwoProjectorResourceLadder(r: TwoProjectorResourceRequest) {
  const d = r.overlapSquaredDenominator,
    n = r.overlapSquaredNumerator,
    N = r.particles;
  if (
    !int(d, 1, 1_000_000_000) ||
    !int(n, 0, d - 1) ||
    !int(N, 1, 1000000) ||
    [
      r.referenceAvailable,
      r.conjugateProbeAvailable,
      r.jointReadoutAvailable,
      r.particleLabelsAvailable,
      r.bellProbeAvailable,
    ].some((x: unknown) => typeof x !== 'boolean')
  )
    throw new RangeError('Invalid two-projector ladder model');
  const D = BigInt(d),
    p = BigInt(n),
    particles = BigInt(N),
    Q = boundedComplexRational(1024),
    ser = serializeSignedRational;
  const quarter = 4n * p === D,
    half = 2n * p === D,
    inside = 4n * p >= D && 2n * p <= D;
  const single = {
    compatible: quarter && r.referenceAvailable,
    referenceWeight: quarter ? ser(Q.f(1n, 3n)) : null,
    fundamentalProductTraceInverse:
      quarter && r.referenceAvailable ? ser(Q.f(2n, particles)) : null,
  };
  const even = N % 2 === 0,
    referenceNeeded = inside && !half;
  let product = null;
  if (inside && even && r.conjugateProbeAvailable && (!referenceNeeded || r.referenceAvailable)) {
    const ref = Q.f(D - 2n * p, 2n * (D - p)),
      curvatureSquared = Q.f(4n * p - D, D),
      rad = Q.f(2n * D - 4n * p, D),
      S = 1_000_000_000n;
    const x = rad.n * S * S,
      lo = sqrtFloor(x / rad.d),
      hi = lo * lo * rad.d === x ? lo : lo + 1n;
    const localLower = Q.f(S + lo, 2n * S),
      localUpper = Q.f(S + hi, 2n * S);
    const attained = quarter || (r.jointReadoutAvailable && r.particleLabelsAvailable);
    product = {
      referenceWeight: ser(ref),
      individualCurvatureSquared: ser(curvatureSquared),
      pairedCurvatureExactlyZero: true as const,
      productQfimDiagonal: N,
      idealTraceInverse: ser(Q.f(2n, particles)),
      jointReadoutRequired: !quarter,
      fullReadoutAvailable: attained,
      localInformationFraction: { lower: ser(localLower), upper: ser(localUpper) },
      localReadoutTraceInverse: {
        lower: ser(Q.f(2n * localUpper.d, particles * localUpper.n)),
        upper: ser(Q.f(2n * localLower.d, particles * localLower.n)),
      },
    };
  }
  let bell = null;
  if (N === 2 && 2n * p >= D && r.bellProbeAvailable) {
    const cross = Q.f(4n * (2n * p - D), D);
    bell = {
      qfim: [
        [ser(Q.f(4n)), ser(cross)],
        [ser(cross), ser(Q.f(4n))],
      ],
      traceInverse: ser(Q.f(D * D, 8n * p * (D - p))),
      fullCompatibilityAtOrthogonalAxes: half,
      explicitOptimalReadoutAvailable: half && r.jointReadoutAvailable,
    };
  }
  return {
    overlapSquared: ser(Q.f(p, D)),
    singleReference: single,
    conjugateProduct: product,
    entangledTwoParticleBell: bell,
    scope: 'analytic-two-projector-resource-ladder-not-hardware-estimation' as const,
  };
}
