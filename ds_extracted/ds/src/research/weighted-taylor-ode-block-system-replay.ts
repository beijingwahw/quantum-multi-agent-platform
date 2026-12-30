import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type GaussianRational,
} from './bounded-complex-rational.js';
import type {
  certifyWeightedTaylorOdeBlockSystem,
  WeightedTaylorOdeBlockSystemRequest,
} from './weighted-taylor-ode-block-system.js';
export type WeightedTaylorOdeBlockSystemReport = ReturnType<
  typeof certifyWeightedTaylorOdeBlockSystem
>;
/** Independent weighted Taylor replay: reconstruct normalized sparse
 * blocks analytically, verify B*(8Y/3)=b row by row, and independently
 * construct the Taylor matrix polynomial to reproduce the terminal
 * state. Check exact rational conservative truncation budget. */
export function verifyWeightedTaylorOdeBlockSystem(
  input: WeightedTaylorOdeBlockSystemRequest,
  claimed: WeightedTaylorOdeBlockSystemReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    n = r.initial.length,
    t = r.steps,
    d = r.order,
    b = r.maxIntegerBits,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(n, 1, 4) ||
    r.normalizedMatrix.length !== n ||
    r.normalizedMatrix.some((x) => x.length !== n) ||
    !safe(t, 7, 64) ||
    !safe(r.sqrtSteps, 1, 8) ||
    r.sqrtSteps ** 2 !== t ||
    !safe(d, 1, 15) ||
    ((d + 1) & d) !== 0 ||
    !safe(b, 1, 4096)
  )
    throw new RangeError('Invalid weighted Taylor replay request');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    A = boundedComplexRational(b),
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    frac = (x: { numerator: string; denominator: string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: '0', denominator: x.denominator }).re,
    eq = (x: GaussianRational, y: GaussianRational) =>
      x.re.n === y.re.n && x.re.d === y.re.d && x.im.n === y.im.n && x.im.d === y.im.d,
    add = (x: readonly GaussianRational[], y: readonly GaussianRational[]) =>
      x.map((z, i) => A.cadd(z, y[i]!)),
    scale = (x: readonly GaussianRational[], a: bigint, c = 1n) => x.map((v) => A.cscale(v, a, c)),
    mv = (M: ReadonlyArray<readonly GaussianRational[]>, v: readonly GaussianRational[]) =>
      M.map((row) => row.reduce((s, x, i) => A.cadd(s, A.cmul(x, v[i]!)), A.zero)),
    mm = (
      M: ReadonlyArray<readonly GaussianRational[]>,
      X: ReadonlyArray<readonly GaussianRational[]>,
    ) => {
      const cols = Array.from({ length: n }, (_, j) =>
        mv(
          M,
          X.map((row) => row[j]!),
        ),
      );
      return Array.from({ length: n }, (_, i) => cols.map((col) => col[i]!));
    },
    ser = (M: ReadonlyArray<readonly GaussianRational[]>) => M.map((row) => row.map(A.serialize)),
    ms = (M: ReadonlyArray<readonly GaussianRational[]>, a: bigint, c = 1n) =>
      M.map((row) => scale(row, a, c)),
    zero = Array<GaussianRational>(n).fill(A.zero),
    I = Array.from({ length: n }, (_, i) =>
      Array.from({ length: n }, (_, j) => (i === j ? A.one : A.zero)),
    ),
    blocks = t * (d + 1) + 1;
  try {
    const h = frac(r.normalizedStep),
      eps = frac(r.epsilon),
      M = r.normalizedMatrix.map((row) => row.map(A.pc)),
      u0 = r.initial.map(A.pc),
      norm = A.normV(u0);
    if (h.n <= 0n || 2n * h.n > h.d || eps.n <= 0n || 4n * eps.n > eps.d || norm.n !== norm.d)
      throw new RangeError('Invalid normalized Taylor replay parameters');
    const normalized = Array.from({ length: blocks }, (_, i) => {
      if (i === 0) return [{ column: 0, matrix: ser(ms(I, 15n, 16n * BigInt(r.sqrtSteps))) }];
      const k = i % (d + 1);
      if (k !== 0) {
        let p2 = 1n;
        while (p2 < BigInt(k)) p2 *= 2n;
        return [
          { column: i, matrix: ser(ms(I, 3n * BigInt(k), 8n * p2)) },
          { column: i - 1, matrix: ser(ms(M, 3n * h.n, 4n * p2 * h.d)) },
        ];
      }
      return [
        { column: i, matrix: ser(ms(I, 3n, 8n)) },
        ...Array.from({ length: d + 1 }, (_, j) => ({
          column: i - d - 1 + j,
          matrix: ser(ms(I, -3n, 8n * (1n << BigInt(j)))),
        })),
      ];
    });
    if (
      JSON.stringify(c.normalizedSparseBlocks) !== JSON.stringify(normalized) ||
      c.historyVariables.length !== blocks ||
      c.historyVariables.some((v) => v.length !== n)
    )
      return mismatch('weighted sparse block identities or variable shapes mismatch');
    const Y = c.historyVariables.map((v) => v.map(A.pc)),
      scaled = Y.map((v) => scale(v, 8n, 3n));
    for (const [i, row] of normalized.entries()) {
      const applied = row.reduce(
          (z, e) =>
            add(
              z,
              mv(
                e.matrix.map((v) => v.map(A.pc)),
                scaled[e.column]!,
              ),
            ),
          zero,
        ),
        wanted = i === 0 ? u0 : zero;
      if (applied.some((x, j) => !eq(x, wanted[j]!)))
        return mismatch('normalized sparse B equation not satisfied');
    }
    let power = I,
      S = I,
      factorial = 1n,
      hNumer = 1n,
      hDenom = 1n;
    for (let k = 1; k <= d; k++) {
      power = mm(power, M);
      factorial *= BigInt(k);
      hNumer *= -h.n;
      hDenom *= h.d;
      const term = ms(power, hNumer, hDenom * factorial);
      S = S.map((row, i) => add(row, term[i]!));
    }
    let direct = u0;
    for (let i = 0; i < t; i++) direct = mv(S, direct);
    const terminal = scale(Y[blocks - 1]!, 5n, 2n * BigInt(r.sqrtSteps)),
      projected = scaled[blocks - 1]!;
    if (terminal.some((x, i) => !eq(x, direct[i]!)))
      return mismatch('independent Taylor polynomial terminal mismatch');
    const frob = M.flat().reduce((z, x) => A.add(z, A.norm(x)), A.f(0n)),
      normOk = frob.n <= frob.d,
      eta = A.f(2n, (1n << BigInt(d + 1)) * factorial * BigInt(d + 1)),
      one = A.f(1n);
    let base = A.add(one, eta),
      exponent = t,
      total = one;
    while (exponent > 0) {
      if (exponent % 2 === 1) total = A.mul(total, base);
      exponent = Math.floor(exponent / 2);
      if (exponent > 0) base = A.mul(base, base);
    }
    const error = A.sub(total, one),
      target = A.scale(eps, 1n, 4n),
      limit = A.f(3n, 1000n),
      cap = target.n * limit.d <= limit.n * target.d ? target : limit,
      satisfied = normOk && error.n * cap.d <= cap.n * error.d,
      projectedSerial = projected.map(A.serialize),
      digest = createHash('sha256')
        .update(JSON.stringify([r, normalized, c.historyVariables, projectedSerial]))
        .digest('hex');
    if (
      JSON.stringify([
        c.modelDigest,
        c.scalarSystemDimension,
        c.blockCount,
        c.terminalTaylorApproximation,
        c.projectedLinearSolution,
        c.normalizedMatrixFrobeniusSquared,
        c.normalizedMatrixNormAtMostOneCertified,
        c.rationalStepRelativeErrorUpper,
        c.rationalAccumulatedRelativeErrorUpper,
        c.truncationBoundSatisfied,
        c.normalizedQuantumTargetErrorCertified,
        c.quantumOracleComplexityMeasured,
      ]) !==
      JSON.stringify([
        digest,
        blocks * n,
        blocks,
        terminal.map(A.serialize),
        projectedSerial,
        serializeSignedRational(frob),
        normOk,
        serializeSignedRational(eta),
        serializeSignedRational(error),
        satisfied,
        false,
        false,
      ])
    )
      return mismatch('weighted Taylor terminal or error-bound ledger mismatch');
    return {
      status: 'verified-exact-weighted-Taylor-ODE-block-system' as const,
      certificate: {
        modelDigest: digest,
        terminalTaylorApproximation: terminal.map(A.serialize),
        truncationBoundSatisfied: satisfied,
        quantumOracleComplexityMeasured: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'weighted-Taylor-replay-integer-budget-exhausted' as const,
        certificate: null,
      };
    throw e;
  }
}
