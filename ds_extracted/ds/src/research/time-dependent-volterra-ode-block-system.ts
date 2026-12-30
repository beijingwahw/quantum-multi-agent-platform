import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type GaussianRational,
  type GaussianRationalInput,
  type SignedRational,
} from './bounded-complex-rational.js';
type Fraction = { readonly numerator: string; readonly denominator: string };
export interface TimeDependentVolterraOdeBlockSystemRequest {
  readonly sampleMatrices: ReadonlyArray<ReadonlyArray<readonly GaussianRationalInput[]>>;
  readonly initial: readonly GaussianRationalInput[];
  readonly segments: number;
  readonly sqrtSegments: number;
  readonly samplesPerSegment: number;
  readonly sqrtSamplesPerSegment: number;
  readonly segmentDuration: Fraction;
  readonly matrixNormUpper: Fraction;
  readonly maxIntegerBits: number;
  readonly maxPropagatorPairs: number;
}
/** Exact time-dependent Volterra block system of arXiv:2612.45795
 * Eqs. (57)-(59), restricted to perfect-square rational scale factors.
 * Time-ordered Euler transitions and scaled internal/boundary variables
 * are checked against the sparse normalized matrix. Discrete propagator
 * Frobenius bounds distinguish terminal versus all-pairs growth; no
 * continuous-time approximation or oracle query claim accompanies them. */
export function certifyTimeDependentVolterraOdeBlockSystem(
  input: TimeDependentVolterraOdeBlockSystemRequest,
) {
  const r = structuredClone(input),
    n = r.initial.length,
    T = r.segments,
    D = r.samplesPerSegment,
    b = r.maxIntegerBits,
    K = T * D,
    blocks = T * (D + 1) + 1,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(n, 1, 4) ||
    !safe(T, 7, 16) ||
    !safe(r.sqrtSegments, 1, 4) ||
    r.sqrtSegments ** 2 !== T ||
    !safe(D, 1, 16) ||
    !safe(r.sqrtSamplesPerSegment, 1, 4) ||
    r.sqrtSamplesPerSegment ** 2 !== D ||
    (D & (D - 1)) !== 0 ||
    r.sampleMatrices.length !== K ||
    r.sampleMatrices.some((M) => M.length !== n || M.some((row) => row.length !== n)) ||
    !safe(b, 1, 4096) ||
    !safe(r.maxPropagatorPairs, 1, 100000)
  )
    throw new RangeError('Invalid bounded Volterra ODE block system');
  const scope = 'finite-exact-time-dependent-Volterra-Euler-block-projection' as const,
    pairs = ((K + 1) * (K + 2)) / 2;
  if (pairs > r.maxPropagatorPairs)
    return {
      status: 'Volterra-propagator-pair-budget-exhausted' as const,
      scope,
      certificate: null,
    };
  const A = boundedComplexRational(b),
    frac = (v: Fraction) =>
      A.pc({ realNumerator: v.numerator, imaginaryNumerator: '0', denominator: v.denominator }).re,
    eq = (x: GaussianRational, y: GaussianRational) =>
      x.re.n === y.re.n && x.re.d === y.re.d && x.im.n === y.im.n && x.im.d === y.im.d,
    add = (x: readonly GaussianRational[], y: readonly GaussianRational[]) =>
      x.map((z, i) => A.cadd(z, y[i]!)),
    scale = (x: readonly GaussianRational[], a: bigint, c = 1n) => x.map((z) => A.cscale(z, a, c)),
    mv = (M: ReadonlyArray<readonly GaussianRational[]>, v: readonly GaussianRational[]) =>
      M.map((row) => row.reduce((z, x, j) => A.cadd(z, A.cmul(x, v[j]!)), A.zero)),
    mm = (
      M: ReadonlyArray<readonly GaussianRational[]>,
      X: ReadonlyArray<readonly GaussianRational[]>,
    ) =>
      M.map((row) =>
        Array.from({ length: n }, (_, j) =>
          row.reduce((z, x, i) => A.cadd(z, A.cmul(x, X[i]![j]!)), A.zero),
        ),
      ),
    I = Array.from({ length: n }, (_, i) =>
      Array.from({ length: n }, (_, j) => (i === j ? A.one : A.zero)),
    ),
    zero = Array<GaussianRational>(n).fill(A.zero),
    mscale = (M: ReadonlyArray<readonly GaussianRational[]>, a: bigint, c = 1n) =>
      M.map((row) => scale(row, a, c)),
    ser = (M: ReadonlyArray<readonly GaussianRational[]>) => M.map((row) => row.map(A.serialize)),
    frob = (M: ReadonlyArray<readonly GaussianRational[]>) =>
      M.flat().reduce((z, x) => A.add(z, A.norm(x)), A.f(0n)),
    max = (a: SignedRational, c: SignedRational) => (a.n * c.d >= c.n * a.d ? a : c),
    index = (j: number) => j * (D + 1);
  try {
    const h = frac(r.segmentDuration),
      alpha = frac(r.matrixNormUpper),
      delta = A.scale(h, 1n, BigInt(D)),
      product = A.mul(h, alpha),
      M = r.sampleMatrices.map((X) => X.map((row) => row.map(A.pc))),
      u0 = r.initial.map(A.pc),
      norm = A.normV(u0);
    if (h.n <= 0n || alpha.n <= 0n || 2n * product.n > product.d || norm.n !== norm.d)
      throw new RangeError('Require h alpha<=1/2 and normalized initial input');
    const alpha2 = A.mul(alpha, alpha),
      matrixNormCertified = M.every((X) => {
        const x = frob(X);
        return x.n * alpha2.d <= alpha2.n * x.d;
      }),
      E = M.map((X) =>
        X.map((row, i) => row.map((x, j) => A.cadd(I[i]![j]!, A.cscale(x, -delta.n, delta.d)))),
      ),
      history = [u0];
    for (const X of E) history.push(mv(X, history.at(-1)!));
    const Y: GaussianRational[][] = Array.from({ length: blocks }, () => [...zero]),
      sparse: Array<Array<{ column: number; block: GaussianRational[][] }>> = Array.from(
        { length: blocks },
        () => [],
      );
    sparse[0]!.push({ column: 0, block: mscale(I, 1n, BigInt(r.sqrtSegments)) });
    for (let j = 0; j <= T; j++) {
      const x = index(j);
      Y[x] = scale(history[j * D]!, BigInt(r.sqrtSegments));
      if (j === T) break;
      for (let k = 0; k < D; k++) {
        const y = x + 1 + k;
        Y[y] = scale(history[j * D + k]!, BigInt(r.sqrtSegments), BigInt(r.sqrtSamplesPerSegment));
        sparse[y]!.push(
          { column: y, block: I },
          { column: x, block: mscale(I, -1n, BigInt(r.sqrtSamplesPerSegment)) },
        );
        for (let l = 0; l < k; l++)
          sparse[y]!.push({
            column: x + 1 + l,
            block: mscale(M[j * D + l]!, h.n, h.d * BigInt(D)),
          });
      }
      const next = index(j + 1);
      sparse[next]!.push({ column: next, block: I }, { column: x, block: mscale(I, -1n) });
      for (let l = 0; l < D; l++)
        sparse[next]!.push({
          column: x + 1 + l,
          block: mscale(M[j * D + l]!, h.n, h.d * BigInt(r.sqrtSamplesPerSegment)),
        });
    }
    for (const [i, row] of sparse.entries()) {
      const v = row.reduce((z, x) => add(z, mv(x.block, Y[x.column]!)), zero),
        rhs = i === 0 ? u0 : zero;
      if (v.some((x, j) => !eq(x, rhs[j]!))) throw new Error('Volterra block equation invariant');
    }
    let global = A.f(0n),
      terminal = A.f(0n),
      maxState = A.f(0n);
    for (const v of history) maxState = max(maxState, A.normV(v));
    for (let l = 0; l <= K; l++) {
      let P = I;
      global = max(global, frob(P));
      for (let k = l; k < K; k++) {
        P = mm(E[k]!, P);
        global = max(global, frob(P));
      }
      terminal = max(terminal, frob(P));
    }
    const sparseNormalized = sparse.map((row) =>
        row.map((x) => ({ column: x.column, matrix: ser(mscale(x.block, 1n, 4n)) })),
      ),
      serialY = Y.map((v) => v.map(A.serialize)),
      projected = scale(Y[blocks - 1]!, 4n).map(A.serialize);
    return {
      status: 'certified-exact-time-dependent-Volterra-ODE-system' as const,
      scope,
      certificate: {
        modelDigest: createHash('sha256')
          .update(JSON.stringify([r, sparseNormalized, serialY, projected]))
          .digest('hex'),
        scalarSystemDimension: blocks * n,
        blockCount: blocks,
        normalizedSparseBlocks: sparseNormalized,
        historyVariables: serialY,
        discreteTerminal: history[K]!.map(A.serialize),
        projectedLinearSolution: projected,
        declaredMatrixNormUpperCertified: matrixNormCertified,
        globalDiscretePropagatorFrobeniusSquaredUpper: serializeSignedRational(global),
        terminalDiscretePropagatorFrobeniusSquaredUpper: serializeSignedRational(terminal),
        maximumDiscreteStateNormSquared: serializeSignedRational(maxState),
        discreteTerminalNormSquared: serializeSignedRational(A.normV(history[K]!)),
        propagatorPairs: pairs,
        continuousTimeDiscretizationErrorCertified: false as const,
        quantumOracleComplexityMeasured: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return { status: 'Volterra-ODE-integer-budget-exhausted' as const, scope, certificate: null };
    throw e;
  }
}
