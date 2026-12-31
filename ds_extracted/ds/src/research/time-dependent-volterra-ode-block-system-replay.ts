import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type GaussianRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import type {
  certifyTimeDependentVolterraOdeBlockSystem,
  TimeDependentVolterraOdeBlockSystemRequest,
} from './time-dependent-volterra-ode-block-system.js';
export type TimeDependentVolterraOdeBlockSystemReport = ReturnType<
  typeof certifyTimeDependentVolterraOdeBlockSystem
>;
/** Independent finite Volterra replay: reconstruct normalized blocks and
 * direct Euler states, verify B*(4Y)=b, and compute all-pairs propagators
 * by backward multiplication from each endpoint rather than forward
 * multiplication from each starting time. */
export function verifyTimeDependentVolterraOdeBlockSystem(
  input: TimeDependentVolterraOdeBlockSystemRequest,
  claimed: TimeDependentVolterraOdeBlockSystemReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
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
    throw new RangeError('Invalid Volterra replay request');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    pairs = ((K + 1) * (K + 2)) / 2;
  if (pairs > r.maxPropagatorPairs)
    return { status: 'Volterra-replay-propagator-budget-exhausted' as const, certificate: null };
  const A = boundedComplexRational(b),
    frac = (v: { numerator: string; denominator: string }) =>
      A.pc({ realNumerator: v.numerator, imaginaryNumerator: '0', denominator: v.denominator }).re,
    eq = (x: GaussianRational, y: GaussianRational) =>
      x.re.n === y.re.n && x.re.d === y.re.d && x.im.n === y.im.n && x.im.d === y.im.d,
    add = (x: readonly GaussianRational[], y: readonly GaussianRational[]) =>
      x.map((z, i) => A.cadd(z, y[i]!)),
    scale = (v: readonly GaussianRational[], a: bigint, d = 1n) => v.map((x) => A.cscale(x, a, d)),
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
      return Array.from({ length: n }, (_, i) => cols.map((x) => x[i]!));
    },
    I = Array.from({ length: n }, (_, i) =>
      Array.from({ length: n }, (_, j) => (i === j ? A.one : A.zero)),
    ),
    zero = Array<GaussianRational>(n).fill(A.zero),
    ms = (M: ReadonlyArray<readonly GaussianRational[]>, a: bigint, d = 1n) =>
      M.map((row) => scale(row, a, d)),
    ser = (M: ReadonlyArray<readonly GaussianRational[]>) => M.map((row) => row.map(A.serialize)),
    frob = (M: ReadonlyArray<readonly GaussianRational[]>) =>
      M.flat().reduce((z, x) => A.add(z, A.norm(x)), A.f(0n)),
    max = (a: SignedRational, c: SignedRational) => (a.n * c.d >= c.n * a.d ? a : c);
  try {
    const h = frac(r.segmentDuration),
      alpha = frac(r.matrixNormUpper),
      delta = A.scale(h, 1n, BigInt(D)),
      prod = A.mul(h, alpha),
      M = r.sampleMatrices.map((X) => X.map((row) => row.map(A.pc))),
      u0 = r.initial.map(A.pc),
      uNorm = A.normV(u0);
    if (h.n <= 0n || alpha.n <= 0n || 2n * prod.n > prod.d || uNorm.n !== uNorm.d)
      throw new RangeError('Invalid normalized Volterra replay parameters');
    const normalized = Array.from({ length: blocks }, (_, i) => {
      if (i === 0) return [{ column: 0, matrix: ser(ms(I, 1n, 4n * BigInt(r.sqrtSegments))) }];
      const pos = i % (D + 1),
        j = Math.floor(i / (D + 1));
      if (pos === 0) {
        const prior = i - D - 1;
        return [
          { column: i, matrix: ser(ms(I, 1n, 4n)) },
          { column: prior, matrix: ser(ms(I, -1n, 4n)) },
          ...Array.from({ length: D }, (_, l) => ({
            column: prior + 1 + l,
            matrix: ser(ms(M[(j - 1) * D + l]!, h.n, 4n * h.d * BigInt(r.sqrtSamplesPerSegment))),
          })),
        ];
      }
      const x = j * (D + 1);
      return [
        { column: i, matrix: ser(ms(I, 1n, 4n)) },
        { column: x, matrix: ser(ms(I, -1n, 4n * BigInt(r.sqrtSamplesPerSegment))) },
        ...Array.from({ length: pos - 1 }, (_, l) => ({
          column: x + 1 + l,
          matrix: ser(ms(M[j * D + l]!, h.n, 4n * h.d * BigInt(D))),
        })),
      ];
    });
    if (
      JSON.stringify(normalized) !== JSON.stringify(c.normalizedSparseBlocks) ||
      c.historyVariables.length !== blocks ||
      c.historyVariables.some((v) => v.length !== n)
    )
      return mismatch('Volterra normalized block layout differs');
    const E = M.map((X) =>
        X.map((row, i) => row.map((v, j) => A.cadd(I[i]![j]!, A.cscale(v, -delta.n, delta.d)))),
      ),
      history = [u0];
    for (let k = 0; k < K; k++) history.push(mv(E[k]!, history[k]!));
    const expected = Array.from({ length: blocks }, (_, i) => {
        const j = Math.floor(i / (D + 1)),
          k = i % (D + 1);
        return k === 0
          ? scale(history[j * D]!, BigInt(r.sqrtSegments))
          : scale(history[j * D + k - 1]!, BigInt(r.sqrtSegments), BigInt(r.sqrtSamplesPerSegment));
      }),
      Y = c.historyVariables.map((v) => v.map(A.pc)),
      scaled = Y.map((v) => scale(v, 4n));
    if (
      JSON.stringify(expected.map((v) => v.map(A.serialize))) !== JSON.stringify(c.historyVariables)
    )
      return mismatch('scaled Euler variable identity differs');
    for (const [i, row] of normalized.entries()) {
      const z = row.reduce(
          (s, x) =>
            add(
              s,
              mv(
                x.matrix.map((v) => v.map(A.pc)),
                scaled[x.column]!,
              ),
            ),
          zero,
        ),
        rhs = i === 0 ? u0 : zero;
      if (z.some((x, j) => !eq(x, rhs[j]!)))
        return mismatch('normalized Volterra block equation mismatch');
    }
    let global = A.f(0n),
      terminal = A.f(0n),
      maxState = A.f(0n);
    for (const v of history) maxState = max(maxState, A.normV(v));
    for (let k = 0; k <= K; k++) {
      let P = I;
      global = max(global, frob(P));
      if (k === K) terminal = max(terminal, frob(P));
      for (let l = k - 1; l >= 0; l--) {
        P = mm(P, E[l]!);
        const v = frob(P);
        global = max(global, v);
        if (k === K) terminal = max(terminal, v);
      }
    }
    const a2 = A.mul(alpha, alpha),
      normCertified = M.every((X) => {
        const v = frob(X);
        return v.n * a2.d <= a2.n * v.d;
      }),
      projected = scaled[blocks - 1]!.map(A.serialize),
      digest = createHash('sha256')
        .update(JSON.stringify([r, normalized, c.historyVariables, projected]))
        .digest('hex');
    if (
      JSON.stringify([
        c.modelDigest,
        c.scalarSystemDimension,
        c.blockCount,
        c.discreteTerminal,
        c.projectedLinearSolution,
        c.declaredMatrixNormUpperCertified,
        c.globalDiscretePropagatorFrobeniusSquaredUpper,
        c.terminalDiscretePropagatorFrobeniusSquaredUpper,
        c.maximumDiscreteStateNormSquared,
        c.discreteTerminalNormSquared,
        c.propagatorPairs,
        c.continuousTimeDiscretizationErrorCertified,
        c.quantumOracleComplexityMeasured,
      ]) !==
      JSON.stringify([
        digest,
        blocks * n,
        blocks,
        history[K]!.map(A.serialize),
        projected,
        normCertified,
        serializeSignedRational(global),
        serializeSignedRational(terminal),
        serializeSignedRational(maxState),
        serializeSignedRational(A.normV(history[K]!)),
        pairs,
        false,
        false,
      ])
    )
      return mismatch('Volterra discrete history or terminal/global norm ledger mismatch');
    return {
      status: 'verified-exact-time-dependent-Volterra-ODE-system' as const,
      certificate: {
        modelDigest: digest,
        discreteTerminal: history[K]!.map(A.serialize),
        globalDiscretePropagatorFrobeniusSquaredUpper: serializeSignedRational(global),
        terminalDiscretePropagatorFrobeniusSquaredUpper: serializeSignedRational(terminal),
        quantumOracleComplexityMeasured: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return { status: 'Volterra-replay-integer-budget-exhausted' as const, certificate: null };
    throw e;
  }
}
