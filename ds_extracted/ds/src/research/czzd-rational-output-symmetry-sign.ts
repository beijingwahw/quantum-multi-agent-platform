import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
type Fraction = { readonly numerator: string; readonly denominator: string };
export interface CzzdRationalOutputSymmetrySignRequest {
  readonly q: readonly Fraction[];
  readonly p0: readonly Fraction[];
  readonly p1: readonly Fraction[];
  readonly inputInterval: { readonly left: Fraction; readonly right: Fraction };
  readonly sqrtPrecisionBits: number;
  readonly maxRationalBits: number;
}
/** Exact interval evaluation of C.13 unsquared sign expression
 * P0 + sqrt(q) P1. Directed integer roots enclose sqrt(q); evaluation
 * never infers sign from squared Z* alone and withholds on unresolved q. */
export function certifyCzzdRationalOutputSymmetrySign(
  input: CzzdRationalOutputSymmetrySignRequest,
) {
  const r = structuredClone(input),
    scope =
      'exact-rational-interval-sign-certificate-for-unsquared-CZZD-output-symmetry-expression' as const;
  if (
    [r.q, r.p0, r.p1].some((x) => x.length < 1 || x.length > 73) ||
    !Number.isSafeInteger(r.sqrtPrecisionBits) ||
    r.sqrtPrecisionBits < 1 ||
    r.sqrtPrecisionBits > 512 ||
    !Number.isSafeInteger(r.maxRationalBits) ||
    r.maxRationalBits < r.sqrtPrecisionBits + 2 ||
    r.maxRationalBits > 4096
  )
    throw new RangeError('Invalid output symmetry interval request');
  const a = boundedComplexRational(r.maxRationalBits),
    read = (x: Fraction) =>
      a.pc({ realNumerator: x.numerator, imaginaryNumerator: '0', denominator: x.denominator }).re,
    zero = a.f(0n),
    cmp = (x: SignedRational, y: SignedRational) => a.sub(x, y).n;
  type I = { lo: SignedRational; hi: SignedRational };
  const point = (x: SignedRational): I => ({ lo: x, hi: x }),
    add = (x: I, y: I): I => ({ lo: a.add(x.lo, y.lo), hi: a.add(x.hi, y.hi) }),
    min = (x: SignedRational[]) => x.reduce((z, v) => (cmp(v, z) < 0n ? v : z)),
    max = (x: SignedRational[]) => x.reduce((z, v) => (cmp(v, z) > 0n ? v : z)),
    mul = (x: I, y: I): I => {
      const p = [a.mul(x.lo, y.lo), a.mul(x.lo, y.hi), a.mul(x.hi, y.lo), a.mul(x.hi, y.hi)];
      return { lo: min(p), hi: max(p) };
    },
    evalPoly = (f: readonly Fraction[], x: I) =>
      f.reduceRight((z, v) => add(mul(z, x), point(read(v))), point(zero)),
    serialize = (x: I) => ({
      lower: serializeSignedRational(x.lo),
      upper: serializeSignedRational(x.hi),
    });
  const X = { lo: read(r.inputInterval.left), hi: read(r.inputInterval.right) };
  if (cmp(X.lo, X.hi) > 0n) throw new RangeError('Invalid reversed input interval');
  const q = evalPoly(r.q, X),
    p0 = evalPoly(r.p0, X),
    p1 = evalPoly(r.p1, X);
  if (q.lo.n <= 0n)
    return { status: 'q-positive-not-certified' as const, scope, certificate: null };
  function sqrtFloor(x: bigint) {
    if (x < 2n) return x;
    let z = 1n << BigInt(Math.ceil(x.toString(2).length / 2));
    for (;;) {
      const n = (z + x / z) >> 1n;
      if (n >= z) return z;
      z = n;
    }
  }
  const D = 1n << BigInt(r.sqrtPrecisionBits),
    directed = (x: SignedRational, upper: boolean) => {
      const N = x.n * D * D,
        k = sqrtFloor(N / x.d),
        z = upper && k * k * x.d !== N ? k + 1n : k;
      return a.f(z, D);
    },
    root = { lo: directed(q.lo, false), hi: directed(q.hi, true) };
  if (cmp(a.mul(root.lo, root.lo), q.lo) > 0n || cmp(a.mul(root.hi, root.hi), q.hi) < 0n)
    throw new Error('Directed sqrt enclosure invariant failed');
  const F = add(p0, mul(root, p1)),
    sign =
      F.lo.n > 0n
        ? ('positive' as const)
        : F.hi.n < 0n
          ? ('negative' as const)
          : F.lo.n === 0n && F.hi.n === 0n
            ? ('zero' as const)
            : ('unresolved' as const);
  return {
    status:
      sign === 'unresolved'
        ? ('symmetry-sign-unresolved' as const)
        : ('certified-unsquared-symmetry-sign' as const),
    scope,
    certificate: {
      modelDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
      inputInterval: serialize(X),
      qInterval: serialize(q),
      p0Interval: serialize(p0),
      p1Interval: serialize(p1),
      sqrtQInterval: serialize(root),
      unsquaredSymmetryInterval: serialize(F),
      sign,
      positiveQEstablished: true as const,
      signInferredFromSquaredEquationAlone: false as const,
      originalBasisPolynomialIdentityEstablished: false as const,
      universalParameterSynthesisEstablished: false as const,
    },
  };
}
