import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type GaussianRational,
  type GaussianRationalInput,
  type SignedRational,
} from './bounded-complex-rational.js';
import { auditCzzdExactRationalSU8 } from './czzd-exact-rational-target.js';
export interface CzzdRationalBalancedCubicRequest {
  readonly exactUnitary: ReadonlyArray<readonly GaussianRationalInput[]>;
  readonly outputBasis: {
    readonly u: { readonly numerator: string; readonly denominator: string };
    readonly v: { readonly numerator: string; readonly denominator: string };
  };
  readonly maxRationalBits: number;
}
/** Exact rational C.10/C.11 for a supplied SU8 target and one rational
 * output direction. Select a stable coordinate axis from e, construct
 * x=a*n_y*e+b*(axis×tau), and expand tr(H^3) by cyclicity. */
export function certifyCzzdRationalBalancedCubic(input: CzzdRationalBalancedCubicRequest) {
  const r = structuredClone(input),
    scope =
      'exact-rational-CZZD-balanced-input-plane-and-homogeneous-cubic-at-declared-output-direction' as const,
    su = auditCzzdExactRationalSU8(r.exactUnitary, r.maxRationalBits);
  if (su.status !== 'certified-exact-SU8')
    return { status: 'target-not-SU8' as const, scope, certificate: null };
  const a = boundedComplexRational(r.maxRationalBits),
    read = (x: { readonly numerator: string; readonly denominator: string }) =>
      a.pc({ realNumerator: x.numerator, imaginaryNumerator: '0', denominator: x.denominator }).re,
    u = read(r.outputBasis.u),
    v = read(r.outputBasis.v),
    z = a.f(0n),
    one = a.f(1n),
    ny = a.add(a.mul(u, u), a.mul(v, v));
  if (ny.n === 0n) throw new RangeError('Nonzero output basis pair required');
  type M = GaussianRational[][];
  const c = (re: SignedRational, im = z) => ({ re, im }),
    I = (n: number) =>
      Array.from({ length: n }, (_, i) =>
        Array.from({ length: n }, (_, j) => (i === j ? a.one : a.zero)),
      ),
    tensor = (A: M, B: M) =>
      A.flatMap((row) => B.map((b) => row.flatMap((x) => b.map((y) => a.cmul(x, y))))),
    mul = (A: M, B: M) =>
      A.map((row) =>
        Array.from({ length: B[0]!.length }, (_, j) =>
          row.reduce((s, x, k) => a.cadd(s, a.cmul(x, B[k]![j]!)), a.zero),
        ),
      ),
    trans = (A: M) => Array.from({ length: A[0]!.length }, (_, j) => A.map((row) => row[j]!)),
    adjoint = (A: M) => trans(A).map((row) => row.map(a.conj)),
    trace = (A: M) => A.reduce((s, row, j) => a.cadd(s, row[j]!), a.zero),
    real = (x: GaussianRational) => {
      if (x.im.n !== 0n) throw new Error('Expected exact real matrix trace');
      return x.re;
    },
    scale = (A: M, s: SignedRational) => A.map((row) => row.map((x) => a.cscale(x, s.n, s.d)));
  const U = r.exactUnitary.map((row) => row.map(a.pc)),
    UH = adjoint(U),
    P2 = [
      [a.zero, a.one],
      [a.one, a.zero],
    ],
    Y = [
      [a.zero, c(z, a.f(-1n))],
      [c(z, one), a.zero],
    ],
    Z = [
      [a.one, a.zero],
      [a.zero, c(a.f(-1n))],
    ],
    P = [P2, Y, Z].map((x) => tensor(x, I(4))),
    mapped = P.map((x) => mul(mul(U, x), UH)),
    T = mapped.map((A) => P.map((B) => a.scale(real(trace(mul(B, A))), 1n, 8n))),
    Tx = T.map((row) => row[0]!),
    Tz = T.map((row) => row[2]!),
    cross = (x: SignedRational[], y: SignedRational[]) => [
      a.sub(a.mul(x[1]!, y[2]!), a.mul(x[2]!, y[1]!)),
      a.sub(a.mul(x[2]!, y[0]!), a.mul(x[0]!, y[2]!)),
      a.sub(a.mul(x[0]!, y[1]!), a.mul(x[1]!, y[0]!)),
    ],
    dot = (x: SignedRational[], y: SignedRational[]) =>
      x.reduce((s, v, i) => a.add(s, a.mul(v, y[i]!)), z),
    e = cross(Tx, Tz),
    deltaT = a.sub(a.mul(T[0]![0]!, T[2]![2]!), a.mul(T[0]![2]!, T[2]![0]!));
  if (deltaT.n === 0n)
    return { status: 'input-plane-degeneracy' as const, scope, certificate: null };
  const tau = Tx.map((x, j) =>
      a.add(a.mul(a.scale(a.mul(u, v), 2n), x), a.mul(a.sub(a.mul(u, u), a.mul(v, v)), Tz[j]!)),
    ),
    abs = (x: SignedRational) => (x.n < 0n ? a.neg(x) : x);
  let axis = 0;
  for (let j = 1; j < 3; j++) if (a.sub(abs(e[j]!), abs(e[axis]!)).n > 0n) axis = j;
  const h = cross(
      Array.from({ length: 3 }, (_, j) => (j === axis ? one : z)),
      tau,
    ),
    g = e.map((x) => a.mul(ny, x)),
    independent = cross(g, h);
  if (dot(g, tau).n !== 0n || dot(h, tau).n !== 0n || independent.every((x) => x.n === 0n))
    throw new Error('Balanced input plane invariant failed');
  const R = tensor(
      [
        [c(u), c(v)],
        [c(a.neg(v)), c(u)],
      ],
      I(4),
    ),
    RT = trans(R),
    blocks = (x: SignedRational[]) => {
      const parts = mapped.map((M, j) => scale(M, x[j]!)),
        O = parts[0]!.map((row, i) =>
          row.map((v, j) => a.cadd(v, a.cadd(parts[1]![i]![j]!, parts[2]![i]![j]!))),
        ),
        Q = mul(mul(R, O), RT);
      return {
        H: Q.slice(0, 4).map((row) => row.slice(0, 4)),
        K: Q.slice(4).map((row) => row.slice(0, 4)),
      };
    },
    first = blocks(g),
    second = blocks(h),
    A = first.H,
    B = second.H;
  if (real(trace(A)).n !== 0n || real(trace(B)).n !== 0n)
    throw new Error('Balanced input plane trace invariant failed');
  const A2 = mul(A, A),
    B2 = mul(B, B),
    coeff = [
      real(trace(mul(A2, A))),
      a.scale(real(trace(mul(A2, B))), 3n),
      a.scale(real(trace(mul(A, B2))), 3n),
      real(trace(mul(B2, B))),
    ],
    identicallyZero = coeff.every((x) => x.n === 0n),
    serialized = coeff.map(serializeSignedRational),
    modelDigest = createHash('sha256').update(JSON.stringify(r)).digest('hex');
  return {
    status: identicallyZero
      ? ('balanced-cubic-identically-zero' as const)
      : ('certified-rational-balanced-cubic' as const),
    scope,
    certificate: {
      modelDigest,
      targetDigest: su.certificate.targetDigest,
      pauliTransfer: T.map((row) => row.map(serializeSignedRational)),
      deltaT: serializeSignedRational(deltaT),
      inputPlaneCross: e.map(serializeSignedRational),
      outputTau: tau.map(serializeSignedRational),
      selectedCoordinateAxis: ['X', 'Y', 'Z'][axis]!,
      firstBasis: g.map(serializeSignedRational),
      secondBasis: h.map(serializeSignedRational),
      homogeneousCoefficientOrder: 'a^3,a^2*b,a*b^2,b^3' as const,
      coefficients: serialized,
      firstLowerLeftBlock: first.K.map((row) => row.map(a.serialize)),
      secondLowerLeftBlock: second.K.map((row) => row.map(a.serialize)),
      exactInputPlaneTraceZero: true as const,
      projectiveBasisIndependent: true as const,
      realCompatibleAxesFound: false as const,
      universalParameterSynthesisEstablished: false as const,
    },
  };
}
