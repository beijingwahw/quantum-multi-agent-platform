import type { CzzdRationalSpherePoint } from './czzd-rational-template.js';
export interface CzzdRationalSphereChart {
  readonly dimension: 1 | 2 | 3;
  readonly pivot: number;
  readonly hemisphereSign: 1 | -1;
  readonly chartNumerators: readonly string[];
  readonly chartDenominator: string;
  readonly maxIntegerBits: number;
}
const abs = (x: bigint) => (x < 0n ? -x : x);
const gcd = (a: bigint, b: bigint): bigint => {
  a = abs(a);
  b = abs(b);
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
};
function arithmetic(bits: number) {
  if (!Number.isSafeInteger(bits) || bits < 1 || bits > 4096)
    throw new RangeError('Invalid rational sphere integer bound');
  const check = (x: bigint) => {
    if (abs(x).toString(2).length > bits)
      throw new RangeError('Rational sphere integer bound exceeded');
    return x;
  };
  const parse = (x: string) => {
    if (
      typeof x !== 'string' ||
      x.length > Math.ceil(bits / 3) + 2 ||
      !/^(0|-?[1-9][0-9]*)$/.test(x)
    )
      throw new RangeError('Invalid rational sphere integer');
    return check(BigInt(x));
  };
  const reduce = (n: readonly bigint[], d: bigint) => {
    if (d <= 0n) throw new RangeError('Sphere common denominator must be positive');
    const g = n.reduce((z, x) => gcd(z, x), d);
    return {
      numerators: n.map((x) => check(x / g).toString()),
      denominator: check(d / g).toString(),
    };
  };
  return { check, parse, reduce };
}
/** Exact stereographic rational sphere encoding for CZZD's S1/S2/S3
 * coordinates. No floating normalization or trigonometric approximation. */
export function encodeCzzdRationalSphereChart(input: CzzdRationalSphereChart) {
  const r = structuredClone(input),
    d = r.dimension,
    a = arithmetic(r.maxIntegerBits);
  if (
    ![1, 2, 3].includes(d) ||
    !Number.isSafeInteger(r.pivot) ||
    r.pivot < 0 ||
    r.pivot > d ||
    ![1, -1].includes(r.hemisphereSign) ||
    r.chartNumerators.length !== d
  )
    throw new RangeError('Invalid rational sphere chart');
  const D = a.parse(r.chartDenominator);
  if (D <= 0n) throw new RangeError('Chart denominator must be positive');
  const x = r.chartNumerators.map(a.parse),
    sum = x.reduce((z, v) => z + v * v, 0n),
    den = D * D + sum;
  let j = 0;
  const n = Array.from({ length: d + 1 }, (_, i) =>
    i === r.pivot ? BigInt(r.hemisphereSign) * (D * D - sum) : 2n * D * x[j++]!,
  );
  if (n.reduce((z, v) => z + v * v, 0n) !== den * den)
    throw new Error('Exact sphere identity failed');
  return {
    status: 'encoded-exact-rational-sphere-point' as const,
    dimension: d,
    point: a.reduce(n, den),
  };
}
/** Invert a rational unit point using a deterministic chart whose pivot has
 * maximal absolute coordinate and same sign. The excluded pole cannot occur. */
export function decodeCzzdRationalSpherePoint(
  input: CzzdRationalSpherePoint,
  maxIntegerBits: number,
) {
  const p = structuredClone(input),
    a = arithmetic(maxIntegerBits),
    d = p.numerators.length - 1;
  if (d !== 1 && d !== 2 && d !== 3)
    throw new RangeError('Invalid rational sphere point dimension');
  const D = a.parse(p.denominator),
    n = p.numerators.map(a.parse);
  if (D <= 0n || n.reduce((z, x) => z + x * x, 0n) !== D * D)
    throw new RangeError('Point is not exactly on unit sphere');
  let pivot = 0;
  for (let i = 1; i < n.length; i++) if (abs(n[i]!) > abs(n[pivot]!)) pivot = i;
  const hemisphereSign = n[pivot]! < 0n ? (-1 as const) : (1 as const),
    den = D + BigInt(hemisphereSign) * n[pivot]!,
    r = a.reduce(
      n.filter((_, i) => i !== pivot),
      den,
    ),
    chart: CzzdRationalSphereChart = {
      dimension: d,
      pivot,
      hemisphereSign,
      chartNumerators: r.numerators,
      chartDenominator: r.denominator,
      maxIntegerBits,
    };
  const reconstructed = encodeCzzdRationalSphereChart(chart).point;
  if (JSON.stringify(reconstructed) !== JSON.stringify(a.reduce(n, D)))
    throw new Error('Exact spherical chart round trip failed');
  return {
    status: 'decoded-exact-rational-sphere-chart' as const,
    chart,
    canonicalPoint: reconstructed,
  };
}
