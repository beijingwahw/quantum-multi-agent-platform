import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  type GaussianRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import { certifyCzzdRationalBalancedCubic } from './czzd-rational-balanced-cubic.js';
import type {
  constructCzzdRationalOutputSymmetryPolynomials,
  CzzdRationalOutputSymmetryPolynomialRequest,
} from './czzd-rational-output-symmetry-polynomials.js';
export type CzzdRationalOutputSymmetryPolynomialReport = ReturnType<
  typeof constructCzzdRationalOutputSymmetryPolynomials
>;
/** Independent pointwise polynomial identity replay. Evaluate the original
 * K matrices at 37 distinct integers, reconstruct q and F in Q(i)[r]/(r²−q)
 * at each point and compare P0/P1/Z*. The degree ceilings (4,36,34,72)
 * with a separate 73-point Z identity make this a complete polynomial identity test, not random spot checks. */
export function verifyCzzdRationalOutputSymmetryPolynomials(
  input: CzzdRationalOutputSymmetryPolynomialRequest,
  claimed: CzzdRationalOutputSymmetryPolynomialReport,
  maxPointEvaluations: number,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    scope =
      'independent-complete-pointwise-polynomial-identity-replay-for-CZZD-output-symmetry' as const;
  if (
    !Number.isSafeInteger(maxPointEvaluations) ||
    maxPointEvaluations < 1 ||
    maxPointEvaluations > 73 ||
    !Number.isSafeInteger(r.maxPolynomialProducts) ||
    r.maxPolynomialProducts < 1 ||
    r.maxPolynomialProducts > 2_000_000
  )
    throw new RangeError('Invalid symmetry polynomial replay budget');
  if (p.certificate === null)
    return { status: 'producer-withheld' as const, scope, certificate: null };
  if (maxPointEvaluations < 37)
    return { status: 'point-replay-budget-exhausted' as const, scope, certificate: null };
  const c = p.certificate,
    b = certifyCzzdRationalBalancedCubic(r.cubic);
  if (b.certificate === null)
    return { status: 'balanced-plane-withheld' as const, scope, certificate: null };
  const a = boundedComplexRational(r.cubic.maxRationalBits),
    bc = b.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      scope,
      reason,
      certificate: null,
    });
  const coeff = c.polynomials,
    eq = (x: SignedRational, y: SignedRational) => x.n === y.n && x.d === y.d,
    read = (x: { readonly numerator: string; readonly denominator: string }) =>
      a.pc({ realNumerator: x.numerator, imaginaryNumerator: '0', denominator: x.denominator }).re;
  if (
    coeff.q.length < 1 ||
    coeff.q.length > 5 ||
    coeff.p0.length < 1 ||
    coeff.p0.length > 37 ||
    coeff.p1.length < 1 ||
    coeff.p1.length > 35 ||
    coeff.zStar.length < 1 ||
    coeff.zStar.length > 73
  )
    return mismatch('declared polynomial degree limit');
  const Pq = coeff.q.map(read),
    P0 = coeff.p0.map(read),
    P1 = coeff.p1.map(read),
    Pz = coeff.zStar.map(read),
    evalPoly = (p: SignedRational[], t: bigint) =>
      p.reduceRight((z, x) => a.add(a.scale(z, t), x), a.f(0n));
  type M<T> = T[][];
  const trans = <T>(A: M<T>) =>
      Array.from({ length: A[0]!.length }, (_, j) => A.map((row) => row[j]!)),
    adjoint = (A: M<GaussianRational>) => trans(A).map((row) => row.map(a.conj)),
    mul = (A: M<GaussianRational>, B: M<GaussianRational>) =>
      A.map((row) =>
        Array.from({ length: B[0]!.length }, (_, j) =>
          row.reduce((z, x, k) => a.cadd(z, a.cmul(x, B[k]![j]!)), a.zero),
        ),
      ),
    tr = (A: M<GaussianRational>) => A.reduce((z, row, i) => a.cadd(z, row[i]!), a.zero),
    real = (x: GaussianRational) => {
      if (x.im.n !== 0n) throw new Error('Replay expected real coefficient');
      return x.re;
    },
    tensor = (A: M<GaussianRational>, B: M<GaussianRational>) =>
      A.flatMap((row) => B.map((b) => row.flatMap((x) => b.map((y) => a.cmul(x, y))))),
    I = [
      [a.one, a.zero],
      [a.zero, a.one],
    ],
    X = [
      [a.zero, a.one],
      [a.one, a.zero],
    ],
    Y = [
      [a.zero, { re: a.f(0n), im: a.f(-1n) }],
      [{ re: a.f(0n), im: a.f(1n) }, a.zero],
    ],
    Z = [
      [a.one, a.zero],
      [a.zero, a.cscale(a.one, -1n)],
    ],
    J = tensor(Y, Y),
    E = [X, Y, Z].map((P) =>
      mul(J, tensor(I, P)).map((row) => row.map((x) => a.cmul({ re: a.f(0n), im: a.f(1n) }, x))),
    ),
    K0 = bc.firstLowerLeftBlock.map((row) => row.map(a.pc)),
    K1 = bc.secondLowerLeftBlock.map((row) => row.map(a.pc));
  function point(t: bigint) {
    const K = K0.map((row, i) => row.map((x, j) => a.cadd(x, a.cscale(K1[i]![j]!, t)))),
      D = mul(adjoint(K), K),
      s = a.scale(real(tr(D)), 1n, 2n),
      q = a.sub(a.scale(a.mul(s, s), 1n, 2n), a.scale(real(tr(mul(D, D))), 1n, 4n));
    type R = { u: GaussianRational; v: GaussianRational };
    const rz: R = { u: a.zero, v: a.zero },
      lift = (x: GaussianRational): R => ({ u: x, v: a.zero }),
      cm = (x: GaussianRational, y: GaussianRational) => a.cmul(x, y),
      plus = (x: R, y: R): R => ({ u: a.cadd(x.u, y.u), v: a.cadd(x.v, y.v) }),
      scale = (x: R, n: bigint, d = 1n): R => ({ u: a.cscale(x.u, n, d), v: a.cscale(x.v, n, d) }),
      minus = (x: R, y: R) => plus(x, scale(y, -1n)),
      product = (x: R, y: R): R => ({
        u: a.cadd(cm(x.u, y.u), a.cscale(cm(x.v, y.v), q.n, q.d)),
        v: a.cadd(cm(x.u, y.v), cm(x.v, y.u)),
      }),
      conj = (x: R): R => ({ u: a.conj(x.u), v: a.conj(x.v) }),
      mat = (A: M<R>, B: M<R>) =>
        A.map((row) =>
          Array.from({ length: B[0]!.length }, (_, j) =>
            row.reduce((z, x, k) => plus(z, product(x, B[k]![j]!)), rz),
          ),
        ),
      trace = (A: M<R>) => A.reduce((z, row, i) => plus(z, row[i]!), rz),
      star = (A: M<R>) => trans(A).map((row) => row.map(conj));
    const L = mat(
        K.map((row) => row.map(lift)),
        D.map((row, i) =>
          row.map((x, j) => ({
            u: a.cadd(i === j ? { re: s, im: a.f(0n) } : a.zero, a.cscale(x, -1n)),
            v: i === j ? a.one : a.zero,
          })),
        ),
      ),
      Er = E.map((M) => M.map((row) => row.map(lift))),
      N = Er.map((A) => {
        const W = mat(mat(trans(L), A), L);
        return Er.map((B) => scale(trace(mat(star(B), W)), 1n, 4n));
      }),
      NH = star(N),
      left = mat(N, NH),
      right = mat(NH, N),
      F = left.map((row, i) =>
        row.map((x, j) => {
          const z = minus(x, right[i]![j]!);
          return scale(plus(z, conj(z)), 1n, 2n);
        }),
      );
    // Three-by-three determinant by the six permutation terms, not the
    // producer's polynomial cofactor expansion.
    const perms = [
        [0, 1, 2],
        [1, 2, 0],
        [2, 0, 1],
        [0, 2, 1],
        [2, 1, 0],
        [1, 0, 2],
      ],
      det = perms.reduce(
        (z, x, i) =>
          plus(
            z,
            scale(product(product(F[0]![x[0]!]!, F[1]![x[1]!]!), F[2]![x[2]!]!), i < 3 ? 1n : -1n),
          ),
        rz,
      ),
      p0 = real(det.u),
      p1 = real(det.v);
    return { q, p0, p1 };
  }
  for (let i = 0; i < 37; i++) {
    const t = BigInt(i - 18),
      v = point(t);
    if (!eq(v.q, evalPoly(Pq, t)) || !eq(v.p0, evalPoly(P0, t)) || !eq(v.p1, evalPoly(P1, t)))
      return mismatch(`output symmetry polynomial identity differs at exact point ${t}`);
  }
  // q, P0 and P1 are established by 37 direct matrix evaluations.
  // Verify the degree-72 defining Z identity by whole-coefficient integer
  // convolution using one common positive denominator per polynomial.
  const zIdentityIntermediateBitLimit = 4 * r.cubic.maxRationalBits + 1024,
    abs = (x: bigint) => (x < 0n ? -x : x),
    check = (x: bigint) => {
      if (abs(x).toString(2).length > zIdentityIntermediateBitLimit)
        throw new RangeError('Z identity intermediate integer budget exceeded');
      return x;
    },
    gcd = (a: bigint, b: bigint) => {
      a = abs(a);
      b = abs(b);
      while (b !== 0n) [a, b] = [b, a % b];
      return a;
    },
    lcm = (a: bigint, b: bigint) => check((a / gcd(a, b)) * b),
    integerForm = (p: SignedRational[]) => {
      const d = p.reduce((z, x) => lcm(z, x.d), 1n);
      return { d, n: p.map((x) => check(x.n * (d / x.d))) };
    },
    conv = (x: bigint[], y: bigint[]) => {
      const z = Array<bigint>(x.length + y.length - 1).fill(0n);
      for (const [i, a] of x.entries())
        for (const [j, b] of y.entries()) z[i + j] = check(z[i + j]! + a * b);
      return z;
    };
  try {
    const q = integerForm(Pq),
      x = integerForm(P0),
      y = integerForm(P1),
      z = integerForm(Pz),
      X = conv(x.n, x.n),
      Y = conv(q.n, conv(y.n, y.n)),
      xd = check(x.d * x.d),
      yd = check(q.d * y.d * y.d),
      D = lcm(xd, yd),
      common = gcd(D, z.d);
    for (let i = 0; i < 73; i++) {
      const numerator = check((X[i] ?? 0n) * (D / xd) - (Y[i] ?? 0n) * (D / yd));
      if (check(numerator * (z.d / common)) !== check((z.n[i] ?? 0n) * (D / common)))
        return mismatch(`degree-72 Z coefficient identity differs at index ${i}`);
    }
  } catch (e) {
    if (e instanceof RangeError && e.message === 'Z identity intermediate integer budget exceeded')
      return {
        status: 'z-identity-intermediate-budget-exhausted' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
  const digest = createHash('sha256')
    .update(JSON.stringify([bc.modelDigest, coeff]))
    .digest('hex');
  if (
    c.modelDigest !== digest ||
    c.balancedCubicDigest !== bc.modelDigest ||
    c.targetDigest !== bc.targetDigest ||
    !Number.isSafeInteger(c.products) ||
    c.products < 0 ||
    c.products > r.maxPolynomialProducts ||
    JSON.stringify([
      c.affineChart,
      c.originalBasisPolynomialIdentityConstructed,
      c.outputSymmetrySignEstablished,
      c.realCompatibleAxesFound,
      c.universalParameterSynthesisEstablished,
    ]) !== JSON.stringify(['a=1,b=t', true, false, false, false])
  )
    return mismatch('polynomial identity or scope metadata differs');
  return {
    status: 'verified-complete-output-symmetry-polynomial-identities' as const,
    scope,
    certificate: {
      modelDigest: digest,
      pointEvaluations: 37,
      zIdentityCoefficientChecks: 73,
      zIdentityIntermediateBitLimit,
      completeDegreeBoundIdentityEstablished: true as const,
      producerProductCountIndependentlyEstablished: false as const,
      outputSymmetrySignEstablished: false as const,
    },
  };
}
