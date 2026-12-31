import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import type {
  FinitePhotonNumberDistribution,
  FinitePassiveNumberCumulantObstructionRequest,
  certifyFinitePassiveNumberCumulantObstruction,
} from './finite-passive-number-cumulant-obstruction.js';
export type FinitePassiveNumberCumulantObstructionReport = ReturnType<
  typeof certifyFinitePassiveNumberCumulantObstruction
>;
/** Independent quantum number-moment replay. Expand each output factorial
 * moment into same-mode factorial and pairwise product mean terms; derive
 * the fourth cumulant afterward. Enumerate total photon supports and
 * verify every word and Boolean face trace-distance bound. */
export function verifyFinitePassiveNumberCumulantObstruction(
  input: FinitePassiveNumberCumulantObstructionRequest,
  claimed: FinitePassiveNumberCumulantObstructionReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    n = r.inputBits.length,
    m = r.modeUnitary.length,
    b = r.maxIntegerBits,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h,
    raw = [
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
    throw new RangeError('Invalid bounded passive number cumulant replay');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    N = 2 ** n,
    A = boundedComplexRational(b),
    ser = serializeSignedRational,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    f = (x: { numerator: number | string; denominator: number | string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    cmp = (x: SignedRational, y: SignedRational) => x.n * y.d - y.n * x.d,
    abs = (x: SignedRational) => A.f(x.n < 0n ? -x.n : x.n, x.d);
  if (N > r.maxInputWords || c.rows.length !== N)
    return mismatch('complete word population differs');
  try {
    const moment = (dist: FinitePhotonNumberDistribution) => {
      let probability = A.f(0n),
        mean = A.f(0n),
        square = A.f(0n),
        support = 0;
      for (const row of dist) {
        const p = f(row.probability);
        if (p.n < 0n || p.n > p.d) throw new RangeError('Invalid photon probability');
        probability = A.add(probability, p);
        mean = A.add(mean, A.scale(p, BigInt(row.photons)));
        square = A.add(square, A.scale(p, BigInt(row.photons ** 2)));
        if (p.n > 0n) support = Math.max(support, row.photons);
      }
      if (probability.n !== probability.d)
        throw new RangeError('Photon distribution not normalized');
      const factorial = A.sub(square, mean);
      return { mean, factorial, k: A.sub(factorial, A.scale(A.mul(mean, mean), 2n)), support };
    };
    const bits = r.inputBits.map((x) => ({ zero: x.zero.map(moment), one: x.one.map(moment) })),
      aux = r.fixedAuxiliary.map(moment),
      target = [moment(r.targetZero), moment(r.targetOne)] as const,
      words = Array.from({ length: N }, (_, w) => [
        ...bits.flatMap((x, i) => ((w >> i) & 1 ? x.one : x.zero)),
        ...aux,
      ]),
      cutoff = Math.max(
        2,
        ...target.map((x) => x.support),
        ...words.map((x) => x.reduce((s, y) => s + y.support, 0)),
      );
    if (cutoff > r.maxPhotonCutoff || c.verifiedTotalPhotonCutoff !== cutoff)
      return mismatch('enumerated total photon cutoff differs');
    const S = r.modeUnitary.map((row) => row.map(A.pc)),
      cols = Array.from({ length: m }, (_, j) => S.map((row) => row[j]!));
    for (let i = 0; i < m; i++)
      for (let j = 0; j < m; j++) {
        const z = A.dot(cols[i]!, cols[j]!);
        if (z.im.n !== 0n || z.re.n !== (i === j ? z.re.d : 0n))
          return mismatch('mode matrix not unitary');
      }
    const weights = cols.map((col) => A.norm(col[r.readoutMode]!)),
      uniformMeans =
        cmp(target[0].mean, target[1].mean) === 0n &&
        words.every((row) => row.every((x) => cmp(x.mean, target[0].mean) === 0n)),
      factorialRange = BigInt(cutoff * (cutoff - 1)),
      general = BigInt(5 * cutoff * cutoff - cutoff),
      faceRange = uniformMeans ? factorialRange : general;
    let sum = A.f(0n),
      max = A.f(0n),
      faceMax = A.f(0n);
    const ks: SignedRational[] = [];
    for (const [w, row] of words.entries()) {
      const localMeans = row.map((x, i) => A.mul(weights[i]!, x.mean)),
        mu = localMeans.reduce(A.add, A.f(0n));
      let fac = row.reduce(
        (s, x, i) => A.add(s, A.mul(A.mul(weights[i]!, weights[i]!), x.factorial)),
        A.f(0n),
      );
      for (let i = 0; i < m; i++)
        for (let j = i + 1; j < m; j++)
          fac = A.add(fac, A.scale(A.mul(localMeans[i]!, localMeans[j]!), 4n));
      const k = A.sub(fac, A.scale(A.mul(mu, mu), 2n)),
        t = target[r.targetTruthTable[w]!],
        bounds = [
          A.scale(abs(A.sub(mu, t.mean)), 1n, BigInt(cutoff)),
          A.scale(abs(A.sub(fac, t.factorial)), 1n, factorialRange),
          A.scale(abs(A.sub(k, t.k)), 1n, general),
        ],
        bound = bounds.reduce((x, y) => (cmp(x, y) >= 0n ? x : y));
      ks.push(k);
      sum = A.add(sum, bound);
      if (cmp(bound, max) > 0n) max = bound;
      if (
        JSON.stringify(c.rows[w]) !==
        JSON.stringify({
          inputWord: w,
          numberExpectation: ser(mu),
          factorialSecondMoment: ser(fac),
          fourthNumberCumulant: ser(k),
          traceDistanceLowerBound: ser(bound),
        })
      )
        return mismatch('direct factorial moment or word bound differs');
    }
    let at = 0;
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++)
        for (let w = 0; w < N; w++) {
          if ((w >> i) & 1 || (w >> j) & 1) continue;
          const indices = [w, w + 2 ** i, w + 2 ** j, w + 2 ** i + 2 ** j],
            sign = [1n, -1n, -1n, 1n],
            defect = indices.reduce(
              (s, x, i) => A.add(s, A.scale(target[r.targetTruthTable[x]!].k, sign[i]!)),
              A.f(0n),
            ),
            actual = indices.reduce((s, x, i) => A.add(s, A.scale(ks[x]!, sign[i]!)), A.f(0n)),
            lower = A.scale(abs(defect), 1n, 4n * faceRange);
          if (actual.n !== 0n) return mismatch('fourth number cumulant not additive');
          if (cmp(lower, faceMax) > 0n) faceMax = lower;
          if (
            JSON.stringify(c.faces[at++]) !==
            JSON.stringify({
              firstBit: i,
              secondBit: j,
              baseWord: w,
              targetCumulantDefect: ser(defect),
              meanTraceDistanceLowerBound: ser(lower),
            })
          )
            return mismatch('face lower bound differs');
        }
    const mean = ser(A.scale(sum, 1n, BigInt(N))),
      expectedTargets = target.map((x) => ({
        mean: ser(x.mean),
        factorialSecondMoment: ser(x.factorial),
        fourthNumberCumulant: ser(x.k),
      }));
    if (
      at !== c.faces.length ||
      JSON.stringify([
        c.targetMoments,
        c.allModeMeansEqualTarget,
        c.meanTraceDistanceLowerBound,
        c.worstInputTraceDistanceLowerBound,
        c.networkIndependentWorstFaceMeanTraceDistanceLowerBound,
        c.passiveUnitaryVerified,
        c.hardwareExecuted,
        c.postselectionUsed,
      ]) !==
        JSON.stringify([
          expectedTargets,
          uniformMeans,
          mean,
          ser(max),
          ser(faceMax),
          true,
          false,
          false,
        ])
    )
      return mismatch('complete fourth cumulant obstruction or scope differs');
    return {
      status: 'verified-finite-passive-fourth-number-cumulant-obstruction' as const,
      certificate: {
        verifiedTotalPhotonCutoff: cutoff,
        allModeMeansEqualTarget: uniformMeans,
        meanTraceDistanceLowerBound: mean,
        networkIndependentWorstFaceMeanTraceDistanceLowerBound: ser(faceMax),
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'passive-cumulant-replay-integer-budget-exhausted' as const,
        certificate: null,
      };
    throw e;
  }
}
