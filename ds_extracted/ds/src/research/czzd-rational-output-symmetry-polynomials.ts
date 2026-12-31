import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type GaussianRational,
} from './bounded-complex-rational.js';
import {
  certifyCzzdRationalBalancedCubic,
  type CzzdRationalBalancedCubicRequest,
} from './czzd-rational-balanced-cubic.js';
export interface CzzdRationalOutputSymmetryPolynomialRequest {
  readonly cubic: CzzdRationalBalancedCubicRequest;
  readonly maxPolynomialProducts: number;
}
/** Construct the actual C.11–C.13 output-symmetry polynomials for the
 * concrete rational input plane, in the ring Q(i)[t,r]/(r²-q(t)).
 * Conjugation acts on coefficients, not the real formal variables. */
export function constructCzzdRationalOutputSymmetryPolynomials(
  input: CzzdRationalOutputSymmetryPolynomialRequest,
) {
  const r = structuredClone(input),
    scope =
      'exact-rational-CZZD-output-symmetry-polynomial-ring-reduction-at-declared-output-axis' as const;
  if (
    !Number.isSafeInteger(r.maxPolynomialProducts) ||
    r.maxPolynomialProducts < 1 ||
    r.maxPolynomialProducts > 2_000_000
  )
    throw new RangeError('Invalid symmetry polynomial work budget');
  const balanced = certifyCzzdRationalBalancedCubic(r.cubic);
  if (balanced.certificate === null)
    return { status: 'balanced-plane-withheld' as const, scope, certificate: null };
  const c = balanced.certificate,
    a = boundedComplexRational(r.cubic.maxRationalBits);
  type Poly = GaussianRational[];
  type Ring = { base: Poly; root: Poly };
  type M<T> = T[][];
  let work = 0;
  class Budget extends Error {}
  const zero = (x: GaussianRational) => x.re.n === 0n && x.im.n === 0n,
    trim = (x: Poly) => {
      while (x.length && zero(x.at(-1)!)) x.pop();
      return x;
    },
    constant = (x: GaussianRational): Poly => (zero(x) ? [] : [x]),
    padd = (x: Poly, y: Poly) =>
      trim(
        Array.from({ length: Math.max(x.length, y.length) }, (_, i) =>
          a.cadd(x[i] ?? a.zero, y[i] ?? a.zero),
        ),
      ),
    pscale = (x: Poly, n: bigint, d = 1n) => trim(x.map((v) => a.cscale(v, n, d))),
    pneg = (x: Poly) => pscale(x, -1n),
    psub = (x: Poly, y: Poly) => padd(x, pneg(y)),
    pconj = (x: Poly) => x.map(a.conj);
  function pmul(x: Poly, y: Poly) {
    if (x.length === 0 || y.length === 0) return [];
    const z = Array.from({ length: x.length + y.length - 1 }, () => a.zero);
    for (const [i, u] of x.entries())
      for (const [j, v] of y.entries()) {
        if (work === r.maxPolynomialProducts) throw new Budget();
        work++;
        z[i + j] = a.cadd(z[i + j]!, a.cmul(u, v));
      }
    return trim(z);
  }
  const transpose = <T>(A: M<T>): M<T> =>
      Array.from({ length: A[0]!.length }, (_, j) => A.map((row) => row[j]!)),
    adjointP = (A: M<Poly>) => transpose(A).map((row) => row.map(pconj)),
    multiplyP = (A: M<Poly>, B: M<Poly>) =>
      A.map((row) =>
        Array.from({ length: B[0]!.length }, (_, j) =>
          row.reduce<Poly>((z, x, k) => padd(z, pmul(x, B[k]![j]!)), []),
        ),
      ),
    traceP = (A: M<Poly>) => A.reduce<Poly>((z, row, j) => padd(z, row[j]!), []);
  const K = c.firstLowerLeftBlock.map((row, i) =>
    row.map((x, j) => trim([a.pc(x), a.pc(c.secondLowerLeftBlock[i]![j]!)])),
  );
  try {
    const D = multiplyP(adjointP(K), K),
      s = pscale(traceP(D), 1n, 2n),
      q = psub(pscale(pmul(s, s), 1n, 2n), pscale(traceP(multiplyP(D, D)), 1n, 4n));
    if (q.some((x) => x.im.n !== 0n) || q.length > 5)
      throw new Error('Nonreal or excessive degree q invariant');
    const rz: Ring = { base: [], root: [] },
      radd = (x: Ring, y: Ring): Ring => ({
        base: padd(x.base, y.base),
        root: padd(x.root, y.root),
      }),
      rneg = (x: Ring): Ring => ({ base: pneg(x.base), root: pneg(x.root) }),
      rsub = (x: Ring, y: Ring) => radd(x, rneg(y)),
      rscale = (x: Ring, n: bigint, d = 1n): Ring => ({
        base: pscale(x.base, n, d),
        root: pscale(x.root, n, d),
      }),
      rconj = (x: Ring): Ring => ({ base: pconj(x.base), root: pconj(x.root) }),
      rmul = (x: Ring, y: Ring): Ring => ({
        base: padd(pmul(x.base, y.base), pmul(q, pmul(x.root, y.root))),
        root: padd(pmul(x.base, y.root), pmul(x.root, y.base)),
      }),
      lift = (x: Poly): Ring => ({ base: x, root: [] }),
      matrixLift = (M: M<GaussianRational>) => M.map((row) => row.map((x) => lift(constant(x)))),
      multiplyR = (A: M<Ring>, B: M<Ring>) =>
        A.map((row) =>
          Array.from({ length: B[0]!.length }, (_, j) =>
            row.reduce((z, x, k) => radd(z, rmul(x, B[k]![j]!)), rz),
          ),
        ),
      traceR = (A: M<Ring>) => A.reduce((z, row, i) => radd(z, row[i]!), rz),
      adjointR = (A: M<Ring>) => transpose(A).map((row) => row.map(rconj));
    const L = multiplyR(
      K.map((row) => row.map(lift)),
      D.map((row, i) =>
        row.map((x, j) => ({
          base: i === j ? psub(s, x) : pneg(x),
          root: i === j ? constant(a.one) : [],
        })),
      ),
    );
    const cmul = (A: M<GaussianRational>, B: M<GaussianRational>) =>
        A.map((row) =>
          Array.from({ length: B[0]!.length }, (_, j) =>
            row.reduce((z, x, k) => a.cadd(z, a.cmul(x, B[k]![j]!)), a.zero),
          ),
        ),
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
        matrixLift(
          cmul(J, tensor(I, P)).map((row) =>
            row.map((x) => a.cmul({ re: a.f(0n), im: a.f(1n) }, x)),
          ),
        ),
      );
    const N = E.map((B) => {
        const W = multiplyR(multiplyR(transpose(L), B), L);
        return E.map((C) => rscale(traceR(multiplyR(adjointR(C), W)), 1n, 4n));
      }),
      NH = adjointR(N),
      left = multiplyR(N, NH),
      right = multiplyR(NH, N),
      M = left.map((row, i) =>
        row.map((v, j) => {
          const d = rsub(v, right[i]![j]!);
          return rscale(radd(d, rconj(d)), 1n, 2n);
        }),
      );
    const F = radd(
      rsub(
        rmul(M[0]![0]!, rsub(rmul(M[1]![1]!, M[2]![2]!), rmul(M[1]![2]!, M[2]![1]!))),
        rmul(M[0]![1]!, rsub(rmul(M[1]![0]!, M[2]![2]!), rmul(M[1]![2]!, M[2]![0]!))),
      ),
      rmul(M[0]![2]!, rsub(rmul(M[1]![0]!, M[2]![1]!), rmul(M[1]![1]!, M[2]![0]!))),
    );
    const Zstar = psub(pmul(F.base, F.base), pmul(q, pmul(F.root, F.root))),
      real = (x: Poly) => {
        if (x.some((v) => v.im.n !== 0n))
          throw new Error('Output symmetry polynomial coefficient is not real');
        return (x.length ? x : [a.zero]).map((v) => serializeSignedRational(v.re));
      };
    if (F.base.length > 37 || F.root.length > 35 || Zstar.length > 73)
      throw new Error('Output symmetry polynomial degree invariant failed');
    const polynomials = { q: real(q), p0: real(F.base), p1: real(F.root), zStar: real(Zstar) };
    return {
      status: 'constructed-exact-rational-output-symmetry-polynomials' as const,
      scope,
      certificate: {
        modelDigest: createHash('sha256')
          .update(JSON.stringify([c.modelDigest, polynomials]))
          .digest('hex'),
        balancedCubicDigest: c.modelDigest,
        targetDigest: c.targetDigest,
        affineChart: 'a=1,b=t' as const,
        polynomials,
        products: work,
        originalBasisPolynomialIdentityConstructed: true as const,
        outputSymmetrySignEstablished: false as const,
        realCompatibleAxesFound: false as const,
        universalParameterSynthesisEstablished: false as const,
      },
    };
  } catch (e) {
    if (e instanceof Budget)
      return { status: 'polynomial-product-budget-exhausted' as const, scope, certificate: null };
    throw e;
  }
}
