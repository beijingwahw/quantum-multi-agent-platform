import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type GaussianRational,
  type GaussianRationalInput,
} from './bounded-complex-rational.js';
import type {
  certifyProjectedLinearResidualCorrection,
  ProjectedLinearResidualCorrectionRequest,
} from './projected-linear-residual-correction.js';
export type ProjectedLinearResidualCorrectionReport = ReturnType<
  typeof certifyProjectedLinearResidualCorrection
>;
/** Independent exact witness replay: verify both inverse matrix identities,
 * form the residual by applying B to the divided target component rather
 * than constructing a solve, and check the corrected projected target
 * and every norm ledger from the input. */
export function verifyProjectedLinearResidualCorrection(
  input: ProjectedLinearResidualCorrectionRequest,
  claimed: ProjectedLinearResidualCorrectionReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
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
    throw new RangeError('Invalid projected linear replay request');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    A = boundedComplexRational(b),
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    mat = (m: ReadonlyArray<readonly GaussianRationalInput[]>) => m.map((row) => row.map(A.pc)),
    sub = (x: GaussianRational, y: GaussianRational) => A.cadd(x, A.cscale(y, -1n)),
    eq = (x: GaussianRational, y: GaussianRational) =>
      x.re.n === y.re.n && x.re.d === y.re.d && x.im.n === y.im.n && x.im.d === y.im.d,
    same = (x: readonly GaussianRational[], y: readonly GaussianRational[]) =>
      x.length === y.length && x.every((z, i) => eq(z, y[i]!)),
    I = Array.from({ length: n }, (_, i) =>
      Array.from({ length: n }, (_, j) => (i === j ? A.one : A.zero)),
    ),
    frac = (x: { numerator: string; denominator: string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: '0', denominator: x.denominator }).re,
    mv = (M: ReadonlyArray<readonly GaussianRational[]>, v: readonly GaussianRational[]) =>
      M.map((row) => row.reduce((s, x, i) => A.cadd(s, A.cmul(x, v[i]!)), A.zero)),
    columns = (M: ReadonlyArray<readonly GaussianRational[]>) =>
      Array.from({ length: n }, (_, j) => M.map((row) => row[j]!)),
    mm = (
      M: ReadonlyArray<readonly GaussianRational[]>,
      N: ReadonlyArray<readonly GaussianRational[]>,
    ) => columns(columns(N).map((v) => mv(M, v)));
  try {
    if (
      c.inverse.length !== n ||
      c.inverse.some((x) => x.length !== n) ||
      c.amplifiedMatrix.length !== n ||
      c.amplifiedMatrix.some((x) => x.length !== n)
    )
      return mismatch('malformed inverse or amplified matrix');
    const B = mat(r.matrix),
      P = mat(r.projector),
      Binv = mat(c.inverse),
      sigma = frac(r.amplification),
      scale = frac(r.coarseScale),
      rhs = r.rhs.map(A.pc),
      v = r.coarseVector.map(A.pc);
    if (sigma.n < sigma.d || scale.n <= 0n) throw new RangeError('Invalid sigma or coarse scale');
    if (
      P.some((row, i) => row.some((x, j) => !eq(x, A.conj(P[j]![i]!)))) ||
      mm(P, P).some((row, i) => !same(row, P[i]!))
    )
      throw new RangeError('Declared projector is not orthogonal');
    if (
      mm(B, Binv).some((row, i) => !same(row, I[i]!)) ||
      mm(Binv, B).some((row, i) => !same(row, I[i]!))
    )
      return mismatch('inverse witness fails two-sided identity');
    function divideTarget(v: readonly GaussianRational[]) {
      const target = mv(P, v);
      return v.map((x, i) => A.cadd(sub(x, target[i]!), A.cscale(target[i]!, sigma.d, sigma.n)));
    }
    const Bsigma = columns(columns(I).map((e) => mv(B, divideTarget(e)))),
      x = mv(Binv, rhs),
      target = mv(P, x),
      amplified = x.map((z, i) =>
        A.cadd(sub(z, target[i]!), A.cscale(target[i]!, sigma.n, sigma.d)),
      ),
      residual = mv(B, divideTarget(v)).map((z, i) => sub(z, A.cscale(rhs[i]!, scale.n, scale.d))),
      correction = mv(P, mv(Binv, residual)).map((z) => A.cscale(z, sigma.n, sigma.d)),
      corrected = mv(P, v).map((x, i) => sub(x, correction[i]!)),
      wanted = target.map((x) => A.cscale(x, scale.n * sigma.n, scale.d * sigma.d));
    if (!same(corrected, wanted) || !same(mv(B, divideTarget(amplified)), rhs))
      return mismatch('direct residual correction identity differs');
    const norm = A.normV(target),
      total = A.normV(x),
      ampNorm = A.normV(mv(P, amplified)),
      ampTotal = A.normV(amplified);
    if (norm.n === 0n) return mismatch('zero projected target');
    const serialize = (M: ReadonlyArray<readonly GaussianRational[]>) =>
        M.map((row) => row.map(A.serialize)),
      frob = (M: ReadonlyArray<readonly GaussianRational[]>) =>
        M.flat().reduce((s, v) => A.add(s, A.norm(v)), A.f(0n)),
      ratio = (x: typeof norm, y: typeof norm) => A.f(x.n * y.d, x.d * y.n),
      digest = createHash('sha256')
        .update(
          JSON.stringify([
            r,
            serialize(Binv),
            serialize(Bsigma),
            residual.map(A.serialize),
            corrected.map(A.serialize),
          ]),
        )
        .digest('hex');
    if (
      JSON.stringify([
        c.modelDigest,
        c.inverse,
        c.amplifiedMatrix,
        c.originalSolution,
        c.projectedSolution,
        c.amplifiedSolution,
        c.residual,
        c.correctedProjectedSolution,
        c.originalProjectionProbability,
        c.amplifiedProjectionProbability,
        c.residualNormSquared,
        c.inverseFrobeniusNormSquared,
        c.projectedInverseFrobeniusNormSquared,
        c.normalizedTargetIdentityExact,
        c.quantumOracleComplexityMeasured,
      ]) !==
      JSON.stringify([
        digest,
        serialize(Binv),
        serialize(Bsigma),
        x.map(A.serialize),
        target.map(A.serialize),
        amplified.map(A.serialize),
        residual.map(A.serialize),
        corrected.map(A.serialize),
        serializeSignedRational(ratio(norm, total)),
        serializeSignedRational(ratio(ampNorm, ampTotal)),
        serializeSignedRational(A.normV(residual)),
        serializeSignedRational(frob(Binv)),
        serializeSignedRational(frob(mm(P, Binv))),
        true,
        false,
      ])
    )
      return mismatch('projected target or exact resource norm ledger mismatch');
    return {
      status: 'verified-exact-projected-linear-residual-correction' as const,
      certificate: {
        modelDigest: digest,
        correctedProjectedSolution: corrected.map(A.serialize),
        normalizedTargetIdentityExact: true as const,
        quantumOracleComplexityMeasured: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'projected-linear-replay-integer-budget-exhausted' as const,
        certificate: null,
      };
    throw e;
  }
}
