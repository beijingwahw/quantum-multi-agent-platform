import {
  boundedComplexRational,
  serializeSignedRational,
  type GaussianRationalInput,
  type SignedRational,
} from './bounded-complex-rational.js';
export interface FinitePassivePhotonNumberObstructionRequest {
  /** Each bit owns a disjoint block of Fock modes; local preparations are
   * deterministic occupations and independent of the other input bits. */
  readonly inputBits: ReadonlyArray<{
    readonly zero: readonly number[];
    readonly one: readonly number[];
  }>;
  readonly fixedAuxiliaryOccupations: readonly number[];
  readonly modeUnitary: ReadonlyArray<readonly GaussianRationalInput[]>;
  readonly readoutMode: number;
  /** Ideal readout is vacuum or one-photon Fock state. */
  readonly targetTruthTable: ReadonlyArray<0 | 1>;
  readonly maxPhotonCutoff: number;
  readonly maxInputWords: number;
  readonly maxIntegerBits: number;
}
/** For independent Fock inputs, output number expectation is an additive
 * function of the bits under any fixed passive unitary. Exact Boolean
 * faces certify resource-independent number-expectation errors. Since
 * number is bounded on the actual total-photon cutoff N, expectation
 * discrepancy implies reduced-state trace distance >= |delta n|/N.
 * This is not a statement about arbitrary nonlinear readout or postselection. */
export function certifyFinitePassivePhotonNumberObstruction(
  input: FinitePassivePhotonNumberObstructionRequest,
) {
  const r = structuredClone(input),
    n = r.inputBits.length,
    m = r.modeUnitary.length,
    b = r.maxIntegerBits,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h,
    scope = 'independent-Fock-input-passive-unitary-number-obstruction' as const;
  if (
    !safe(n, 1, 8) ||
    !safe(m, 1, 32) ||
    !safe(b, 1, 4096) ||
    !safe(r.maxPhotonCutoff, 1, 1024) ||
    !safe(r.maxInputWords, 1, 256) ||
    !safe(r.readoutMode, 0, m - 1) ||
    r.modeUnitary.some((row) => row.length !== m) ||
    r.inputBits.some(
      (x) =>
        x.zero.length < 1 ||
        x.one.length !== x.zero.length ||
        [...x.zero, ...x.one].some((y) => !safe(y, 0, 1024)),
    ) ||
    r.fixedAuxiliaryOccupations.some((y) => !safe(y, 0, 1024)) ||
    r.inputBits.reduce((sum, x) => sum + x.zero.length, r.fixedAuxiliaryOccupations.length) !== m ||
    r.targetTruthTable.length !== 2 ** n ||
    r.targetTruthTable.some((x) => !Object.is(x, 0) && !Object.is(x, 1))
  )
    throw new RangeError('Invalid bounded passive Fock input audit');
  const N = 2 ** n;
  if (N > r.maxInputWords)
    return { status: 'passive-Fock-word-budget-withheld' as const, scope, certificate: null };
  const cutoff = Math.max(
    1,
    r.fixedAuxiliaryOccupations.reduce((s, x) => s + x, 0) +
      r.inputBits.reduce(
        (s, x) =>
          s +
          Math.max(
            x.zero.reduce((a, b) => a + b, 0),
            x.one.reduce((a, b) => a + b, 0),
          ),
        0,
      ),
  );
  if (cutoff > r.maxPhotonCutoff)
    return { status: 'passive-Fock-cutoff-budget-withheld' as const, scope, certificate: null };
  const A = boundedComplexRational(b),
    ser = serializeSignedRational,
    abs = (x: SignedRational) => (x.n < 0n ? A.neg(x) : x),
    cmp = (x: SignedRational, y: SignedRational) => x.n * y.d - y.n * x.d;
  try {
    const S = r.modeUnitary.map((row) => row.map(A.pc));
    for (let i = 0; i < m; i++)
      for (let j = 0; j < m; j++) {
        const x = A.dot(S[i]!, S[j]!);
        if (x.im.n !== 0n || x.re.n !== (i === j ? x.re.d : 0n))
          return { status: 'passive-Fock-unitarity-withheld' as const, scope, certificate: null };
      }
    const weights = S[r.readoutMode]!.map(A.norm),
      rows = [],
      actual: SignedRational[] = [];
    let sum = A.f(0n),
      max = A.f(0n),
      faceLower = A.f(0n);
    for (let k = 0; k < N; k++) {
      const occ = [
          ...r.inputBits.flatMap((x, i) => ((k >> i) & 1 ? x.one : x.zero)),
          ...r.fixedAuxiliaryOccupations,
        ],
        e = occ.reduce((s, x, i) => A.add(s, A.scale(weights[i]!, BigInt(x))), A.f(0n)),
        err = abs(A.sub(e, A.f(BigInt(r.targetTruthTable[k]!)))),
        trace = A.scale(err, 1n, BigInt(cutoff));
      actual.push(e);
      sum = A.add(sum, trace);
      if (cmp(trace, max) > 0n) max = trace;
      rows.push({
        inputWord: k,
        outputPhotonExpectation: ser(e),
        targetPhotonExpectation: r.targetTruthTable[k]!,
        traceDistanceLowerBound: ser(trace),
      });
    }
    const faces = [];
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++)
        for (let k = 0; k < N; k++) {
          if ((k & ((2 ** i) | (2 ** j))) !== 0) continue;
          const a = k,
            b1 = k | (2 ** i),
            b2 = k | (2 ** j),
            z = k | (2 ** i) | (2 ** j),
            defect =
              r.targetTruthTable[a]! +
              r.targetTruthTable[z]! -
              r.targetTruthTable[b1]! -
              r.targetTruthTable[b2]!,
            actualDefect = A.sub(A.add(actual[a]!, actual[z]!), A.add(actual[b1]!, actual[b2]!));
          if (actualDefect.n !== 0n) throw new Error('Passive number additivity invariant');
          const lower = A.f(BigInt(Math.abs(defect)), BigInt(4 * cutoff));
          if (cmp(lower, faceLower) > 0n) faceLower = lower;
          faces.push({
            firstBit: i,
            secondBit: j,
            baseWord: k,
            targetNumberAdditivityDefect: defect,
            meanTraceDistanceLowerBound: ser(lower),
          });
        }
    return {
      status: 'certified-finite-passive-Fock-number-obstruction' as const,
      scope,
      certificate: {
        inputWords: N,
        modeCount: m,
        verifiedTotalPhotonCutoff: cutoff,
        rows,
        faces,
        meanTraceDistanceLowerBound: ser(A.scale(sum, 1n, BigInt(N))),
        worstInputTraceDistanceLowerBound: ser(max),
        networkIndependentWorstFaceMeanTraceDistanceLowerBound: ser(faceLower),
        passiveUnitaryVerified: true as const,
        postselectionUsed: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return { status: 'passive-Fock-integer-budget-exhausted' as const, scope, certificate: null };
    throw e;
  }
}
