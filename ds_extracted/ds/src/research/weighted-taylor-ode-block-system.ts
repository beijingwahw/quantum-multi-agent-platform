import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type GaussianRational,
  type GaussianRationalInput,
  type SignedRational,
} from './bounded-complex-rational.js';
type Fraction = { readonly numerator: string; readonly denominator: string };
export interface WeightedTaylorOdeBlockSystemRequest {
  readonly normalizedMatrix: ReadonlyArray<readonly GaussianRationalInput[]>;
  readonly initial: readonly GaussianRationalInput[];
  readonly steps: number;
  readonly sqrtSteps: number;
  readonly order: number;
  readonly normalizedStep: Fraction;
  readonly epsilon: Fraction;
  readonly maxIntegerBits: number;
}
/** Sparse exact realization of arXiv:2612.45795 Eqs. (43),(45)-(47)
 * for perfect-square segment counts. Construct scaled Taylor variables
 * and the normalized block system, verify exact recurrence and terminal
 * projection. A rational conservative truncation bound is separate from
 * the block-encoding/query model. */
export function certifyWeightedTaylorOdeBlockSystem(input: WeightedTaylorOdeBlockSystemRequest) {
  const r = structuredClone(input),
    n = r.initial.length,
    tau = r.steps,
    d = r.order,
    b = r.maxIntegerBits,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(n, 1, 4) ||
    r.normalizedMatrix.length !== n ||
    r.normalizedMatrix.some((x) => x.length !== n) ||
    !safe(tau, 7, 64) ||
    !safe(r.sqrtSteps, 1, 8) ||
    r.sqrtSteps ** 2 !== tau ||
    !safe(d, 1, 15) ||
    ((d + 1) & d) !== 0 ||
    !safe(b, 1, 4096)
  )
    throw new RangeError('Invalid bounded weighted Taylor system');
  const scope = 'exact-sparse-weighted-Taylor-ODE-projected-block-system' as const,
    A = boundedComplexRational(b),
    frac = (r: Fraction) =>
      A.pc({ realNumerator: r.numerator, imaginaryNumerator: '0', denominator: r.denominator }).re,
    eq = (x: GaussianRational, y: GaussianRational) =>
      x.re.n === y.re.n && x.re.d === y.re.d && x.im.n === y.im.n && x.im.d === y.im.d,
    mv = (M: ReadonlyArray<readonly GaussianRational[]>, v: readonly GaussianRational[]) =>
      M.map((row) => row.reduce((z, x, j) => A.cadd(z, A.cmul(x, v[j]!)), A.zero)),
    scale = (v: readonly GaussianRational[], a: bigint, c = 1n) => v.map((x) => A.cscale(x, a, c)),
    add = (v: readonly GaussianRational[], w: readonly GaussianRational[]) =>
      v.map((x, i) => A.cadd(x, w[i]!)),
    zero = Array<GaussianRational>(n).fill(A.zero),
    I = Array.from({ length: n }, (_, i) =>
      Array.from({ length: n }, (_, j) => (i === j ? A.one : A.zero)),
    ),
    mscale = (M: ReadonlyArray<readonly GaussianRational[]>, a: bigint, c = 1n) =>
      M.map((row) => scale(row, a, c)),
    ser = (M: ReadonlyArray<readonly GaussianRational[]>) => M.map((row) => row.map(A.serialize)),
    sub = (v: readonly GaussianRational[], w: readonly GaussianRational[]) => add(v, scale(w, -1n)),
    ceilPower2 = (k: number) => 2 ** Math.ceil(Math.log2(k)),
    blocks = tau * (d + 1) + 1,
    idx = (j: number, k: number) => j * (d + 1) + k;
  try {
    const h = frac(r.normalizedStep),
      eps = frac(r.epsilon),
      M = r.normalizedMatrix.map((row) => row.map(A.pc)),
      u0 = r.initial.map(A.pc);
    if (
      h.n <= 0n ||
      2n * h.n > h.d ||
      eps.n <= 0n ||
      4n * eps.n > eps.d ||
      A.normV(u0).n !== A.normV(u0).d
    )
      throw new RangeError('Require normalized initial state, 0<h<=1/2, 0<epsilon<=1/4');
    const Y: GaussianRational[][] = Array.from({ length: blocks }, () => [...zero]),
      sparse: Array<Array<{ column: number; block: GaussianRational[][] }>> = Array.from(
        { length: blocks },
        () => [],
      );
    Y[0] = scale(u0, 2n * BigInt(r.sqrtSteps), 5n);
    sparse[0]!.push({ column: 0, block: mscale(I, 5n, 2n * BigInt(r.sqrtSteps)) });
    for (let j = 0; j < tau; j++) {
      for (let k = 1; k <= d; k++) {
        const at = idx(j, k),
          power = BigInt(ceilPower2(k));
        Y[at] = scale(mv(M, Y[at - 1]!), -2n * h.n, BigInt(k) * h.d);
        sparse[at]!.push(
          { column: at, block: mscale(I, BigInt(k), power) },
          { column: at - 1, block: mscale(M, 2n * h.n, power * h.d) },
        );
      }
      const next = idx(j + 1, 0);
      Y[next] = Array.from({ length: d + 1 }, (_, k) =>
        scale(Y[idx(j, k)]!, 1n, 1n << BigInt(k)),
      ).reduce((z, x) => add(z, x), zero);
      sparse[next]!.push({ column: next, block: I });
      for (let k = 0; k <= d; k++)
        sparse[next]!.push({ column: idx(j, k), block: mscale(I, -1n, 1n << BigInt(k)) });
    }
    for (const [i, row] of sparse.entries()) {
      const applied = row.reduce((sum, x) => add(sum, mv(x.block, Y[x.column]!)), zero),
        wanted = i === 0 ? u0 : zero;
      if (applied.some((v, j) => !eq(v, wanted[j]!)))
        throw new Error('Weighted Taylor sparse equation invariant');
    }
    // Independent direct Taylor recurrence on unscaled variables.
    let direct = u0;
    for (let j = 0; j < tau; j++) {
      let term = direct,
        sum = direct;
      for (let k = 1; k <= d; k++) {
        term = scale(mv(M, term), -h.n, BigInt(k) * h.d);
        sum = add(sum, term);
      }
      direct = sum;
    }
    const terminal = scale(Y[blocks - 1]!, 5n, 2n * BigInt(r.sqrtSteps)),
      projected = scale(Y[blocks - 1]!, 8n, 3n);
    if (sub(terminal, direct).some((x) => x.re.n !== 0n || x.im.n !== 0n))
      throw new Error('Weighted Taylor terminal mismatch');
    const frob = M.flat().reduce((z, x) => A.add(z, A.norm(x)), A.f(0n)),
      contractiveNormBound = frob.n <= frob.d,
      eta = A.f(
        2n,
        (1n << BigInt(d + 1)) *
          Array.from({ length: d + 1 }, (_, i) => BigInt(i + 1)).reduce((z, x) => z * x, 1n),
      ),
      one = A.f(1n),
      factor = A.add(one, eta);
    let global: SignedRational = one;
    for (let j = 0; j < tau; j++) global = A.mul(global, factor);
    const error = A.sub(global, one),
      quarter = A.scale(eps, 1n, 4n),
      limit = A.f(3n, 1000n),
      target = quarter.n * limit.d <= limit.n * quarter.d ? quarter : limit,
      truncationBoundSatisfied = contractiveNormBound && error.n * target.d <= target.n * error.d,
      sparseNormalized = sparse.map((row) =>
        row.map((x) => ({ column: x.column, matrix: ser(mscale(x.block, 3n, 8n)) })),
      ),
      serialY = Y.map((v) => v.map(A.serialize)),
      serialProjected = projected.map(A.serialize);
    return {
      status: 'certified-exact-weighted-Taylor-ODE-block-system' as const,
      scope,
      certificate: {
        modelDigest: createHash('sha256')
          .update(JSON.stringify([r, sparseNormalized, serialY, serialProjected]))
          .digest('hex'),
        scalarSystemDimension: blocks * n,
        blockCount: blocks,
        normalizedSparseBlocks: sparseNormalized,
        historyVariables: serialY,
        terminalTaylorApproximation: terminal.map(A.serialize),
        projectedLinearSolution: serialProjected,
        normalizedMatrixFrobeniusSquared: serializeSignedRational(frob),
        normalizedMatrixNormAtMostOneCertified: contractiveNormBound,
        rationalStepRelativeErrorUpper: serializeSignedRational(eta),
        rationalAccumulatedRelativeErrorUpper: serializeSignedRational(error),
        truncationBoundSatisfied,
        normalizedQuantumTargetErrorCertified: false as const,
        quantumOracleComplexityMeasured: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'weighted-Taylor-integer-budget-exhausted' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
