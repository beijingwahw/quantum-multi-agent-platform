import {
  boundedComplexRational,
  serializeSignedRational,
  type GaussianRationalInput,
  type SignedRational,
} from './bounded-complex-rational.js';
export type FinitePhotonNumberDistribution = ReadonlyArray<{
  readonly photons: number;
  readonly probability: {
    readonly numerator: number | string;
    readonly denominator: number | string;
  };
}>;
export interface FinitePassiveNumberCumulantObstructionRequest {
  /** Each selected local state is a product of number-diagonal modes. */
  readonly inputBits: ReadonlyArray<{
    readonly zero: readonly FinitePhotonNumberDistribution[];
    readonly one: readonly FinitePhotonNumberDistribution[];
  }>;
  readonly fixedAuxiliary: readonly FinitePhotonNumberDistribution[];
  readonly modeUnitary: ReadonlyArray<readonly GaussianRationalInput[]>;
  readonly readoutMode: number;
  readonly targetZero: FinitePhotonNumberDistribution;
  readonly targetOne: FinitePhotonNumberDistribution;
  readonly targetTruthTable: ReadonlyArray<0 | 1>;
  readonly maxPhotonCutoff: number;
  readonly maxInputWords: number;
  readonly maxIntegerBits: number;
}
/** Exact number-sector fourth cumulant K=E[n(n-1)]-2E[n]^2 for
 * independent number-diagonal input modes. Passive output K transforms
 * additively under |S_jk|^4. Use the finite photon cutoff to transfer
 * number and factorial-moment discrepancies into trace-distance bounds.
 * Target states need only have the specified number distributions. */
export function certifyFinitePassiveNumberCumulantObstruction(
  input: FinitePassiveNumberCumulantObstructionRequest,
) {
  const r = structuredClone(input),
    n = r.inputBits.length,
    m = r.modeUnitary.length,
    b = r.maxIntegerBits,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h,
    scope = 'finite-independent-number-input-passive-fourth-cumulant-obstruction' as const;
  const raw = [
    ...r.inputBits.flatMap((x) => [...x.zero, ...x.one]),
    ...r.fixedAuxiliary,
    r.targetZero,
    r.targetOne,
  ];
  if (
    !safe(n, 1, 8) ||
    !safe(m, 1, 32) ||
    !safe(b, 1, 4096) ||
    !safe(r.maxPhotonCutoff, 2, 1024) ||
    !safe(r.maxInputWords, 1, 256) ||
    !safe(r.readoutMode, 0, m - 1) ||
    r.modeUnitary.some((row) => row.length !== m) ||
    r.inputBits.some((x) => x.zero.length < 1 || x.one.length !== x.zero.length) ||
    r.inputBits.reduce((s, x) => s + x.zero.length, r.fixedAuxiliary.length) !== m ||
    raw.some(
      (x) =>
        x.length < 1 ||
        x.length > 64 ||
        new Set(x.map((y) => y.photons)).size !== x.length ||
        x.some((y) => !safe(y.photons, 0, 1024)),
    ) ||
    r.targetTruthTable.length !== 2 ** n ||
    r.targetTruthTable.some((x) => !Object.is(x, 0) && !Object.is(x, 1))
  )
    throw new RangeError('Invalid bounded passive number cumulant audit');
  const N = 2 ** n;
  if (N > r.maxInputWords)
    return { status: 'passive-cumulant-word-budget-withheld' as const, scope, certificate: null };
  const A = boundedComplexRational(b),
    f = (x: { numerator: number | string; denominator: number | string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    one = A.f(1n),
    ser = serializeSignedRational,
    abs = (x: SignedRational) => (x.n < 0n ? A.neg(x) : x),
    cmp = (x: SignedRational, y: SignedRational) => x.n * y.d - y.n * x.d,
    K = (mean: SignedRational, fac: SignedRational) => A.sub(fac, A.scale(A.mul(mean, mean), 2n));
  try {
    const moment = (x: FinitePhotonNumberDistribution) => {
      let mass = A.f(0n),
        mean = A.f(0n),
        factorial = A.f(0n),
        support = 0;
      for (const row of x) {
        const p = f(row.probability);
        if (p.n < 0n || p.n > p.d) throw new RangeError('Invalid photon probability');
        mass = A.add(mass, p);
        mean = A.add(mean, A.scale(p, BigInt(row.photons)));
        factorial = A.add(factorial, A.scale(p, BigInt(row.photons * (row.photons - 1))));
        if (p.n > 0n) support = Math.max(support, row.photons);
      }
      if (cmp(mass, one) !== 0n) throw new RangeError('Photon distribution not normalized');
      return { mean, factorial, k: K(mean, factorial), support };
    };
    const bits = r.inputBits.map((x) => ({ zero: x.zero.map(moment), one: x.one.map(moment) })),
      aux = r.fixedAuxiliary.map(moment),
      target = [moment(r.targetZero), moment(r.targetOne)] as const,
      cutoff = Math.max(
        2,
        target[0].support,
        target[1].support,
        aux.reduce((s, x) => s + x.support, 0) +
          bits.reduce(
            (s, x) =>
              s +
              Math.max(
                x.zero.reduce((a, z) => a + z.support, 0),
                x.one.reduce((a, z) => a + z.support, 0),
              ),
            0,
          ),
      );
    if (cutoff > r.maxPhotonCutoff)
      return {
        status: 'passive-cumulant-cutoff-budget-withheld' as const,
        scope,
        certificate: null,
      };
    const S = r.modeUnitary.map((row) => row.map(A.pc));
    for (let i = 0; i < m; i++)
      for (let j = 0; j < m; j++) {
        const z = A.dot(S[i]!, S[j]!);
        if (z.im.n !== 0n || z.re.n !== (i === j ? z.re.d : 0n))
          return {
            status: 'passive-cumulant-unitarity-withheld' as const,
            scope,
            certificate: null,
          };
      }
    const weights = S[r.readoutMode]!.map(A.norm),
      rows = [],
      actualK: SignedRational[] = [];
    const uniformMeans =
        cmp(target[0].mean, target[1].mean) === 0n &&
        [...bits.flatMap((x) => [...x.zero, ...x.one]), ...aux].every(
          (x) => cmp(x.mean, target[0].mean) === 0n,
        ),
      generalLipschitz = BigInt(5 * cutoff * cutoff - cutoff),
      factorialRange = BigInt(cutoff * (cutoff - 1)),
      faceLipschitz = uniformMeans ? factorialRange : generalLipschitz;
    let max = A.f(0n),
      sum = A.f(0n),
      faceMax = A.f(0n);
    for (let word = 0; word < N; word++) {
      const prepared = [...bits.flatMap((x, i) => ((word >> i) & 1 ? x.one : x.zero)), ...aux],
        mean = prepared.reduce((s, x, i) => A.add(s, A.mul(weights[i]!, x.mean)), A.f(0n)),
        k = prepared.reduce(
          (s, x, i) => A.add(s, A.mul(A.mul(weights[i]!, weights[i]!), x.k)),
          A.f(0n),
        ),
        fac = A.add(k, A.scale(A.mul(mean, mean), 2n)),
        t = target[r.targetTruthTable[word]!],
        muBound = A.scale(abs(A.sub(mean, t.mean)), 1n, BigInt(cutoff)),
        facBound = A.scale(abs(A.sub(fac, t.factorial)), 1n, factorialRange),
        cumulantBound = A.scale(abs(A.sub(k, t.k)), 1n, generalLipschitz);
      const bound = [muBound, facBound, cumulantBound].reduce((x, y) => (cmp(x, y) >= 0n ? x : y));
      actualK.push(k);
      sum = A.add(sum, bound);
      if (cmp(bound, max) > 0n) max = bound;
      rows.push({
        inputWord: word,
        numberExpectation: ser(mean),
        factorialSecondMoment: ser(fac),
        fourthNumberCumulant: ser(k),
        traceDistanceLowerBound: ser(bound),
      });
    }
    const faces = [];
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++)
        for (let w = 0; w < N; w++) {
          if (w & ((2 ** i) | (2 ** j))) continue;
          const indices = [w, w | (2 ** i), w | (2 ** j), w | (2 ** i) | (2 ** j)],
            signs = [1n, -1n, -1n, 1n],
            delta = indices.reduce(
              (s, k, f) => A.add(s, A.scale(target[r.targetTruthTable[k]!].k, signs[f]!)),
              A.f(0n),
            ),
            actual = indices.reduce(
              (s, k, f) => A.add(s, A.scale(actualK[k]!, signs[f]!)),
              A.f(0n),
            );
          if (actual.n !== 0n) throw new Error('Fourth number cumulant additivity invariant');
          const lower = A.scale(abs(delta), 1n, 4n * faceLipschitz);
          if (cmp(lower, faceMax) > 0n) faceMax = lower;
          faces.push({
            firstBit: i,
            secondBit: j,
            baseWord: w,
            targetCumulantDefect: ser(delta),
            meanTraceDistanceLowerBound: ser(lower),
          });
        }
    return {
      status: 'certified-finite-passive-fourth-number-cumulant-obstruction' as const,
      scope,
      certificate: {
        verifiedTotalPhotonCutoff: cutoff,
        targetMoments: target.map((x) => ({
          mean: ser(x.mean),
          factorialSecondMoment: ser(x.factorial),
          fourthNumberCumulant: ser(x.k),
        })),
        allModeMeansEqualTarget: uniformMeans,
        rows,
        faces,
        meanTraceDistanceLowerBound: ser(A.scale(sum, 1n, BigInt(N))),
        worstInputTraceDistanceLowerBound: ser(max),
        networkIndependentWorstFaceMeanTraceDistanceLowerBound: ser(faceMax),
        passiveUnitaryVerified: true as const,
        hardwareExecuted: false as const,
        postselectionUsed: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'passive-cumulant-integer-budget-exhausted' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
