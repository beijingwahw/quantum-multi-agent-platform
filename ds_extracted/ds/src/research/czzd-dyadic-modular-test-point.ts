import { createHash } from 'node:crypto';
import { boundedComplexRational, serializeSignedRational } from './bounded-complex-rational.js';
export interface CzzdDyadicModularTestPointRequest {
  readonly proposed: { readonly numerator: string; readonly denominator: string };
  readonly fractionalBits: number;
  readonly maxRationalBits: number;
}
/** Eq. C.16: nearest centered integer correction to floor(2^j s)
 * in class -2^j mod 1009, yielding eta ≡ -1 and strict 505/2^j
 * displacement. An out-of-interval point is reported, never clamped. */
export function certifyCzzdDyadicModularTestPoint(input: CzzdDyadicModularTestPointRequest) {
  const r = structuredClone(input),
    scope = 'exact-dyadic-modular-test-point-C16-reference-congruence-and-displacement' as const;
  if (
    !Number.isSafeInteger(r.fractionalBits) ||
    r.fractionalBits < 1 ||
    r.fractionalBits > 2048 ||
    !Number.isSafeInteger(r.maxRationalBits) ||
    r.maxRationalBits < r.fractionalBits + 2 ||
    r.maxRationalBits > 4096
  )
    throw new RangeError('Invalid dyadic modular point budget');
  const a = boundedComplexRational(r.maxRationalBits),
    s = a.pc({
      realNumerator: r.proposed.numerator,
      imaginaryNumerator: '0',
      denominator: r.proposed.denominator,
    }).re;
  if (s.n > s.d || s.n < -s.d) throw new RangeError('Proposed output parameter must lie in [-1,1]');
  const D = 1n << BigInt(r.fractionalBits),
    p = 1009n,
    mod = (x: bigint) => ((x % p) + p) % p,
    n = s.n * D;
  let floor = n / s.d;
  if (n % s.d < 0n) floor--;
  let correction = mod(-D - floor);
  if (correction > 504n) correction -= p;
  const m = floor + correction,
    eta = a.f(m, D),
    delta = a.sub(eta, s),
    distance = delta.n < 0n ? a.neg(delta) : delta,
    upper = a.f(505n, D),
    inside = m >= -D && m <= D;
  if (mod(m + D) !== 0n || a.sub(upper, distance).n <= 0n)
    throw new Error('Dyadic congruence/displacement invariant failed');
  return {
    status: inside
      ? ('certified-in-domain-modular-test-point' as const)
      : ('certified-point-outside-domain' as const),
    scope,
    certificate: {
      modelDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
      prime: 1009,
      gridDenominator: D.toString(),
      floorScaledProposed: floor.toString(),
      centeredIntegerCorrection: correction.toString(),
      gridNumerator: m.toString(),
      eta: serializeSignedRational(eta),
      exactDistance: serializeSignedRational(distance),
      strictDistanceUpper: serializeSignedRational(upper),
      residueMinusOne: true as const,
      insideClosedOutputInterval: inside,
      basisTestNondegeneracyEstablished: false as const,
    },
  };
}
