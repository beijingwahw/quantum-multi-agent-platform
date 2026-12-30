import { boundedComplexRational, serializeSignedRational } from './bounded-complex-rational.js';
export interface WeylRationalInterval {
  readonly lower: number;
  readonly upper: number;
  readonly denominator: number;
  /** Declared joint confidence failure budget for the entire interval. */
  readonly failureNumerator: number;
  readonly failureDenominator: number;
}
export interface WeylComplexBox {
  readonly realLower: number;
  readonly realUpper: number;
  readonly imagLower: number;
  readonly imagUpper: number;
  readonly denominator: number;
  /** Declared simultaneous confidence failure budget for both coordinates. */
  readonly failureNumerator: number;
  readonly failureDenominator: number;
}
export interface GkpWeylPlateauRequest {
  readonly contextId: string;
  /** Bounds in units of pi for the two local symplectic products. */
  readonly thetaAOverPi: WeylRationalInterval;
  readonly thetaBOverPi: WeylRationalInterval;
  readonly first: WeylComplexBox;
  readonly second: WeylComplexBox;
}
const int = (v: number, lo: number, hi: number) => Number.isSafeInteger(v) && v >= lo && v <= hi;
const abs = (x: bigint) => (x < 0n ? -x : x);
/** arXiv:2612.45406v1 Thms. 5,6 Eq.59 and PPT equality Eq.107.
 * Both positive local products must lie in the proved [pi/2,pi] plateau.
 * No infinitesimal-displacement approximation and no reconstructed state:
 * only the declared simultaneous boxes and exact radical comparison.
 */
export function certifyGkpWeylPlateau(r: GkpWeylPlateauRequest) {
  if (typeof r.contextId !== 'string' || !r.contextId.trim())
    throw new RangeError('Invalid Weyl witness context');
  const Q = boundedComplexRational(1024),
    zero = Q.f(0n),
    one = Q.f(1n);
  const failure = (x: { failureNumerator: number; failureDenominator: number }) => {
    if (
      !int(x.failureDenominator, 1, 1_000_000_000) ||
      !int(x.failureNumerator, 0, x.failureDenominator)
    )
      throw new RangeError('Invalid Weyl confidence allocation');
    return Q.f(BigInt(x.failureNumerator), BigInt(x.failureDenominator));
  };
  const checkInterval = (x: WeylRationalInterval) => {
    if (
      !int(x.denominator, 1, 1_000_000_000) ||
      !int(x.lower, -1_000_000_000, 1_000_000_000) ||
      !int(x.upper, x.lower, 1_000_000_000)
    )
      throw new RangeError('Invalid local symplectic interval');
    return {
      plateau: 2n * BigInt(x.lower) >= BigInt(x.denominator) && x.upper <= x.denominator,
      exactPi: x.lower === x.denominator && x.upper === x.denominator,
    };
  };
  const a = checkInterval(r.thetaAOverPi),
    b = checkInterval(r.thetaBOverPi);
  const normLower = (x: WeylComplexBox) => {
    const d = x.denominator;
    if (
      !int(d, 1, 1_000_000_000) ||
      !int(x.realLower, -d, d) ||
      !int(x.realUpper, x.realLower, d) ||
      !int(x.imagLower, -d, d) ||
      !int(x.imagUpper, x.imagLower, d)
    )
      throw new RangeError('Invalid complex characteristic-function box');
    const closest = (lo: number, hi: number) =>
      lo <= 0 && hi >= 0
        ? 0n
        : abs(BigInt(lo)) < abs(BigInt(hi))
          ? abs(BigInt(lo))
          : abs(BigInt(hi));
    const s = closest(x.realLower, x.realUpper) ** 2n + closest(x.imagLower, x.imagUpper) ** 2n;
    if (s > BigInt(d) ** 2n)
      throw new RangeError('Characteristic-function box misses the unit disk');
    return Q.f(s, BigInt(d) ** 2n);
  };
  const u = normLower(r.first),
    v = normLower(r.second);
  const sumFailure = [r.first, r.second, r.thetaAOverPi, r.thetaBOverPi]
    .map(failure)
    .reduce(Q.add, zero);
  const confidence = sumFailure.n >= sumFailure.d ? zero : Q.sub(one, sumFailure);
  // Compare sqrt(u)+sqrt(v)>1 exactly. If u+v<=1, squaring the
  // nonnegative remaining side yields 4uv>(1-u-v)^2.
  const gap = Q.sub(one, Q.add(u, v)),
    lhs = Q.scale(Q.mul(u, v), 4n),
    rhs = Q.mul(gap, gap);
  const exceeds = gap.n < 0n || lhs.n * rhs.d > rhs.n * lhs.d;
  const common = {
    contextId: r.contextId,
    minimumSquaredModuli: [serializeSignedRational(u), serializeSignedRational(v)],
    jointConfidenceLower: serializeSignedRational(confidence),
  };
  if (!a.plateau || !b.plateau)
    return {
      ...common,
      status: 'outside-proved-plateau' as const,
      entanglementCertified: false,
      nonGaussianCertified: false,
      nptCertified: false,
    };
  const certified = exceeds && confidence.n > 0n;
  return {
    ...common,
    status: certified ? ('certified' as const) : ('not-certified' as const),
    separabilityUpper: { numerator: '1', denominator: '1' },
    entanglementCertified: certified,
    nonGaussianCertified: certified,
    nptCertified: certified && (a.exactPi || b.exactPi),
    scope: 'conditional-on-declared-simultaneous-characteristic-and-calibration-boxes' as const,
  };
}
