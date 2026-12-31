import {
  boundedComplexRational,
  serializeSignedRational,
  type GaussianRational,
} from './bounded-complex-rational.js';
import { verifyFiniteBpxDiscreteSpectralBracket } from './finite-bpx-discrete-spectral-bracket-replay.js';
import type {
  FiniteBpxMinimumNormSolutionRequest,
  certifyFiniteBpxMinimumNormSolution,
} from './finite-bpx-minimum-norm-solution.js';
export type FiniteBpxMinimumNormSolutionReport = ReturnType<
  typeof certifyFiniteBpxMinimumNormSolution
>;
/** Independently verify linear residuals, reconstruct each coefficient
 * using recursive prolongation, and verify synthesis and minimum norm
 * through y in range(S^†) and ||y||² = <dual,u>. */
export function verifyFiniteBpxMinimumNormSolution(
  input: FiniteBpxMinimumNormSolutionRequest,
  claimed: FiniteBpxMinimumNormSolutionReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    s = r.spectralRequest,
    d = s.spatialDimension,
    L = s.finestLevel,
    b = s.maxIntegerBits,
    A = boundedComplexRational(b);
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    v = verifyFiniteBpxDiscreteSpectralBracket(s, r.spectralProof),
    grid = 2 ** L - 1,
    spec = r.spectralProof.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (!v.certificate || !spec) return mismatch('spectral proof replay withheld');
  const N = spec.fineNodes;
  if (r.rhs.length !== N) throw new RangeError('BPX RHS length differs from verified fine grid');
  if (
    c.fineSolution.length !== N ||
    c.dualFineVector.length !== N ||
    c.reconstructedFineSolution.length !== N ||
    c.levels.length !== L
  )
    return mismatch('complete solution shape differs');
  const ser = (x: readonly GaussianRational[]) => x.map(A.serialize),
    same = (x: readonly GaussianRational[], y: readonly GaussianRational[]) =>
      JSON.stringify(ser(x)) === JSON.stringify(ser(y));
  try {
    const rhs = r.rhs.map(A.pc),
      u = c.fineSolution.map(A.pc),
      dual = c.dualFineVector.map(A.pc),
      K = spec.dimensionlessLaplacian.map((row) => row.map(A.pc)),
      R = spec.dimensionlessBpx.map((row) => row.map(A.pc)),
      mv = (M: ReadonlyArray<readonly GaussianRational[]>, x: readonly GaussianRational[]) =>
        M.map((row) => row.reduce((z, a, k) => A.cadd(z, A.cmul(a, x[k]!)), A.zero));
    if (A.normV(rhs).n === 0n || !same(mv(K, u), rhs) || !same(mv(R, dual), u))
      return mismatch('fine or dual linear residual differs');
    const coords = (i: number, size: number) =>
        Array.from({ length: d }, (_, k) => Math.floor(i / size ** k) % size),
      fine = Array.from({ length: N }, (_, i) => coords(i, grid)),
      rebuilt = Array.from({ length: N }, () => A.zero);
    let norm = A.f(0n);
    for (let l = 1; l <= L; l++) {
      const coarse = 2 ** l - 1,
        nc = coarse ** d,
        nodes = Array.from({ length: nc }, (_, i) => coords(i, coarse));
      let J = Array.from({ length: coarse + 2 }, (_, i) =>
        Array.from({ length: coarse }, (_, j) => (i === j + 1 ? A.f(1n) : A.f(0n))),
      );
      for (let t = l; t < L; t++) {
        const old = J;
        J = Array.from({ length: 2 * old.length - 1 }, (_, i) =>
          Array.from({ length: coarse }, (_, j) =>
            i % 2 === 0
              ? old[i / 2]![j]!
              : A.scale(A.add(old[(i - 1) / 2]![j]!, old[(i + 1) / 2]![j]!), 1n, 2n),
          ),
        );
      }
      const coeff = Array.from({ length: nc }, () => A.zero),
        row = c.levels[l - 1]!,
        power = (L - l) * (2 - d),
        weight = power >= 0 ? A.f(1n << BigInt(power)) : A.f(1n, 1n << BigInt(-power));
      if (
        row.level !== l ||
        row.unscaledCoefficients.length !== nc ||
        JSON.stringify(row.scaleSquared) !== JSON.stringify(serializeSignedRational(weight))
      )
        return mismatch('multilevel scale or coefficient population differs');
      const H = fine.map((x) =>
        nodes.map((y) => x.reduce((a, v, k) => A.mul(a, J[v + 1]![y[k]!]!), A.f(1n))),
      );
      for (let i = 0; i < N; i++)
        for (let j = 0; j < nc; j++)
          coeff[j] = A.cadd(coeff[j]!, A.cscale(dual[i]!, H[i]![j]!.n, H[i]![j]!.d));
      if (!same(coeff, row.unscaledCoefficients.map(A.pc)))
        return mismatch('minimum-norm coefficient projection differs');
      norm = A.add(norm, A.mul(weight, A.normV(coeff)));
      for (let j = 0; j < nc; j++)
        for (let i = 0; i < N; i++) {
          const x = A.mul(weight, H[i]![j]!);
          rebuilt[i] = A.cadd(rebuilt[i]!, A.cscale(coeff[j]!, x.n, x.d));
        }
    }
    const dualInner = A.dot(dual, u);
    if (
      dualInner.im.n !== 0n ||
      dualInner.re.n !== norm.n ||
      dualInner.re.d !== norm.d ||
      !same(rebuilt, u) ||
      !same(rebuilt, c.reconstructedFineSolution.map(A.pc)) ||
      JSON.stringify([
        c.independentSpectralReplay,
        c.minimumCoefficientSquaredNorm,
        c.fineSolutionSquaredNorm,
        c.minimumNormEstablished,
        c.quantumStatePrepared,
        c.actualQueriesMeasured,
      ]) !==
        JSON.stringify([
          v,
          serializeSignedRational(norm),
          serializeSignedRational(A.normV(u)),
          true,
          false,
          false,
        ])
    )
      return mismatch('exact BPX synthesis or minimum-norm identity differs');
    return {
      status: 'verified-finite-BPX-minimum-norm-coefficient-solution' as const,
      certificate: {
        fineSolution: ser(u),
        minimumCoefficientSquaredNorm: serializeSignedRational(norm),
        minimumNormEstablished: true as const,
        quantumStatePrepared: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'BPX-minimum-norm-replay-integer-budget-exhausted' as const,
        certificate: null,
      };
    throw e;
  }
}
