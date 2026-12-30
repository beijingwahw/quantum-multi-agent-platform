import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type GaussianRational,
  type GaussianRationalInput,
} from './bounded-complex-rational.js';
import { certifyProjectedLinearResidualCorrection } from './projected-linear-residual-correction.js';
type Fraction = { readonly numerator: string; readonly denominator: string };
export interface ProjectedOdeHistorySystemRequest {
  readonly transitionMatrices: ReadonlyArray<ReadonlyArray<readonly GaussianRationalInput[]>>;
  readonly initial: readonly GaussianRationalInput[];
  readonly initialScale: Fraction;
  readonly terminalAmplification: Fraction;
  readonly maxIntegerBits: number;
}
/** Finite exact history-system reduction motivated by arXiv:2612.45795
 * §§4–5. Encode a declared discrete (possibly noncommuting) propagator
 * sequence as a block bidiagonal linear system and select terminal block.
 * The transitions are supplied, not a claim about ODE discretization. */
export function certifyProjectedOdeHistorySystem(input: ProjectedOdeHistorySystemRequest) {
  const r = structuredClone(input),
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
    r.transitionMatrices.some((M) => M.length !== d || M.some((row) => row.length !== d))
  )
    throw new RangeError('Invalid bounded projected ODE history request');
  const scope = 'exact-finite-discrete-ODE-history-terminal-projection' as const,
    A = boundedComplexRational(b),
    frac = (x: Fraction) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: '0', denominator: x.denominator }).re,
    eq = (x: GaussianRational, y: GaussianRational) =>
      x.re.n === y.re.n && x.re.d === y.re.d && x.im.n === y.im.n && x.im.d === y.im.d,
    mv = (M: ReadonlyArray<readonly GaussianRational[]>, v: readonly GaussianRational[]) =>
      M.map((row) => row.reduce((s, x, i) => A.cadd(s, A.cmul(x, v[i]!)), A.zero)),
    I = Array.from({ length: d }, (_, i) =>
      Array.from({ length: d }, (_, j) => (i === j ? A.one : A.zero)),
    ),
    mul = (
      M: ReadonlyArray<readonly GaussianRational[]>,
      X: ReadonlyArray<readonly GaussianRational[]>,
    ) =>
      M.map((row) =>
        Array.from({ length: d }, (_, j) =>
          row.reduce((s, x, i) => A.cadd(s, A.cmul(x, X[i]![j]!)), A.zero),
        ),
      ),
    ser = (M: ReadonlyArray<readonly GaussianRational[]>) => M.map((row) => row.map(A.serialize));
  try {
    const s = frac(r.initialScale);
    if (s.n <= 0n) throw new RangeError('Initial history scale must be positive');
    const U = r.transitionMatrices.map((M) => M.map((row) => row.map(A.pc))),
      initial = r.initial.map(A.pc),
      history = [initial];
    for (const M of U) history.push(mv(M, history.at(-1)!));
    const B = Array.from({ length: N }, (_, i) =>
        Array.from({ length: N }, (_, j) => (i === j ? A.one : A.zero)),
      ),
      P = Array.from({ length: N }, (_, i) =>
        Array.from({ length: N }, (_, j) => (i === j && i >= T * d ? A.one : A.zero)),
      );
    for (const [t, M] of U.entries())
      for (let i = 0; i < d; i++)
        for (let j = 0; j < d; j++) B[(t + 1) * d + i]![t * d + j] = A.cscale(M[i]![j]!, -1n);
    const rhs = Array.from({ length: N }, (_, i) =>
      i < d ? A.cscale(initial[i]!, s.n, s.d) : A.zero,
    );
    // Use an intentionally coarse vector: unscaled direct history, while RHS is
    // scaled and the target amplified. Correction must still recover terminal.
    const request = {
        matrix: ser(B),
        projector: ser(P),
        rhs: rhs.map(A.serialize),
        coarseVector: history.flat().map(A.serialize),
        amplification: r.terminalAmplification,
        coarseScale: { numerator: '1', denominator: '1' },
        maxIntegerBits: b,
      },
      projected = certifyProjectedLinearResidualCorrection(request);
    if (!projected.certificate)
      return { status: 'projected-ODE-terminal-proof-withheld' as const, scope, certificate: null };
    const expected = history.flat().map((x) => A.cscale(x, s.n, s.d)),
      actual = projected.certificate.originalSolution.map(A.pc);
    if (expected.some((x, i) => !eq(x, actual[i]!)))
      throw new Error('History solution does not equal direct propagation');
    // Last block row of B^{-1}: ordered products U_(T-1)...U_j, j=0..T.
    const terminalBlocks: GaussianRational[][][] = [I];
    for (let j = T - 1; j >= 0; j--) terminalBlocks.unshift(mul(terminalBlocks[0]!, U[j]!));
    const inverse = projected.certificate.inverse.map((row) => row.map(A.pc));
    for (let j = 0; j <= T; j++)
      for (let i = 0; i < d; i++)
        for (let k = 0; k < d; k++)
          if (!eq(terminalBlocks[j]![i]![k]!, inverse[T * d + i]![j * d + k]!))
            throw new Error('Terminal propagator block order mismatch');
    const terminalNorm = A.normV(history[T]!),
      historyNorm = A.normV(history.flat()),
      lastRowFrob = terminalBlocks.flat(2).reduce((z, x) => A.add(z, A.norm(x)), A.f(0n));
    return {
      status: 'certified-exact-projected-ODE-history-system' as const,
      scope,
      certificate: {
        modelDigest: createHash('sha256')
          .update(JSON.stringify([r, projected.certificate.modelDigest, terminalBlocks.map(ser)]))
          .digest('hex'),
        steps: T,
        systemDimension: N,
        history: history.map((v) => v.map(A.serialize)),
        terminal: history[T]!.map(A.serialize),
        historyNormSquared: serializeSignedRational(historyNorm),
        terminalNormSquared: serializeSignedRational(terminalNorm),
        terminalInverseBlockRow: terminalBlocks.map(ser),
        terminalInverseFrobeniusNormSquared: serializeSignedRational(lastRowFrob),
        projectedRequest: request,
        projectedProof: projected,
        discretizationErrorCertified: false as const,
        quantumOracleComplexityMeasured: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'projected-ODE-integer-budget-exhausted' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
