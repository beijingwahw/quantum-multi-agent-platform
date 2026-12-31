import { createHash } from 'node:crypto';
import {
  integerSymmetricEigenvalueIntervals,
  SPECTRAL_INTERVAL_SCALE,
} from '../utils/rational-inertia.js';

export interface RationalSymmetricMatrix {
  readonly denominator: number;
  readonly numerators: ReadonlyArray<readonly number[]>;
}
export interface BuresResidualWitness {
  readonly reference: RationalSymmetricMatrix;
  readonly current: RationalSymmetricMatrix;
  readonly tangent: RationalSymmetricMatrix;
  /** H is a rational approximation to the positive geometric-mean factor K, K current K = reference. */
  readonly factor: RationalSymmetricMatrix;
  /** Positive lower eigenvalue bounds in the corresponding input denominator. */
  readonly referenceLowerNumerator: number;
  readonly currentLowerNumerator: number;
  readonly factorLowerNumerator: number;
}
type Q = { n: bigint; d: bigint };
const abs = (n: bigint) => (n < 0n ? -n : n);
function gcd(a: bigint, b: bigint) {
  a = abs(a);
  b = abs(b);
  while (b !== 0n) {
    [a, b] = [b, a % b];
  }
  return a;
}
function q(n: bigint, d: bigint): Q {
  if (d <= 0n) throw new Error('Invalid positive denominator');
  const g = gcd(n, d);
  return { n: n / g, d: d / g };
}
const add = (a: Q, b: Q) => q(a.n * b.d + b.n * a.d, a.d * b.d);
const neg = (a: Q) => ({ n: -a.n, d: a.d });
const mul = (a: Q, b: Q) => q(a.n * b.n, a.d * b.d);
const cmp = (a: Q, b: Q) => a.n * b.d - b.n * a.d;
const min = (a: Q, b: Q) => (cmp(a, b) <= 0n ? a : b);
const max = (a: Q, b: Q) => (cmp(a, b) >= 0n ? a : b);
const zero = q(0n, 1n),
  one = q(1n, 1n);
const absQ = (a: Q) => q(abs(a.n), a.d);
const sumQ = (a: Q[]) => a.reduce(add, zero);
const mulI = (a: [Q, Q], b: [Q, Q]): [Q, Q] => {
  const list = [mul(a[0], b[0]), mul(a[0], b[1]), mul(a[1], b[0]), mul(a[1], b[1])];
  return [list.reduce(min), list.reduce(max)];
};
function eigenIntervals(a: bigint[][], d: bigint): Array<[Q, Q]> {
  return integerSymmetricEigenvalueIntervals(a).map((x) => [
    q(x.lower, d * SPECTRAL_INTERVAL_SCALE),
    q(x.upper, d * SPECTRAL_INTERVAL_SCALE),
  ]);
}
function sqrtUpper(a: Q): Q {
  if (a.n < 0n) throw new Error('Unexpected negative radicand');
  const scale = 1n << 64n,
    v = (a.n * scale * scale + a.d - 1n) / a.d;
  if (v === 0n) return zero;
  let x = 1n << BigInt(Math.ceil(v.toString(2).length / 2));
  for (let y = (x + v / x) / 2n; y < x; y = (x + v / x) / 2n) x = y;
  return q(x * x === v ? x : x + 1n, scale);
}
const serialize = (a: Q) => ({ numerator: a.n.toString(), denominator: a.d.toString() });
const interval = (a: Q, b: Q) => ({ lower: serialize(a), upper: serialize(b) });
const isArray = (x: unknown): boolean => Array.isArray(x);
const int = (x: number) => Number.isSafeInteger(x) && Math.abs(x) <= 1_000_000_000_000;
function parse(x: RationalSymmetricMatrix, n: number) {
  if (
    !int(x.denominator) ||
    x.denominator <= 0 ||
    !isArray(x.numerators) ||
    x.numerators.length !== n ||
    Array.from(x.numerators).some(
      (r) => !isArray(r) || r.length !== n || Array.from(r).some((v) => !int(v)),
    )
  )
    throw new RangeError('Invalid bounded rational matrix');
  const a = x.numerators.map((r) => r.map(BigInt));
  for (let i = 0; i < n; i++)
    for (let j = 0; j < i; j++)
      if (a[i]![j] !== a[j]![i]) throw new RangeError('Matrix is not symmetric');
  return { a, d: BigInt(x.denominator) };
}
function trace(a: bigint[][]) {
  return a.reduce((sum, r, i) => sum + r[i]!, 0n);
}
function product(a: bigint[][], b: bigint[][]) {
  return a.map((r) => b[0]!.map((_, j) => r.reduce((sum, v, k) => sum + v * b[k]![j]!, 0n)));
}
function pairing(a: bigint[][], b: bigint[][]) {
  return a.reduce((s, r, i) => s + r.reduce((t, v, j) => t + v * b[i]![j]!, 0n), 0n);
}
function normOneEntry(a: bigint[][]) {
  return a.reduce((s, r) => s + r.reduce((t, v) => t + abs(v), 0n), 0n);
}
/** Fraction-free leading-principal-minor Sylvester test for A - lI > 0. */
function assertLowerBound(a: bigint[][], lower: number) {
  if (!int(lower) || lower <= 0) throw new RangeError('Positive eigenvalue witness required');
  const l = BigInt(lower),
    m = a.map((r, i) => r.map((v, j) => v - (i === j ? l : 0n)));
  let prior = 1n;
  for (let k = 0; k < m.length; k++) {
    const pivot = m[k]![k]!;
    if (pivot <= 0n) throw new RangeError('Positive spectral lower bound not certified');
    for (let i = k + 1; i < m.length; i++)
      for (let j = k + 1; j < m.length; j++) {
        const v = pivot * m[i]![j]! - m[i]![k]! * m[k]![j]!;
        if (v % prior !== 0n) throw new Error('Nonexact fraction-free elimination');
        m[i]![j] = v / prior;
      }
    prior = pivot;
  }
  return l;
}
/**
 * Bounded real symmetric full-rank mixed-state rate certificate, following
 * arXiv:2612.39783v1 Eqs 5–8. No rank-changing or complex-Hermitian claim.
 * K is the unique positive solution K rho K=rho0; g=tr(rho K), F=g²,
 * and dF=g tr(K tangent). A supplied rational H need not be exact.
 * With M=sqrt(rho) H sqrt(rho), N=sqrt(sqrt(rho) rho0 sqrt(rho)),
 * M(M-N)+(M-N)N=M²-N². In the two eigenbases the inverse Sylvester
 * map has Frobenius norm <=1/(lambdaMin(M)+lambdaMin(N)).
 * Thus ||H-K||F <= ||H rho H-rho0||F /
 * [lambdaMin(rho)*(lambdaMin(rho)*lambdaMin(H)+min(lambdaMin(rho),lambdaMin(rho0)))].
 * The trace-one positive rho has op/Frobenius norm <=1, and entrywise
 * absolute sum upper-bounds every Frobenius norm used here.
 */
export function certifyBuresResidualWitness(w: BuresResidualWitness) {
  const n = w.current.numerators.length;
  if (!Number.isSafeInteger(n) || n < 2 || n > 8)
    throw new RangeError('Invalid bounded real density dimension');
  const r = parse(w.current, n),
    b = parse(w.reference, n),
    t = parse(w.tangent, n),
    h = parse(w.factor, n);
  if (trace(r.a) !== r.d || trace(b.a) !== b.d || trace(t.a) !== 0n)
    throw new RangeError('Density trace or tangent trace mismatch');
  const aL = assertLowerBound(r.a, w.currentLowerNumerator),
    bL = assertLowerBound(b.a, w.referenceLowerNumerator),
    hL = assertLowerBound(h.a, w.factorLowerNumerator);
  const residual = product(product(h.a, r.a), h.a).map((row, i) =>
    row.map((v, j) => v * b.d - b.a[i]![j]! * h.d * h.d * r.d),
  );
  const residualBound = q(normOneEntry(residual), h.d * h.d * r.d * b.d);
  const rMin = q(aL, r.d),
    bMin = q(bL, b.d),
    hMin = q(hL, h.d);
  const denom = mul(rMin, add(mul(rMin, hMin), min(rMin, bMin)));
  const e = q(residualBound.n * denom.d, residualBound.d * denom.n);
  const g0 = q(pairing(r.a, h.a), r.d * h.d),
    gLo = max(zero, add(g0, neg(e))),
    gHi = min(one, add(g0, e));
  if (cmp(gLo, gHi) > 0n) throw new Error('Invalid certified fidelity range');
  const paired = q(pairing(h.a, t.a), h.d * t.d),
    pairedError = mul(e, q(normOneEntry(t.a), t.d));
  const pLo = add(paired, neg(pairedError)),
    pHi = add(paired, pairedError);
  const endpoints = [mul(gLo, pLo), mul(gLo, pHi), mul(gHi, pLo), mul(gHi, pHi)];
  const lo = endpoints.reduce(min),
    hi = endpoints.reduce(max);
  // Weyl perturbation bounds the true positive factor eigenvalues by H's
  // exact inertia brackets expanded by the certified Frobenius error.
  const factorEigen = eigenIntervals(h.a, h.d).map(([l, u]): [Q, Q] => [
    max(zero, add(l, neg(e))),
    add(u, e),
  ]);
  const omega = factorEigen.map(([l, u]): [Q, Q] => [mul(gLo, l), mul(gHi, u)]);
  const tangent = eigenIntervals(t.a, t.d);
  const descending = (a: Q, b: Q) => (cmp(a, b) > 0n ? -1 : cmp(a, b) < 0n ? 1 : 0);
  const omegaUpper = omega.map((x) => x[1]).reverse();
  const absTangentUpper = tangent.map(([l, u]) => max(absQ(l), absQ(u))).sort(descending);
  const parentUpper = sumQ(omegaUpper.map((v, i) => mul(v, absTangentUpper[i]!)));
  const opUpper = mul(sumQ(omegaUpper), absTangentUpper[0]!);
  const traceUpper = mul(omegaUpper[0]!, sumQ(absTangentUpper));
  const hsUpper = sqrtUpper(
    mul(sumQ(omegaUpper.map((v) => mul(v, v))), sumQ(absTangentUpper.map((v) => mul(v, v)))),
  );
  function signedPair(reverse: boolean) {
    const products = omega.map((v, i) => mulI(v, tangent[reverse ? n - i - 1 : i]!));
    return max(absQ(sumQ(products.map((x) => x[0]))), absQ(sumQ(products.map((x) => x[1]))));
  }
  const signedAlignmentUpper = max(signedPair(false), signedPair(true));
  const bestOrientationFreeUpper = [
    parentUpper,
    opUpper,
    traceUpper,
    hsUpper,
    signedAlignmentUpper,
  ].reduce(min);
  return {
    contextDigest: createHash('sha256')
      .update(
        JSON.stringify({
          reference: w.reference,
          current: w.current,
          tangent: w.tangent,
          factor: w.factor,
          lower: [w.referenceLowerNumerator, w.currentLowerNumerator, w.factorLowerNumerator],
        }),
      )
      .digest('hex'),
    factorFrobeniusErrorUpper: serialize(e),
    residualFrobeniusUpper: serialize(residualBound),
    rootFidelity: interval(gLo, gHi),
    fidelity: interval(mul(gLo, gLo), mul(gHi, gHi)),
    fidelityRate: interval(lo, hi),
    absoluteRateUpper: serialize(max(neg(lo), hi)),
    spectralParentUpper: serialize(parentUpper),
    operatorNormUpper: serialize(opUpper),
    traceNormUpper: serialize(traceUpper),
    hilbertSchmidtUpper: serialize(hsUpper),
    signedAlignmentUpper: serialize(signedAlignmentUpper),
    bestOrientationFreeUpper: serialize(bestOrientationFreeUpper),
    exactFactor: residualBound.n === 0n,
    scope:
      'full-rank-real-symmetric-instantaneous-residual-certificate-not-integrated-qsl' as const,
  };
}

export interface BuresWitnessSearchRequest {
  readonly reference: RationalSymmetricMatrix;
  readonly current: RationalSymmetricMatrix;
  readonly tangent: RationalSymmetricMatrix;
  readonly referenceLowerNumerator: number;
  readonly currentLowerNumerator: number;
  readonly factorDenominator: number;
  readonly maxFactorErrorNumerator: number;
  readonly maxFactorErrorDenominator: number;
}
type NMat = number[][];
function nproduct(a: NMat, b: NMat): NMat {
  return a.map((r) => b[0]!.map((_, j) => r.reduce((s, v, k) => s + v * b[k]![j]!, 0)));
}
function transpose(a: NMat): NMat {
  return a[0]!.map((_, j) => a.map((r) => r[j]!));
}
function identity(n: number): NMat {
  return Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)),
  );
}
function cholesky(a: NMat): NMat | null {
  const n = a.length,
    l = identity(n).map((r) => r.map(() => 0));
  for (let i = 0; i < n; i++)
    for (let j = 0; j <= i; j++) {
      let residual = a[i]![j]!;
      for (let k = 0; k < j; k++) residual -= l[i]![k]! * l[j]![k]!;
      if (i === j) {
        if (!(residual > 0) || !Number.isFinite(residual)) return null;
        l[i]![j] = Math.sqrt(residual);
      } else l[i]![j] = residual / l[j]![j]!;
    }
  return l;
}
function inverseLower(l: NMat): NMat {
  const n = l.length,
    v = identity(n).map((r) => r.map(() => 0));
  for (let j = 0; j < n; j++)
    for (let i = j; i < n; i++) {
      let s = i === j ? 1 : 0;
      for (let k = j; k < i; k++) s -= l[i]![k]! * v[k]![j]!;
      v[i]![j] = s / l[i]![i]!;
    }
  return v;
}
/** A numerical candidate generator only. Its computed eigenvectors are
 * never trusted as evidence: the rational residual verifier decides. */
function numericPositiveRoot(input: NMat): NMat | null {
  const n = input.length,
    a = input.map((r, i) => r.map((v, j) => (v + input[j]![i]!) / 2)),
    v = identity(n);
  const scale = Math.max(...a.flatMap((r) => r.map(Math.abs)));
  if (!Number.isFinite(scale) || scale <= 0) return null;
  const tolerance = 32 * Number.EPSILON * scale;
  let done = false;
  for (let sweep = 0; sweep < 64; sweep++) {
    let maxOff = 0;
    for (let p = 0; p < n - 1; p++)
      for (let q = p + 1; q < n; q++) {
        const apq = a[p]![q]!;
        maxOff = Math.max(maxOff, Math.abs(apq));
        if (Math.abs(apq) <= tolerance) continue;
        const angle = 0.5 * Math.atan2(2 * apq, a[q]![q]! - a[p]![p]!),
          c = Math.cos(angle),
          s = Math.sin(angle);
        for (let k = 0; k < n; k++)
          if (k !== p && k !== q) {
            const x = a[k]![p]!,
              y = a[k]![q]!;
            a[k]![p] = a[p]![k] = c * x - s * y;
            a[k]![q] = a[q]![k] = s * x + c * y;
          }
        const x = a[p]![p]!,
          y = a[q]![q]!;
        a[p]![p] = c * c * x - 2 * c * s * apq + s * s * y;
        a[q]![q] = s * s * x + 2 * c * s * apq + c * c * y;
        a[p]![q] = a[q]![p] = 0;
        for (let k = 0; k < n; k++) {
          const u = v[k]![p]!,
            w = v[k]![q]!;
          v[k]![p] = c * u - s * w;
          v[k]![q] = s * u + c * w;
        }
      }
    if (maxOff <= tolerance) {
      done = true;
      break;
    }
  }
  const lambda = a.map((r, i) => r[i]!);
  if (!done || lambda.some((x) => !Number.isFinite(x) || x <= 0)) return null;
  return nproduct(
    v.map((r) => r.map((w, i) => w * Math.sqrt(lambda[i]!))),
    transpose(v),
  );
}
export function findCertifiedBuresWitness(r: BuresWitnessSearchRequest) {
  const n = r.current.numerators.length;
  if (
    n < 2 ||
    n > 8 ||
    !int(r.factorDenominator) ||
    r.factorDenominator <= 0 ||
    !int(r.maxFactorErrorNumerator) ||
    r.maxFactorErrorNumerator < 0 ||
    !int(r.maxFactorErrorDenominator) ||
    r.maxFactorErrorDenominator <= 0
  )
    throw new RangeError('Invalid bounded Bures witness search');
  const cur = parse(r.current, n),
    ref = parse(r.reference, n),
    tan = parse(r.tangent, n);
  if (trace(cur.a) !== cur.d || trace(ref.a) !== ref.d || trace(tan.a) !== 0n)
    throw new RangeError('Density trace or tangent trace mismatch');
  assertLowerBound(cur.a, r.currentLowerNumerator);
  assertLowerBound(ref.a, r.referenceLowerNumerator);
  const fail = (reason: string) => ({ status: 'unresolved' as const, reason });
  const convert = (x: { a: bigint[][]; d: bigint }) =>
    x.a.map((row) => row.map((v) => Number(v) / Number(x.d)));
  const l = cholesky(convert(cur));
  if (!l) return fail('numerical Cholesky unresolved');
  const root = numericPositiveRoot(nproduct(nproduct(transpose(l), convert(ref)), l));
  if (!root) return fail('numerical positive root unresolved');
  const linv = inverseLower(l),
    h = nproduct(nproduct(transpose(linv), root), linv);
  const nums = h.map((row, i) =>
    row.map((v, j) => Math.round((v + h[j]![i]!) * 0.5 * r.factorDenominator)),
  );
  if (nums.some((row) => row.some((v) => !int(v))))
    return fail('factor lies outside rational witness grid');
  const factor = { denominator: r.factorDenominator, numerators: nums };
  const matrix = nums.map((row) => row.map(BigInt));
  const minEigen = integerSymmetricEigenvalueIntervals(matrix)[0]!.lower;
  // Reserve half of the exact eigenvalue lower enclosure for strict positivity.
  const lower = minEigen / (2n * SPECTRAL_INTERVAL_SCALE);
  if (lower < 1n) return fail('positive rational factor not separated on witness grid');
  const witness: BuresResidualWitness = {
    reference: r.reference,
    current: r.current,
    tangent: r.tangent,
    factor,
    referenceLowerNumerator: r.referenceLowerNumerator,
    currentLowerNumerator: r.currentLowerNumerator,
    factorLowerNumerator: Number(lower),
  };
  const certificate = certifyBuresResidualWitness(witness);
  const e = certificate.factorFrobeniusErrorUpper;
  if (
    BigInt(e.numerator) * BigInt(r.maxFactorErrorDenominator) >
    BigInt(e.denominator) * BigInt(r.maxFactorErrorNumerator)
  )
    return fail('verified residual exceeds requested factor error');
  return { status: 'certified' as const, witness, certificate };
}
