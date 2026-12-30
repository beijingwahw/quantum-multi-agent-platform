/** Exact rational lower witnesses for the encoding-dependent degree/norm
 * trade-off, arXiv:2612.46795v1 §§4–7. No circuit synthesis or query
 * upper bound is inferred from a known spectrum alone. */
import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
const math = boundedComplexRational(4096);
const abs = (x: bigint) => (x < 0n ? -x : x);
const cmp = (a: SignedRational, b: SignedRational) => a.n * b.d - b.n * a.d;
const div = (a: SignedRational, b: SignedRational) => {
  if (b.n === 0n) throw new RangeError('Zero eigenphase divisor');
  return math.f(a.n * b.d * (b.n < 0n ? -1n : 1n), a.d * abs(b.n));
};
const ceil = (x: SignedRational) => (x.n <= 0n ? 0n : (x.n + x.d - 1n) / x.d);
function floorSqrt(n: bigint) {
  let lo = 0n,
    hi = 1n << BigInt(Math.ceil(n.toString(2).length / 2) + 1);
  while (hi - lo > 1n) {
    const m = (hi + lo) >> 1n;
    if (m * m <= n) lo = m;
    else hi = m;
  }
  return lo;
}
const scale = 1n << 40n;
function sqrtLower(x: SignedRational) {
  return math.f(floorSqrt((x.n * scale * scale) / x.d), scale);
}
function sqrtUpper(x: SignedRational) {
  const z = floorSqrt((x.n * scale * scale) / x.d);
  return math.f(z * z * x.d === x.n * scale * scale ? z : z + 1n, scale);
}
interface Ratio {
  readonly numerator: number;
  readonly denominator: number;
}
const read = (x: Ratio) => {
  if (
    !Number.isSafeInteger(x.numerator) ||
    Math.abs(x.numerator) > 1_000_000 ||
    !Number.isSafeInteger(x.denominator) ||
    x.denominator < 1 ||
    x.denominator > 1_000_000
  )
    throw new RangeError('Invalid bounded eigenphase rational');
  return math.f(BigInt(x.numerator), BigInt(x.denominator));
};
export interface EncodedEigenphaseRequest {
  readonly eigenvalues: readonly number[];
  readonly targetSigns: ReadonlyArray<-1 | 1>;
  readonly shiftUnits: number;
  readonly normalizationUnits: number;
  readonly approximationError: Ratio;
  readonly polynomialNormBudget: Ratio;
  readonly witnessPoint: Ratio;
}
export function certifyEncodedEigenphaseObstruction(r: EncodedEigenphaseRequest) {
  if (
    r.eigenvalues.length < 2 ||
    r.eigenvalues.length > 20 ||
    r.targetSigns.length !== r.eigenvalues.length ||
    !Number.isSafeInteger(r.shiftUnits) ||
    Math.abs(r.shiftUnits) > 1_000_000 ||
    !Number.isSafeInteger(r.normalizationUnits) ||
    r.normalizationUnits < 1 ||
    r.normalizationUnits > 1_000_000 ||
    Array.from(r.eigenvalues).some(
      (v, i) =>
        !Number.isSafeInteger(v) ||
        Math.abs(v) > 1_000_000 ||
        (i > 0 && v <= r.eigenvalues[i - 1]!),
    ) ||
    Array.from(r.targetSigns).some((s) => ![-1, 1].includes(s))
  )
    throw new RangeError('Invalid ordered declared spectrum');
  const eps = read(r.approximationError),
    norm = read(r.polynomialNormBudget),
    w = read(r.witnessPoint);
  if (eps.n < 0n || eps.n >= eps.d || norm.n <= 0n || abs(w.n) > w.d)
    throw new RangeError('Invalid eigenphase error, norm or witness');
  const x = r.eigenvalues.map((v) =>
    math.f(BigInt(v - r.shiftUnits), BigInt(r.normalizationUnits)),
  );
  if (x.some((v) => abs(v.n) > v.d)) throw new RangeError('Encoded spectrum outside [-1,1]');
  // Polynomial of degree <=d-1 is uniquely determined by its nodal data.
  // Approximate nodal values differ from the declared signs by <=eps.
  let interpolated = math.f(0n),
    lebesgue = math.f(0n);
  for (const [i, node] of x.entries()) {
    let l = math.f(1n);
    for (const [j, other] of x.entries())
      if (i !== j) l = math.mul(l, div(math.sub(w, other), math.sub(node, other)));
    interpolated = math.add(interpolated, math.scale(l, BigInt(r.targetSigns[i]!)));
    lebesgue = math.add(lebesgue, math.f(abs(l.n), l.d));
  }
  const raw = math.sub(math.f(abs(interpolated.n), interpolated.d), math.mul(eps, lebesgue));
  const witnessNorm = raw.n > 0n ? raw : math.f(0n);
  // Bernstein applied to p(cos theta): ||d/dtheta|| <= m ||p||.
  // Bound angular gap above by min of interior derivative and a global
  // endpoint-safe chord bound delta <= pi*sqrt(dx/2). Use pi<355/113.
  let minimumDegree = 0n,
    pair: readonly number[] | null = null,
    gapUpper: SignedRational | null = null;
  const decrease = math.scale(math.sub(math.f(1n), eps), 2n);
  for (let i = 0; i < x.length; i++)
    for (let j = i + 1; j < x.length; j++) {
      if (r.targetSigns[i] === r.targetSigns[j]) continue;
      const a = x[i]!,
        b = x[j]!,
        dx = math.sub(b, a);
      let angularUpper = math.scale(sqrtUpper(math.scale(dx, 1n, 2n)), 355n, 113n);
      const aa = math.f(abs(a.n), a.d),
        bb = math.f(abs(b.n), b.d),
        max = cmp(aa, bb) > 0n ? aa : bb;
      const root = sqrtLower(math.sub(math.f(1n), math.mul(max, max)));
      if (root.n > 0n) {
        const interior = div(dx, root);
        if (cmp(interior, angularUpper) < 0n) angularUpper = interior;
      }
      const degree = ceil(div(decrease, math.mul(norm, angularUpper)));
      if (degree > minimumDegree) {
        minimumDegree = degree;
        pair = [i, j];
        gapUpper = angularUpper;
      }
    }
  return {
    encodedSpectrum: x.map(serializeSignedRational),
    interpolationDegreeCap: r.eigenvalues.length - 1,
    witnessInterpolation: serializeSignedRational(interpolated),
    witnessLebesgue: serializeSignedRational(lebesgue),
    witnessNormLower: serializeSignedRational(witnessNorm),
    normBudgetImpossibleAtMinimalDegree: cmp(witnessNorm, norm) > 0n,
    minimumDegreeLower: minimumDegree.toString(),
    witnessPair: pair,
    angularGapUpper: gapUpper ? serializeSignedRational(gapUpper) : null,
    scope: 'conditional-declared-spectrum-exact-lower-witness-not-query-upper-or-hardware' as const,
  };
}

/** Independently replay an exact annihilator and a nonzero polynomial
 * projector numerator for every listed root. A mere annihilator with
 * spurious roots is insufficient for a pairwise degree lower bound. */
export function verifyIntegerSpectrumRoots(
  matrix: ReadonlyArray<readonly number[]>,
  eigenvalues: readonly number[],
) {
  const n = matrix.length;
  if (
    n < 2 ||
    n > 16 ||
    eigenvalues.length < 2 ||
    eigenvalues.length > n ||
    Array.from(eigenvalues).some(
      (v, i) =>
        !Number.isSafeInteger(v) || Math.abs(v) > 1_000_000 || (i > 0 && v <= eigenvalues[i - 1]!),
    ) ||
    matrix.some(
      (row) =>
        row.length !== n ||
        Array.from(row).some((v) => !Number.isSafeInteger(v) || Math.abs(v) > 1_000_000),
    )
  )
    throw new RangeError('Invalid bounded integer spectrum certificate');
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++)
      if (matrix[i]![j] !== matrix[j]![i]) throw new RangeError('Matrix is not symmetric');
  const a = matrix.map((row) => Array.from(row, BigInt));
  const roots = Array.from(eigenvalues, BigInt);
  function product(skip: number) {
    let p: bigint[][] = Array.from({ length: n }, (_, i) =>
      Array.from({ length: n }, (_, j) => (i === j ? 1n : 0n)),
    );
    for (const [k, root] of roots.entries()) {
      if (k === skip) continue;
      const next = Array.from({ length: n }, () => new Array<bigint>(n).fill(0n));
      for (let i = 0; i < n; i++)
        for (let j = 0; j < n; j++) {
          let v = -root * p[i]![j]!;
          for (let q = 0; q < n; q++) v += a[i]![q]! * p[q]![j]!;
          next[i]![j] = v;
        }
      p = next;
    }
    return p;
  }
  if (product(-1).some((row) => row.some((v) => v !== 0n)))
    throw new RangeError('Claimed polynomial does not annihilate the matrix');
  const witnesses = roots.map((root, k) => {
    const q = product(k);
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++)
        if (q[i]![j] !== 0n)
          return {
            root: root.toString(),
            row: i,
            column: j,
            projectorNumerator: q[i]![j]!.toString(),
          };
    throw new RangeError('Annihilator includes a spurious eigenvalue');
  });
  return { dimension: n, witnesses, scope: 'exact-integer-symmetric-matrix-root-replay' as const };
}
export function certifyMatrixEncodedEigenphaseObstruction(
  matrix: ReadonlyArray<readonly number[]>,
  r: EncodedEigenphaseRequest,
) {
  return {
    spectrumEvidence: verifyIntegerSpectrumRoots(matrix, r.eigenvalues),
    obstruction: certifyEncodedEigenphaseObstruction(r),
  };
}
