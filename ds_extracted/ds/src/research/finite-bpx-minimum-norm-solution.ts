import {
  boundedComplexRational,
  serializeSignedRational,
  type GaussianRational,
  type GaussianRationalInput,
} from './bounded-complex-rational.js';
import {
  verifyFiniteBpxDiscreteSpectralBracket,
  type FiniteBpxDiscreteSpectralBracketReport,
} from './finite-bpx-discrete-spectral-bracket-replay.js';
import type { FiniteBpxDiscreteSpectralBracketRequest } from './finite-bpx-discrete-spectral-bracket.js';
export interface FiniteBpxMinimumNormSolutionRequest {
  readonly spectralRequest: FiniteBpxDiscreteSpectralBracketRequest;
  readonly spectralProof: FiniteBpxDiscreteSpectralBracketReport;
  /** RHS of the dimensionless fine-grid equation K u = b. */
  readonly rhs: readonly GaussianRationalInput[];
}
/** Exact classical reconstruction of the minimum-norm multilevel
 * coefficient solution, using the independently verified K,R. The
 * dimensionless S_l=sqrt(r^(2-d))*J_l; store unscaled coefficients and
 * rational squared scale, avoiding rounded irrational amplitudes.
 * y=S^† R^-1 u lies in range(S^†), hence is the minimum-norm solution. */
export function certifyFiniteBpxMinimumNormSolution(input: FiniteBpxMinimumNormSolutionRequest) {
  const r = structuredClone(input),
    s = r.spectralRequest,
    d = s.spatialDimension,
    L = s.finestLevel,
    b = s.maxIntegerBits,
    A = boundedComplexRational(b),
    scope = 'finite-BPX-exact-dimensionless-minimum-norm-coefficient-solution' as const,
    v = verifyFiniteBpxDiscreteSpectralBracket(s, r.spectralProof),
    c = r.spectralProof.certificate;
  if (!v.certificate || !c)
    return {
      status: 'BPX-minimum-norm-spectral-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const N = c.fineNodes,
    grid = 2 ** L - 1;
  if (r.rhs.length !== N) throw new RangeError('BPX RHS length differs from verified fine grid');
  const ser = (x: readonly GaussianRational[]) => x.map(A.serialize),
    coords = (i: number, size: number) =>
      Array.from({ length: d }, (_, k) => 1 + (Math.floor(i / size ** k) % size));
  try {
    const K = c.dimensionlessLaplacian.map((row) => row.map(A.pc)),
      R = c.dimensionlessBpx.map((row) => row.map(A.pc)),
      KI = c.laplacianInverse.map((row) => row.map(A.pc)),
      rhs = r.rhs.map(A.pc),
      mv = (M: ReadonlyArray<readonly GaussianRational[]>, x: readonly GaussianRational[]) =>
        M.map((row) => row.reduce((z, v, i) => A.cadd(z, A.cmul(v, x[i]!)), A.zero)),
      u = mv(KI, rhs);
    if (A.normV(rhs).n === 0n)
      return { status: 'BPX-minimum-norm-zero-RHS-withheld' as const, scope, certificate: null };
    const aug = R.map((row, i) => [...row, u[i]!]);
    for (let k = 0; k < N; k++) {
      const pivot = aug[k]![k]!;
      if (pivot.im.n !== 0n || pivot.re.n <= 0n)
        throw new Error('BPX positive R solve pivot invariant');
      aug[k] = aug[k]!.map((x) => A.cscale(x, pivot.re.d, pivot.re.n));
      for (let i = 0; i < N; i++)
        if (i !== k) {
          const q = aug[i]![k]!;
          if (q.re.n || q.im.n)
            aug[i] = aug[i]!.map((x, j) => A.cadd(x, A.cscale(A.cmul(q, aug[k]![j]!), -1n)));
        }
    }
    const dual = aug.map((row) => row[N]!),
      fineCoords = Array.from({ length: N }, (_, i) => coords(i, grid)),
      reconstructed = Array.from({ length: N }, () => A.zero),
      levels = [];
    let norm = A.f(0n);
    for (let l = 1; l <= L; l++) {
      const ratio = 2 ** (L - l),
        coarse = 2 ** l - 1,
        nc = coarse ** d,
        coarseCoords = Array.from({ length: nc }, (_, i) => coords(i, coarse)),
        J = fineCoords.map((x) =>
          coarseCoords.map((y) =>
            x.reduce(
              (s, a, k) =>
                A.mul(
                  s,
                  A.f(BigInt(Math.max(0, ratio - Math.abs(a - ratio * y[k]!))), BigInt(ratio)),
                ),
              A.f(1n),
            ),
          ),
        ),
        power = (L - l) * (2 - d),
        weight = power >= 0 ? A.f(1n << BigInt(power)) : A.f(1n, 1n << BigInt(-power)),
        unscaled = Array.from({ length: nc }, (_, j) =>
          J.reduce((sum, row, i) => A.cadd(sum, A.cscale(dual[i]!, row[j]!.n, row[j]!.d)), A.zero),
        );
      norm = A.add(norm, A.mul(weight, A.normV(unscaled)));
      for (let i = 0; i < N; i++)
        for (let j = 0; j < nc; j++) {
          const q = A.mul(weight, J[i]![j]!);
          reconstructed[i] = A.cadd(reconstructed[i]!, A.cscale(unscaled[j]!, q.n, q.d));
        }
      levels.push({
        level: l,
        scaleSquared: serializeSignedRational(weight),
        unscaledCoefficients: ser(unscaled),
      });
    }
    const equal = (x: readonly GaussianRational[], y: readonly GaussianRational[]) =>
      JSON.stringify(ser(x)) === JSON.stringify(ser(y));
    if (!equal(mv(K, u), rhs) || !equal(mv(R, dual), u) || !equal(reconstructed, u))
      throw new Error('Exact BPX fine recovery invariant');
    return {
      status: 'certified-finite-BPX-minimum-norm-coefficient-solution' as const,
      scope,
      certificate: {
        independentSpectralReplay: v,
        fineSolution: ser(u),
        dualFineVector: ser(dual),
        levels,
        reconstructedFineSolution: ser(reconstructed),
        minimumCoefficientSquaredNorm: serializeSignedRational(norm),
        fineSolutionSquaredNorm: serializeSignedRational(A.normV(u)),
        minimumNormEstablished: true as const,
        quantumStatePrepared: false as const,
        actualQueriesMeasured: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'BPX-minimum-norm-integer-budget-exhausted' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
