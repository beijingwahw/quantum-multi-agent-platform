import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
export interface CatalystRationalInput {
  readonly numerator: number | string;
  readonly denominator: number | string;
}
export interface CatalystQuadraticInput {
  readonly rational: CatalystRationalInput;
  readonly sqrt2: CatalystRationalInput;
}
export interface CatalystCyclotomicInput {
  readonly real: CatalystQuadraticInput;
  readonly imaginary: CatalystQuadraticInput;
}
export interface CatalystQuadratic {
  readonly r: SignedRational;
  readonly s: SignedRational;
}
export interface CatalystCyclotomic {
  readonly re: CatalystQuadratic;
  readonly im: CatalystQuadratic;
}
/** Exact bounded field Q(i,sqrt(2)); the positive sqrt(2) embedding
 * is used. Projective catalyst vectors need not be normalized in-field. */
export function boundedCatalystCyclotomic(bits: number) {
  const a = boundedComplexRational(bits),
    r = (x: CatalystRationalInput) =>
      a.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    Q = (r0 = 0n, s0 = 0n, d = 1n) => ({ r: a.f(r0, d), s: a.f(s0, d) }),
    addQ = (x: CatalystQuadratic, y: CatalystQuadratic) => ({
      r: a.add(x.r, y.r),
      s: a.add(x.s, y.s),
    }),
    negQ = (x: CatalystQuadratic) => ({ r: a.neg(x.r), s: a.neg(x.s) }),
    mulQ = (x: CatalystQuadratic, y: CatalystQuadratic) => ({
      r: a.add(a.mul(x.r, y.r), a.scale(a.mul(x.s, y.s), 2n)),
      s: a.add(a.mul(x.r, y.s), a.mul(x.s, y.r)),
    }),
    eqQ = (x: CatalystQuadratic, y: CatalystQuadratic) =>
      a.sub(x.r, y.r).n === 0n && a.sub(x.s, y.s).n === 0n;
  const add = (x: CatalystCyclotomic, y: CatalystCyclotomic) => ({
      re: addQ(x.re, y.re),
      im: addQ(x.im, y.im),
    }),
    neg = (x: CatalystCyclotomic) => ({ re: negQ(x.re), im: negQ(x.im) }),
    mul = (x: CatalystCyclotomic, y: CatalystCyclotomic) => ({
      re: addQ(mulQ(x.re, y.re), negQ(mulQ(x.im, y.im))),
      im: addQ(mulQ(x.re, y.im), mulQ(x.im, y.re)),
    }),
    conj = (x: CatalystCyclotomic) => ({ re: x.re, im: negQ(x.im) }),
    eq = (x: CatalystCyclotomic, y: CatalystCyclotomic) => eqQ(x.re, y.re) && eqQ(x.im, y.im),
    showQ = (x: CatalystQuadratic) => ({
      rational: serializeSignedRational(x.r),
      sqrt2: serializeSignedRational(x.s),
    }),
    show = (x: CatalystCyclotomic) => ({ real: showQ(x.re), imaginary: showQ(x.im) }),
    parseQ = (x: CatalystQuadraticInput) => ({ r: r(x.rational), s: r(x.sqrt2) }),
    parse = (x: CatalystCyclotomicInput) => ({ re: parseQ(x.real), im: parseQ(x.imaginary) }),
    zero = { re: Q(), im: Q() },
    one = { re: Q(1n), im: Q() },
    imag = { re: Q(), im: Q(1n) },
    h = { re: Q(0n, 1n, 2n), im: Q() },
    t = { re: Q(0n, 1n, 2n), im: Q(0n, 1n, 2n) };
  return { add, neg, mul, conj, eq, show, parse, zero, one, imag, h, t };
}
