/** Shared exact signed Gaussian rational arithmetic for finite optical models. */
export interface GaussianRationalInput {
  readonly realNumerator: number | string;
  readonly imaginaryNumerator: number | string;
  readonly denominator: number | string;
}
export interface SignedRational {
  readonly n: bigint;
  readonly d: bigint;
}
export interface GaussianRational {
  readonly re: SignedRational;
  readonly im: SignedRational;
}
const abs = (x: bigint) => (x < 0n ? -x : x);
function gcd(a: bigint, b: bigint) {
  a = abs(a);
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}
export const serializeSignedRational = (r: SignedRational) => ({
  numerator: r.n.toString(),
  denominator: r.d.toString(),
});
export function boundedComplexRational(bits: number) {
  if (!Number.isSafeInteger(bits) || bits < 1 || bits > 4096)
    throw new RangeError('Invalid optical complex integer budget');
  const checked = (a: bigint) => {
    if (abs(a).toString(2).length > bits)
      throw new RangeError('Optical complex integer budget exceeded');
    return a;
  };
  const integer = (value: number | string) => {
    if (typeof value === 'number') {
      if (!Number.isSafeInteger(value)) throw new RangeError('Invalid optical rational integer');
      return checked(BigInt(value));
    }
    if (
      typeof value !== 'string' ||
      value.length > Math.ceil(bits / 3) + 2 ||
      !/^(0|-?[1-9][0-9]*)$/.test(value)
    )
      throw new RangeError('Invalid bounded optical rational integer');
    return checked(BigInt(value));
  };
  const f = (n: bigint, d = 1n): SignedRational => {
    if (d <= 0n) throw new RangeError('Invalid optical rational denominator');
    const g = gcd(n, d);
    return { n: checked(n / g), d: checked(d / g) };
  };
  const add = (a: SignedRational, b: SignedRational) => f(a.n * b.d + b.n * a.d, a.d * b.d),
    neg = (a: SignedRational) => f(-a.n, a.d),
    sub = (a: SignedRational, b: SignedRational) => add(a, neg(b)),
    mul = (a: SignedRational, b: SignedRational) => f(a.n * b.n, a.d * b.d),
    scale = (a: SignedRational, n: bigint, d = 1n) => mul(a, f(n, d));
  const pc = (x: GaussianRationalInput): GaussianRational => {
    const d = integer(x.denominator);
    return { re: f(integer(x.realNumerator), d), im: f(integer(x.imaginaryNumerator), d) };
  };
  const norm = (a: GaussianRational) => add(mul(a.re, a.re), mul(a.im, a.im));
  const cmul = (a: GaussianRational, b: GaussianRational): GaussianRational => ({
    re: sub(mul(a.re, b.re), mul(a.im, b.im)),
    im: add(mul(a.re, b.im), mul(a.im, b.re)),
  });
  const conj = (a: GaussianRational): GaussianRational => ({ re: a.re, im: neg(a.im) }),
    cadd = (a: GaussianRational, b: GaussianRational): GaussianRational => ({
      re: add(a.re, b.re),
      im: add(a.im, b.im),
    }),
    cscale = (a: GaussianRational, n: bigint, d = 1n): GaussianRational => ({
      re: scale(a.re, n, d),
      im: scale(a.im, n, d),
    });
  const zero: GaussianRational = { re: f(0n), im: f(0n) },
    one: GaussianRational = { re: f(1n), im: f(0n) };
  const normV = (v: readonly GaussianRational[]) => v.reduce((sum, x) => add(sum, norm(x)), f(0n));
  const contraction = (x: SignedRational) => {
    if (x.n < 0n || x.n > x.d) throw new RangeError('Optical amplitude map is not a contraction');
  };
  const dot = (a: readonly GaussianRational[], b: readonly GaussianRational[]) => {
    if (a.length !== b.length) throw new RangeError('Optical vector dimension mismatch');
    return a.reduce((sum, x, i) => cadd(sum, cmul(conj(x), b[i]!)), zero);
  };
  const serialize = (x: GaussianRational): GaussianRationalInput => {
    const d = checked((x.re.d / gcd(x.re.d, x.im.d)) * x.im.d);
    return {
      realNumerator: checked(x.re.n * (d / x.re.d)).toString(),
      imaginaryNumerator: checked(x.im.n * (d / x.im.d)).toString(),
      denominator: d.toString(),
    };
  };
  return {
    f,
    add,
    neg,
    sub,
    mul,
    scale,
    pc,
    norm,
    cmul,
    conj,
    cadd,
    cscale,
    zero,
    one,
    normV,
    contraction,
    dot,
    serialize,
  };
}
