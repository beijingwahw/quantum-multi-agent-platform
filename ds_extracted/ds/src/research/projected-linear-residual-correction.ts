import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type GaussianRational,
  type GaussianRationalInput,
} from './bounded-complex-rational.js';
type Fraction = { readonly numerator: string; readonly denominator: string };
export interface ProjectedLinearResidualCorrectionRequest {
  readonly matrix: ReadonlyArray<readonly GaussianRationalInput[]>;
  readonly projector: ReadonlyArray<readonly GaussianRationalInput[]>;
  readonly rhs: readonly GaussianRationalInput[];
  readonly coarseVector: readonly GaussianRationalInput[];
  readonly amplification: Fraction;
  readonly coarseScale: Fraction;
  readonly maxIntegerBits: number;
}
/** Exact finite instance of arXiv:2612.45795 §§1.2,3.2.
 * Verify an orthogonal projector, amplify its target component through
 * B_sigma=B(I-P+P/sigma), then correct the coarse residual using the
 * original inverse. No physical block-encoding or quantum query claim. */
export function certifyProjectedLinearResidualCorrection(
  input: ProjectedLinearResidualCorrectionRequest,
) {
  const r = structuredClone(input),
    n = r.matrix.length,
    b = r.maxIntegerBits,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(n, 1, 16) ||
    !safe(b, 1, 4096) ||
    r.matrix.some((x) => x.length !== n) ||
    r.projector.length !== n ||
    r.projector.some((x) => x.length !== n) ||
    r.rhs.length !== n ||
    r.coarseVector.length !== n
  )
    throw new RangeError('Invalid bounded projected linear system');
  const scope = 'finite-exact-Gaussian-rational-projected-linear-residual-identity' as const,
    A = boundedComplexRational(b),
    eq = (x: GaussianRational, y: GaussianRational) =>
      x.re.n === y.re.n && x.re.d === y.re.d && x.im.n === y.im.n && x.im.d === y.im.d,
    sub = (x: GaussianRational, y: GaussianRational) => A.cadd(x, A.cscale(y, -1n)),
    div = (x: GaussianRational, y: GaussianRational) => {
      const norm = A.norm(y);
      if (norm.n === 0n) throw new RangeError('Singular inverse pivot');
      return A.cscale(A.cmul(x, A.conj(y)), norm.d, norm.n);
    },
    zero = (v: GaussianRational) => v.re.n === 0n && v.im.n === 0n,
    frac = (x: Fraction) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: '0', denominator: x.denominator }).re,
    mat = (x: ReadonlyArray<readonly GaussianRationalInput[]>) => x.map((row) => row.map(A.pc)),
    I = Array.from({ length: n }, (_, i) =>
      Array.from({ length: n }, (_, j) => (i === j ? A.one : A.zero)),
    ),
    mul = (
      X: ReadonlyArray<readonly GaussianRational[]>,
      Y: ReadonlyArray<readonly GaussianRational[]>,
    ) =>
      X.map((row) =>
        Array.from({ length: n }, (_, j) =>
          row.reduce((s, v, i) => A.cadd(s, A.cmul(v, Y[i]![j]!)), A.zero),
        ),
      ),
    mv = (X: ReadonlyArray<readonly GaussianRational[]>, v: readonly GaussianRational[]) =>
      X.map((row) => row.reduce((s, x, i) => A.cadd(s, A.cmul(x, v[i]!)), A.zero)),
    serialize = (X: ReadonlyArray<readonly GaussianRational[]>) =>
      X.map((row) => row.map(A.serialize)),
    same = (X: readonly GaussianRational[], Y: readonly GaussianRational[]) =>
      X.every((x, i) => eq(x, Y[i]!));
  function inverse(X: ReadonlyArray<readonly GaussianRational[]>) {
    const M = X.map((row, i) => [...row, ...I[i]!]);
    for (let j = 0; j < n; j++) {
      let k = j;
      while (k < n && zero(M[k]![j]!)) k++;
      if (k === n) throw new RangeError('Matrix is singular');
      [M[j], M[k]] = [M[k]!, M[j]!];
      const row = M[j]!,
        pivot = row[j]!;
      for (let t = 0; t < 2 * n; t++) row[t] = div(row[t]!, pivot);
      for (let i = 0; i < n; i++) {
        if (i === j) continue;
        const dst = M[i]!,
          v = dst[j]!;
        if (zero(v)) continue;
        for (let t = 0; t < 2 * n; t++) dst[t] = sub(dst[t]!, A.cmul(v, row[t]!));
      }
    }
    return M.map((row) => row.slice(n));
  }
  try {
    const B = mat(r.matrix),
      P = mat(r.projector),
      rhs = r.rhs.map(A.pc),
      v = r.coarseVector.map(A.pc),
      sigma = frac(r.amplification),
      scale = frac(r.coarseScale);
    if (sigma.n < sigma.d || scale.n <= 0n)
      throw new RangeError('Amplification must be >=1 and coarse scale positive');
    if (
      P.some((row, i) => row.some((x, j) => !eq(x, A.conj(P[j]![i]!)))) ||
      mul(P, P).some((row, i) => !same(row, P[i]!))
    )
      throw new RangeError('Declared projector is not orthogonal');
    const Binv = inverse(B);
    if (mul(B, Binv).some((row, i) => !same(row, I[i]!)))
      throw new Error('Exact inverse replay invariant');
    const x = mv(Binv, rhs),
      target = mv(P, x),
      projectedNorm = A.normV(target),
      solutionNorm = A.normV(x);
    if (projectedNorm.n === 0n)
      return { status: 'projected-linear-target-zero' as const, scope, certificate: null };
    const Bsigma = mul(
        B,
        P.map((row, i) =>
          row.map((p, j) => A.cadd(sub(I[i]![j]!, p), A.cscale(p, sigma.d, sigma.n))),
        ),
      ),
      amplified = x.map((z, i) =>
        A.cadd(sub(z, target[i]!), A.cscale(target[i]!, sigma.n, sigma.d)),
      ),
      scaled = amplified.map((z) => A.cscale(z, scale.n, scale.d)),
      residual = mv(Bsigma, v).map((z, i) => sub(z, A.cscale(rhs[i]!, scale.n, scale.d))),
      correction = mv(P, mv(Binv, residual)).map((z) => A.cscale(z, sigma.n, sigma.d)),
      corrected = mv(P, v).map((z, i) => sub(z, correction[i]!)),
      expected = mv(P, scaled),
      amplifiedNorm = A.normV(amplified),
      amplifiedProjectedNorm = A.normV(mv(P, amplified)),
      fraction = (a: typeof solutionNorm, c: typeof solutionNorm) => A.f(a.n * c.d, a.d * c.n),
      frobenius = (X: ReadonlyArray<readonly GaussianRational[]>) =>
        X.flat().reduce((s, z) => A.add(s, A.norm(z)), A.f(0n));
    if (!same(mv(Bsigma, amplified), rhs) || !same(corrected, expected))
      throw new Error('Projected residual correction identity failed');
    return {
      status: 'certified-exact-projected-linear-residual-correction' as const,
      scope,
      certificate: {
        modelDigest: createHash('sha256')
          .update(
            JSON.stringify([
              r,
              serialize(Binv),
              serialize(Bsigma),
              residual.map(A.serialize),
              corrected.map(A.serialize),
            ]),
          )
          .digest('hex'),
        inverse: serialize(Binv),
        amplifiedMatrix: serialize(Bsigma),
        originalSolution: x.map(A.serialize),
        projectedSolution: target.map(A.serialize),
        amplifiedSolution: amplified.map(A.serialize),
        residual: residual.map(A.serialize),
        correctedProjectedSolution: corrected.map(A.serialize),
        originalProjectionProbability: serializeSignedRational(
          fraction(projectedNorm, solutionNorm),
        ),
        amplifiedProjectionProbability: serializeSignedRational(
          fraction(amplifiedProjectedNorm, amplifiedNorm),
        ),
        residualNormSquared: serializeSignedRational(A.normV(residual)),
        inverseFrobeniusNormSquared: serializeSignedRational(frobenius(Binv)),
        projectedInverseFrobeniusNormSquared: serializeSignedRational(frobenius(mul(P, Binv))),
        normalizedTargetIdentityExact: true as const,
        quantumOracleComplexityMeasured: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'projected-linear-integer-budget-exhausted' as const,
        scope,
        certificate: null,
      };
    if (e instanceof RangeError && e.message === 'Matrix is singular')
      return {
        status: 'projected-linear-singular-matrix-withheld' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
