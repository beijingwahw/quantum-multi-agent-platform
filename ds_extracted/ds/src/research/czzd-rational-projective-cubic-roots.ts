import { createHash } from 'node:crypto';
import { czzdPrimitiveIntegerPolynomial } from './czzd-primitive-integer-polynomial.js';
import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
export interface CzzdRationalProjectiveCubicRootRequest {
  readonly homogeneousCoefficients: ReadonlyArray<{
    readonly numerator: string;
    readonly denominator: string;
  }>;
  readonly intervalPrecisionBits: number;
  readonly maxBisections: number;
  readonly maxRationalBits: number;
}
/** Exact finite/projective cubic root isolation. Use rational polynomial gcd
 * to remove multiplicities for Sturm counting, a strict Cauchy bound, and
 * half-open dyadic intervals (left,right] so a root on a split boundary is
 * counted once. The projective infinity root and multiplicity are separate. */
export function isolateCzzdRationalProjectiveCubicRoots(
  input: CzzdRationalProjectiveCubicRootRequest,
) {
  const r = structuredClone(input),
    scope =
      'exact-rational-projective-cubic-distinct-real-root-isolation-with-Sturm-census' as const,
    safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b;
  if (
    r.homogeneousCoefficients.length !== 4 ||
    !safe(r.intervalPrecisionBits, 1, 512) ||
    !safe(r.maxBisections, 1, 100_000) ||
    !safe(r.maxRationalBits, r.intervalPrecisionBits + 2, 4096)
  )
    throw new RangeError('Invalid projective cubic root census bounds');
  const a = boundedComplexRational(r.maxRationalBits),
    integer = czzdPrimitiveIntegerPolynomial(r.maxRationalBits),
    read = (x: { readonly numerator: string; readonly denominator: string }) =>
      a.pc({ realNumerator: x.numerator, imaginaryNumerator: '0', denominator: x.denominator }).re,
    cmp = (x: SignedRational, y: SignedRational) => a.sub(x, y).n;
  const original = integer.fromRational(r.homogeneousCoefficients.map(read));
  if (original.length === 0)
    return { status: 'zero-homogeneous-form' as const, scope, certificate: null };
  const degree = original.length - 1,
    infinityMultiplicity = 3 - degree;
  let u = original,
    v = integer.derivative(original);
  while (v.length > 0) {
    const rem = integer.remainder(u, v);
    u = v;
    v = rem;
  }
  const gcd = integer.primitive(u, true),
    f = integer.quotient(original, gcd),
    degreeFree = f.length - 1,
    chain = [f];
  if (degreeFree > 0) {
    chain.push(integer.derivative(f));
    while (chain.at(-1)!.length > 1) {
      const rem = integer.remainder(chain.at(-2)!, chain.at(-1)!);
      if (rem.length === 0) throw new Error('Square-free Sturm chain ended early');
      chain.push(rem.map((x) => -x));
    }
  }
  const evaluate = (p: bigint[], x: SignedRational) => integer.evaluateSign(p, x),
    variation = (x: SignedRational) => {
      let prev = 0,
        changes = 0;
      for (const p of chain) {
        const sign = evaluate(p, x);
        if (sign !== 0) {
          if (prev !== 0 && sign !== prev) changes++;
          prev = sign;
        }
      }
      return changes;
    };
  const abs = (x: bigint) => (x < 0n ? -x : x),
    lead = abs(f.at(-1)!),
    max = f.slice(0, -1).reduce((z, x) => (abs(x) > z ? abs(x) : z), 0n),
    bound = a.f(max / lead + 2n),
    left = a.neg(bound),
    right = bound,
    vl = variation(left),
    vr = variation(right),
    total = vl - vr,
    tol = a.f(1n, 1n << BigInt(r.intervalPrecisionBits));
  if (total < 0 || total > degreeFree || evaluate(f, left) === 0 || evaluate(f, right) === 0)
    throw new Error('Cauchy bound or Sturm count invariant failed');
  type Interval = {
    left: SignedRational;
    right: SignedRational;
    variationLeft: number;
    variationRight: number;
  };
  const queue: Interval[] = [{ left, right, variationLeft: vl, variationRight: vr }],
    isolated: Interval[] = [];
  let bisections = 0;
  while (queue.length) {
    const x = queue.pop()!,
      count = x.variationLeft - x.variationRight;
    if (count === 0) continue;
    if (count === 1 && cmp(a.sub(x.right, x.left), tol) <= 0n) {
      isolated.push(x);
      continue;
    }
    if (bisections === r.maxBisections)
      return { status: 'root-isolation-budget-exhausted' as const, scope, certificate: null };
    bisections++;
    const middle = a.scale(a.add(x.left, x.right), 1n, 2n),
      vm = variation(middle);
    if (vm > x.variationLeft || vm < x.variationRight)
      throw new Error('Sturm split count invariant failed');
    queue.push(
      { left: middle, right: x.right, variationLeft: vm, variationRight: x.variationRight },
      { left: x.left, right: middle, variationLeft: x.variationLeft, variationRight: vm },
    );
  }
  if (isolated.length !== total) throw new Error('Incomplete projective root census');
  const intervals = isolated.map((x) => ({
    left: serializeSignedRational(x.left),
    right: serializeSignedRational(x.right),
    variationLeft: x.variationLeft,
    variationRight: x.variationRight,
    distinctRealRoots: 1 as const,
  }));
  return {
    status: 'isolated-exact-projective-cubic-real-roots' as const,
    scope,
    certificate: {
      modelDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
      affineDegree: degree,
      affineSquareFreeDegree: degreeFree,
      finiteRepeatedRootExists: gcd.length > 1,
      infinityRootMultiplicity: infinityMultiplicity,
      finiteDistinctRealRoots: total,
      projectiveDistinctRealRoots: total + (infinityMultiplicity > 0 ? 1 : 0),
      squareFreeCoefficients: f.map((n) => ({ numerator: n.toString(), denominator: '1' })),
      cauchyBound: serializeSignedRational(bound),
      globalVariationLeft: vl,
      globalVariationRight: vr,
      intervalConvention: '(left,right]' as const,
      intervals,
      bisections,
      compatibleOutputSymmetryEstablished: false as const,
      universalParameterSynthesisEstablished: false as const,
    },
  };
}
