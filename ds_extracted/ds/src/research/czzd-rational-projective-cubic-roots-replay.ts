import { createHash } from 'node:crypto';
import { boundedComplexRational, serializeSignedRational } from './bounded-complex-rational.js';
import { czzdPrimitiveIntegerPolynomial } from './czzd-primitive-integer-polynomial.js';
import type {
  isolateCzzdRationalProjectiveCubicRoots,
  CzzdRationalProjectiveCubicRootRequest,
} from './czzd-rational-projective-cubic-roots.js';
export type CzzdRationalProjectiveCubicRootReport = ReturnType<
  typeof isolateCzzdRationalProjectiveCubicRoots
>;
/** Independent root-set completeness replay: verify the transmitted primitive
 * square-free polynomial by mutual support divisibility (f divides original,
 * original divides f^3), count finite real roots via integer discriminant,
 * and prove every nonoverlapping interval has a sign-bracketed root. */
export function verifyCzzdRationalProjectiveCubicRoots(
  input: CzzdRationalProjectiveCubicRootRequest,
  claimed: CzzdRationalProjectiveCubicRootReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    scope = 'independent-cubic-discriminant-and-disjoint-rational-root-bracket-replay' as const,
    safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b;
  if (
    r.homogeneousCoefficients.length !== 4 ||
    !safe(r.intervalPrecisionBits, 1, 512) ||
    !safe(r.maxBisections, 1, 100_000) ||
    !safe(r.maxRationalBits, r.intervalPrecisionBits + 2, 4096)
  )
    throw new RangeError('Invalid projective root replay');
  if (p.certificate === null)
    return { status: 'producer-withheld' as const, scope, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      scope,
      reason,
      certificate: null,
    });
  const a = boundedComplexRational(r.maxRationalBits),
    integer = czzdPrimitiveIntegerPolynomial(r.maxRationalBits),
    read = (x: { readonly numerator: string; readonly denominator: string }) =>
      a.pc({ realNumerator: x.numerator, imaginaryNumerator: '0', denominator: x.denominator }).re,
    cmp = (x: ReturnType<typeof read>, y: ReturnType<typeof read>) => a.sub(x, y).n,
    original = integer.fromRational(r.homogeneousCoefficients.map(read));
  if (
    original.length === 0 ||
    c.squareFreeCoefficients.length < 1 ||
    c.squareFreeCoefficients.length > 4
  )
    return mismatch('invalid square-free degree');
  const f = integer.parsePrimitive(c.squareFreeCoefficients),
    canonical = integer.primitive(f, true);
  if (
    f.map(String).join(',') !== canonical.map(String).join(',') ||
    integer.remainder(original, f).length !== 0 ||
    integer.remainder(integer.multiply(integer.multiply(f, f), f), original).length !== 0
  )
    return mismatch('transmitted primitive factors do not have the same root support');
  const d = f.length - 1,
    degree = original.length - 1,
    infinity = 3 - degree;
  let total = 0,
    discriminant: bigint | null = null;
  if (d === 1) total = 1;
  else if (d === 2) {
    const [C, B, A] = f;
    discriminant = integer.check(B! * B! - 4n * A! * C!);
    if (discriminant === 0n) return mismatch('claimed square-free quadratic has repeated root');
    total = discriminant > 0n ? 2 : 0;
  } else if (d === 3) {
    const [D, C, B, A] = f;
    discriminant = integer.check(
      B! * B! * C! * C! +
        18n * A! * B! * C! * D! -
        4n * A! * C! * C! * C! -
        4n * B! * B! * B! * D! -
        27n * A! * A! * D! * D!,
    );
    if (discriminant === 0n) return mismatch('claimed square-free cubic has repeated root');
    total = discriminant > 0n ? 3 : 1;
  }
  const abs = (x: bigint) => (x < 0n ? -x : x),
    max = f.slice(0, -1).reduce((z, x) => (abs(x) > z ? abs(x) : z), 0n),
    bound = a.f(max / abs(f.at(-1)!) + 2n),
    tol = a.f(1n, 1n << BigInt(r.intervalPrecisionBits)),
    digest = createHash('sha256').update(JSON.stringify(r)).digest('hex');
  if (
    c.modelDigest !== digest ||
    c.affineDegree !== degree ||
    c.affineSquareFreeDegree !== d ||
    c.finiteRepeatedRootExists !== degree > d ||
    c.infinityRootMultiplicity !== infinity ||
    c.finiteDistinctRealRoots !== total ||
    c.projectiveDistinctRealRoots !== total + (infinity > 0 ? 1 : 0) ||
    JSON.stringify(c.cauchyBound) !== JSON.stringify(serializeSignedRational(bound)) ||
    c.intervals.length !== total ||
    c.globalVariationLeft - c.globalVariationRight !== total ||
    !safe(c.bisections, 0, r.maxBisections) ||
    JSON.stringify([
      c.intervalConvention,
      c.compatibleOutputSymmetryEstablished,
      c.universalParameterSynthesisEstablished,
    ]) !== JSON.stringify(['(left,right]', false, false])
  )
    return mismatch('root count, degree, square-free or scope metadata differs');
  let previous = a.neg(bound),
    lastVariation = c.globalVariationLeft;
  const df = integer.derivative(f);
  for (const interval of c.intervals) {
    const L = read(interval.left),
      R = read(interval.right);
    if (
      cmp(L, previous) < 0n ||
      cmp(R, bound) > 0n ||
      cmp(L, R) >= 0n ||
      cmp(a.sub(R, L), tol) > 0n ||
      interval.variationLeft - interval.variationRight !== 1 ||
      !safe(interval.variationRight, 0, d) ||
      !safe(interval.variationLeft, 0, d) ||
      interval.variationLeft > lastVariation
    )
      return mismatch('invalid disjoint half-open bracket or count');
    let leftSign = integer.evaluateSign(f, L);
    const rightSign = integer.evaluateSign(f, R);
    if (leftSign === 0) leftSign = integer.evaluateSign(df, L);
    if (rightSign !== 0 && !(leftSign > 0 && rightSign < 0) && !(leftSign < 0 && rightSign > 0))
      return mismatch('interval has no guaranteed root by exact sign bracket');
    previous = R;
    lastVariation = interval.variationRight;
  }
  return {
    status: 'verified-exact-projective-real-root-set' as const,
    scope,
    certificate: {
      modelDigest: digest,
      finiteDistinctRealRoots: total,
      infinityRootMultiplicity: infinity,
      discriminant:
        discriminant === null ? null : { numerator: discriminant.toString(), denominator: '1' },
      disjointCompleteRootBracketsVerified: true as const,
      sturmVariationValuesIndependentlyEstablished: false as const,
      compatibleOutputSymmetryEstablished: false as const,
    },
  };
}
