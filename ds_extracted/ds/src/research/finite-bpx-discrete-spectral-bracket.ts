import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import { certifyExactHermitianPsdFactor } from './exact-hermitian-psd-factor.js';
import { verifyExactHermitianPsdFactor } from './exact-hermitian-psd-factor-replay.js';
export interface FiniteBpxDiscreteSpectralBracketRequest {
  readonly spatialDimension: number;
  readonly finestLevel: number;
  readonly maxFineNodes: number;
  readonly maxIntegerBits: number;
  readonly lambdaLower: {
    readonly numerator: number | string;
    readonly denominator: number | string;
  };
  readonly lambdaUpper: {
    readonly numerator: number | string;
    readonly denominator: number | string;
  };
}
/** Reconstruct dimensionless K and BPX R for homogeneous Dirichlet finite
 * differences. The positive Gram spectrum equals that of K^(1/2) R K^(1/2).
 * Exact PSD of R-lower*K^-1 and upper*K^-1-R certifies a finite spectral
 * bracket without irrational matrix square roots or numerical eigenvalues. */
export function certifyFiniteBpxDiscreteSpectralBracket(
  input: FiniteBpxDiscreteSpectralBracketRequest,
) {
  const r = structuredClone(input),
    d = r.spatialDimension,
    L = r.finestLevel,
    b = r.maxIntegerBits,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h,
    scope = 'finite-BPX-positive-spectrum-exact-congruence-bracket' as const;
  if (!safe(d, 1, 4) || !safe(L, 1, 5) || !safe(b, 1, 4096) || !safe(r.maxFineNodes, 1, 64))
    throw new RangeError('Invalid bounded BPX spectral bracket request');
  const grid = 2 ** L - 1,
    N = grid ** d;
  if (N > r.maxFineNodes)
    return { status: 'BPX-fine-grid-budget-withheld' as const, scope, certificate: null };
  const A = boundedComplexRational(b),
    one = A.f(1n),
    zero = A.f(0n),
    f = (x: { numerator: number | string; denominator: number | string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    coords = (k: number) => Array.from({ length: d }, (_, j) => Math.floor(k / grid ** j) % grid),
    ser = (M: ReadonlyArray<readonly SignedRational[]>) =>
      M.map((row) =>
        row.map((x) => ({
          realNumerator: x.n.toString(),
          imaginaryNumerator: '0',
          denominator: x.d.toString(),
        })),
      );
  try {
    const lo = f(r.lambdaLower),
      hi = f(r.lambdaUpper);
    if (lo.n <= 0n || lo.n * hi.d > hi.n * lo.d)
      throw new RangeError('Invalid positive BPX eigenvalue bounds');
    const idx = Array.from({ length: N }, (_, k) => coords(k)),
      K = idx.map((x, i) =>
        idx.map((y, j) =>
          A.f(
            i === j
              ? BigInt(2 * d)
              : x.reduce((s, z, k) => s + Math.abs(z - y[k]!), 0) === 1
                ? -1n
                : 0n,
          ),
        ),
      ),
      R = Array.from({ length: N }, () => Array.from({ length: N }, () => zero));
    for (let l = 1; l <= L; l++) {
      const coarse = 2 ** l - 1;
      let J = Array.from({ length: coarse }, (_, i) =>
        Array.from({ length: coarse }, (_, j) => (i === j ? one : zero)),
      );
      for (let t = l; t < L; t++) {
        const old = J,
          n = old.length,
          newSize = 2 * n + 1;
        J = Array.from({ length: newSize }, (_, i) =>
          Array.from({ length: coarse }, (_, j) => {
            if (i % 2 === 1) return old[(i - 1) / 2]![j]!;
            const a = i === 0 ? zero : old[i / 2 - 1]![j]!,
              z = i === newSize - 1 ? zero : old[i / 2]![j]!;
            return A.scale(A.add(a, z), 1n, 2n);
          }),
        );
      }
      const JJ = J.map((row) =>
          J.map((other) => row.reduce((s, x, k) => A.add(s, A.mul(x, other[k]!)), zero)),
        ),
        power = (L - l) * (2 - d),
        weight = power >= 0 ? A.f(1n << BigInt(power)) : A.f(1n, 1n << BigInt(-power));
      for (let i = 0; i < N; i++)
        for (let j = 0; j < N; j++) {
          const term = idx[i]!.reduce((s, x, k) => A.mul(s, JJ[x]![idx[j]![k]!]!), weight);
          R[i]![j] = A.add(R[i]![j]!, term);
        }
    }
    const Kp = certifyExactHermitianPsdFactor({ matrix: ser(K), maxIntegerBits: b }),
      Kreplay = verifyExactHermitianPsdFactor({ matrix: ser(K), maxIntegerBits: b }, Kp);
    if (Kreplay.certificate?.rank !== N)
      return {
        status: 'BPX-Laplacian-positive-definite-proof-withheld' as const,
        scope,
        certificate: null,
      };
    const M = K.map((row, i) => [
      ...row,
      ...Array.from({ length: N }, (_, j) => (i === j ? one : zero)),
    ]);
    for (let k = 0; k < N; k++) {
      const pivot = M[k]![k]!;
      if (pivot.n <= 0n) throw new Error('Positive definite inverse elimination pivot');
      M[k] = M[k]!.map((x) => A.scale(x, pivot.d, pivot.n));
      for (let i = 0; i < N; i++)
        if (i !== k) {
          const v = M[i]![k]!;
          if (v.n !== 0n) M[i] = M[i]!.map((x, j) => A.sub(x, A.mul(v, M[k]![j]!)));
        }
    }
    const KI = M.map((row) => row.slice(N)),
      lower = R.map((row, i) => row.map((x, j) => A.sub(x, A.mul(lo, KI[i]![j]!)))),
      upper = R.map((row, i) => row.map((x, j) => A.sub(A.mul(hi, KI[i]![j]!), x)));
    const lowReq = { matrix: ser(lower), maxIntegerBits: b },
      highReq = { matrix: ser(upper), maxIntegerBits: b },
      lowProof = certifyExactHermitianPsdFactor(lowReq),
      highProof = certifyExactHermitianPsdFactor(highReq);
    if (
      !verifyExactHermitianPsdFactor(lowReq, lowProof).certificate ||
      !verifyExactHermitianPsdFactor(highReq, highProof).certificate
    )
      return {
        status: 'BPX-positive-spectrum-bracket-withheld' as const,
        scope,
        certificate: null,
      };
    const coarseColumns = Array.from({ length: L }, (_, i) => (2 ** (i + 1) - 1) ** d).reduce(
      (s, x) => s + x,
      0,
    );
    return {
      status: 'certified-finite-BPX-positive-spectrum-bracket' as const,
      scope,
      certificate: {
        fineNodes: N,
        multilevelColumns: coarseColumns,
        positiveSpectrumRank: N,
        gramNullity: coarseColumns - N,
        dimensionlessLaplacian: ser(K),
        dimensionlessBpx: ser(R),
        laplacianInverse: ser(KI),
        laplacianProof: Kp,
        lowerCongruenceProof: lowProof,
        upperCongruenceProof: highProof,
        lambdaLower: serializeSignedRational(lo),
        lambdaUpper: serializeSignedRational(hi),
        positiveSpectrumConditionUpper: serializeSignedRational(A.scale(hi, lo.d, lo.n)),
        quantumCircuitConstructed: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return { status: 'BPX-spectral-integer-budget-exhausted' as const, scope, certificate: null };
    throw e;
  }
}
