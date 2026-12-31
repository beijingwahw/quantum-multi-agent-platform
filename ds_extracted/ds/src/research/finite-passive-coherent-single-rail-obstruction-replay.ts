import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import type {
  FinitePassiveCoherentSingleRailObstructionRequest,
  PassiveSingleRailDensity,
  certifyFinitePassiveCoherentSingleRailObstruction,
} from './finite-passive-coherent-single-rail-obstruction.js';
export type FinitePassiveCoherentSingleRailObstructionReport = ReturnType<
  typeof certifyFinitePassiveCoherentSingleRailObstruction
>;
/** Independent raw correlation-matrix expectation, including off-diagonal
 * products of distinct source means; subtract actual coherent amplitude
 * to obtain centered number rather than summing producer centered terms. */
export function verifyFinitePassiveCoherentSingleRailObstruction(
  input: FinitePassiveCoherentSingleRailObstructionRequest,
  claimed: FinitePassiveCoherentSingleRailObstructionReport,
  maxIndependentWork: number,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  try {
    const n = r.bits.length,
      m = r.modeUnitary.length,
      N = 2 ** n,
      safe = (x: number, lo: number, hi: number) => Number.isSafeInteger(x) && x >= lo && x <= hi;
    if (
      !safe(n, 1, 8) ||
      !safe(m, 1, 32) ||
      !safe(r.signalOutputMode, 0, m - 1) ||
      !safe(r.maxTotalPhotonCutoff, 1, 32) ||
      !safe(r.maxWork, 1, 10000000) ||
      !safe(maxIndependentWork, 1, 10000000) ||
      r.modeUnitary.some((row) => row.length !== m) ||
      r.bits.some((b) => b.zero.length < 1 || b.zero.length !== b.one.length) ||
      r.bits.reduce((s, b) => s + b.zero.length, r.auxiliary.length) !== m ||
      r.targetTruthTable.length !== N ||
      r.targetTruthTable.some((x) => !Object.is(x, 0) && !Object.is(x, 1))
    )
      return mismatch('Original coherent single-rail model invalid');
    const work = m * m * m + N * (m * 8 + n * n * 4),
      independentWork = m * m * m + N * (m * m * 4 + m * 8 + n * n * 4);
    if (
      p.requiredWork !== work ||
      !Object.is(p.scope, 'finite-product-coherent-single-rail-passive-centered-number-obstruction')
    )
      return mismatch('Original coherent audit work or scope differs');
    if (work > r.maxWork) {
      if (p.status !== 'coherent-single-rail-work-withheld' || !Object.is(p.certificate, null))
        return mismatch('Original coherent work refusal differs');
      return { status: 'verified-coherent-single-rail-work-withheld' as const, certificate: null };
    }
    if (independentWork > maxIndependentWork)
      return {
        status: 'independent-coherent-single-rail-work-withheld' as const,
        certificate: null,
      };
    const c = p.certificate;
    if (!c) return { status: 'producer-withheld' as const, certificate: null };
    const a = boundedComplexRational(r.maxIntegerBits),
      zero = a.f(0n),
      one = a.f(1n),
      eq = (x: SignedRational, y: SignedRational) => a.sub(x, y).n === 0n,
      abs = (v: SignedRational) => (v.n < 0n ? a.neg(v) : v);
    const parse = (x: PassiveSingleRailDensity) => {
      const v = a.pc(x.population),
        alpha = a.pc(x.coherence);
      if (
        v.im.n !== 0n ||
        a.sub(v.re, zero).n < 0n ||
        a.sub(v.re, one).n > 0n ||
        a.sub(a.mul(v.re, a.sub(one, v.re)), a.norm(alpha)).n < 0n
      )
        throw new Error('Invalid original density determinant');
      return { p: v.re, alpha };
    };
    const inputBits = r.bits.map((b) => [b.zero.map(parse), b.one.map(parse)] as const),
      aux = r.auxiliary.map(parse),
      S = r.modeUnitary.map((row) => row.map(a.pc));
    // Independent column orthogonality instead of rows.
    for (let j = 0; j < m; j++)
      for (let k = 0; k < m; k++) {
        let value = a.zero;
        for (let i = 0; i < m; i++) value = a.cadd(value, a.cmul(a.conj(S[i]![j]!), S[i]![k]!));
        if (value.im.n !== 0n || !eq(value.re, j === k ? one : zero))
          return mismatch('Original passive mode matrix not unitary');
      }
    const preparations = Array.from({ length: N }, (_, word) => [
      ...inputBits.flatMap((b, i) => b[(word >> i) & 1]!),
      ...aux,
    ]);
    const cutoff = Math.max(1, ...preparations.map((row) => row.filter((x) => x.p.n > 0n).length));
    if (cutoff > r.maxTotalPhotonCutoff)
      return mismatch('Original combined photon support exceeds declared cutoff');
    const row = S[r.signalOutputMode]!,
      max = (x: SignedRational, y: SignedRational) => (a.sub(x, y).n >= 0n ? x : y);
    const centered: SignedRational[] = [],
      lowerBounds: SignedRational[] = [];
    const rows = preparations.map((states, word) => {
      let mean = a.zero,
        raw = a.zero;
      for (let j = 0; j < m; j++) {
        const x = states[j]!,
          u = row[j]!;
        mean = a.cadd(mean, a.cmul(u, x.alpha));
        for (let k = 0; k < m; k++) {
          const y = states[k]!,
            v = row[k]!,
            moment = j === k ? { re: x.p, im: zero } : a.cmul(a.conj(x.alpha), y.alpha);
          raw = a.cadd(raw, a.cmul(a.cmul(a.conj(u), v), moment));
        }
      }
      if (raw.im.n !== 0n) throw new Error('Actual raw photon expectation not real');
      const centeredNumber = a.sub(raw.re, a.norm(mean)),
        target = a.f(BigInt(r.targetTruthTable[word]!)),
        lower = max(
          a.scale(abs(a.sub(raw.re, target)), 1n, BigInt(cutoff)),
          a.scale(abs(a.sub(centeredNumber, target)), 1n, 5n * BigInt(cutoff)),
        );
      centered.push(centeredNumber);
      lowerBounds.push(lower);
      return {
        word,
        outputCoherence: a.serialize(mean),
        outputNumberExpectation: serializeSignedRational(raw.re),
        outputCenteredNumber: serializeSignedRational(centeredNumber),
        traceDistanceLowerBound: serializeSignedRational(lower),
      };
    });
    const faces = [];
    let faceWorst = zero;
    for (let firstBit = 0; firstBit < n; firstBit++)
      for (let secondBit = firstBit + 1; secondBit < n; secondBit++)
        for (let baseWord = 0; baseWord < N; baseWord++) {
          if (baseWord & ((1 << firstBit) | (1 << secondBit))) continue;
          const words = [
              baseWord,
              baseWord | (1 << firstBit),
              baseWord | (1 << secondBit),
              baseWord | (1 << firstBit) | (1 << secondBit),
            ],
            sign = [1, -1, -1, 1];
          const actual = words.reduce(
            (s, w, i) => a.add(s, a.scale(centered[w]!, BigInt(sign[i]!))),
            zero,
          );
          if (actual.n !== 0n)
            return mismatch('Original independent centered-mode additivity fails');
          const delta = words.reduce((s, w, i) => s + sign[i]! * r.targetTruthTable[w]!, 0),
            bound = a.f(BigInt(Math.abs(delta)), 20n * BigInt(cutoff));
          faceWorst = max(faceWorst, bound);
          faces.push({
            firstBit,
            secondBit,
            baseWord,
            targetCenteredNumberDefect: delta,
            meanTraceDistanceLowerBound: serializeSignedRational(bound),
          });
        }
    const mean = serializeSignedRational(a.scale(lowerBounds.reduce(a.add, zero), 1n, BigInt(N))),
      worst = serializeSignedRational(lowerBounds.reduce(max, zero)),
      face = serializeSignedRational(faceWorst);
    if (
      !Object.is(p.status, 'certified-finite-coherent-single-rail-passive-obstruction') ||
      JSON.stringify([
        c.verifiedTotalPhotonCutoff,
        c.rows,
        c.faces,
        c.meanTraceDistanceLowerBound,
        c.worstInputTraceDistanceLowerBound,
        c.networkIndependentWorstFaceMeanTraceDistanceLowerBound,
        c.passiveUnitaryVerified,
        c.hardwareExecuted,
        c.postselectionUsed,
      ]) !== JSON.stringify([cutoff, rows, faces, mean, worst, face, true, false, false])
    )
      return mismatch('Original coherent probability, correlation or trace lower bound differs');
    return {
      status: 'verified-coherent-single-rail-passive-obstruction' as const,
      certificate: {
        verifiedTotalPhotonCutoff: cutoff,
        meanTraceDistanceLowerBound: mean,
        worstInputTraceDistanceLowerBound: worst,
        networkIndependentWorstFaceMeanTraceDistanceLowerBound: face,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
