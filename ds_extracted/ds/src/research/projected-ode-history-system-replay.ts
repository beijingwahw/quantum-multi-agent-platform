import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type GaussianRational,
} from './bounded-complex-rational.js';
import { verifyProjectedLinearResidualCorrection } from './projected-linear-residual-correction-replay.js';
import type {
  certifyProjectedOdeHistorySystem,
  ProjectedOdeHistorySystemRequest,
} from './projected-ode-history-system.js';
export type ProjectedOdeHistorySystemReport = ReturnType<typeof certifyProjectedOdeHistorySystem>;
/** Independent projected history replay: reconstruct the block linear
 * system and direct discrete history, recompute each ordered terminal
 * propagator from its own start index rather than backward reuse, and
 * verify the original residual witness and norm ledger. */
export function verifyProjectedOdeHistorySystem(
  input: ProjectedOdeHistorySystemRequest,
  claimed: ProjectedOdeHistorySystemReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    d = r.initial.length,
    T = r.transitionMatrices.length,
    b = r.maxIntegerBits,
    N = d * (T + 1),
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(d, 1, 8) ||
    !safe(T, 1, 15) ||
    !safe(N, 2, 16) ||
    !safe(b, 1, 4096) ||
    r.transitionMatrices.some((M) => M.length !== d || M.some((x) => x.length !== d))
  )
    throw new RangeError('Invalid projected ODE replay request');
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
    mv = (M: ReadonlyArray<readonly GaussianRational[]>, v: readonly GaussianRational[]) =>
      Array.from({ length: d }, (_, i) =>
        v.reduce((z, x, j) => A.cadd(z, A.cmul(M[i]![j]!, x)), A.zero),
      ),
    I = Array.from({ length: d }, (_, i) =>
      Array.from({ length: d }, (_, j) => (i === j ? A.one : A.zero)),
    ),
    mm = (
      M: ReadonlyArray<readonly GaussianRational[]>,
      X: ReadonlyArray<readonly GaussianRational[]>,
    ) => {
      const cols = Array.from({ length: d }, (_, j) =>
        mv(
          M,
          X.map((row) => row[j]!),
        ),
      );
      return Array.from({ length: d }, (_, i) => cols.map((col) => col[i]!));
    },
    ser = (M: ReadonlyArray<readonly GaussianRational[]>) => M.map((row) => row.map(A.serialize));
  try {
    const s = frac(r.initialScale);
    if (s.n <= 0n) throw new RangeError('Nonpositive initial history scale');
    const U = r.transitionMatrices.map((M) => M.map((row) => row.map(A.pc))),
      initial = r.initial.map(A.pc),
      history = [initial];
    for (let t = 0; t < T; t++) history.push(mv(U[t]!, history[t]!));
    const B = Array.from({ length: N }, (_, i) =>
        Array.from({ length: N }, (_, j) => {
          const row = Math.floor(i / d),
            col = Math.floor(j / d);
          if (i === j) return A.one;
          if (row === col + 1) return A.cscale(U[col]![i % d]![j % d]!, -1n);
          return A.zero;
        }),
      ),
      P = Array.from({ length: N }, (_, i) =>
        Array.from({ length: N }, (_, j) => (i === j && Math.floor(i / d) === T ? A.one : A.zero)),
      ),
      rhs = Array.from({ length: N }, (_, i) => (i < d ? A.cscale(initial[i]!, s.n, s.d) : A.zero)),
      req = {
        matrix: ser(B),
        projector: ser(P),
        rhs: rhs.map(A.serialize),
        coarseVector: history.flat().map(A.serialize),
        amplification: r.terminalAmplification,
        coarseScale: { numerator: '1', denominator: '1' },
        maxIntegerBits: b,
      };
    if (JSON.stringify(c.projectedRequest) !== JSON.stringify(req))
      return mismatch('projected history linear system differs');
    const v = verifyProjectedLinearResidualCorrection(req, c.projectedProof);
    if (!v.certificate)
      return { status: 'projected-ODE-residual-replay-withheld' as const, certificate: null };
    const blocks = Array.from({ length: T + 1 }, (_, start) => {
        let result = I;
        for (let j = start; j < T; j++) result = mm(U[j]!, result);
        return result;
      }),
      norm = A.normV(history.flat()),
      terminalNorm = A.normV(history[T]!),
      frob = blocks.flat(2).reduce((z, x) => A.add(z, A.norm(x)), A.f(0n)),
      digest = createHash('sha256')
        .update(JSON.stringify([r, v.certificate.modelDigest, blocks.map(ser)]))
        .digest('hex');
    if (
      JSON.stringify([
        c.modelDigest,
        c.steps,
        c.systemDimension,
        c.history,
        c.terminal,
        c.historyNormSquared,
        c.terminalNormSquared,
        c.terminalInverseBlockRow,
        c.terminalInverseFrobeniusNormSquared,
        c.discretizationErrorCertified,
        c.quantumOracleComplexityMeasured,
      ]) !==
      JSON.stringify([
        digest,
        T,
        N,
        history.map((x) => x.map(A.serialize)),
        history[T]!.map(A.serialize),
        serializeSignedRational(norm),
        serializeSignedRational(terminalNorm),
        blocks.map(ser),
        serializeSignedRational(frob),
        false,
        false,
      ])
    )
      return mismatch('temporal products, terminal state or norm ledger differs');
    return {
      status: 'verified-exact-projected-ODE-history-system' as const,
      certificate: {
        modelDigest: digest,
        terminal: history[T]!.map(A.serialize),
        terminalNormSquared: serializeSignedRational(terminalNorm),
        discretizationErrorCertified: false as const,
        quantumOracleComplexityMeasured: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'projected-ODE-replay-integer-budget-exhausted' as const,
        certificate: null,
      };
    throw e;
  }
}
