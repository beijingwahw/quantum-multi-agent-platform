import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import type {
  FinitePassivePhotonNumberObstructionRequest,
  certifyFinitePassivePhotonNumberObstruction,
} from './finite-passive-photon-number-obstruction.js';
export type FinitePassivePhotonNumberObstructionReport = ReturnType<
  typeof certifyFinitePassivePhotonNumberObstruction
>;
/** Verify exact column unitarity, reconstruct the independent local
 * contributions to the readout number, enumerate photon cutoff over all
 * words and independently recompute face and word trace-distance bounds. */
export function verifyFinitePassivePhotonNumberObstruction(
  input: FinitePassivePhotonNumberObstructionRequest,
  claimed: FinitePassivePhotonNumberObstructionReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    n = r.inputBits.length,
    m = r.modeUnitary.length,
    b = r.maxIntegerBits,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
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
    throw new RangeError('Invalid bounded passive Fock replay');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    A = boundedComplexRational(b),
    N = 2 ** n,
    ser = serializeSignedRational,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    cmp = (x: SignedRational, y: SignedRational) => x.n * y.d - y.n * x.d;
  if (N > r.maxInputWords || c.rows.length !== N || c.inputWords !== N || c.modeCount !== m)
    return mismatch('complete word population differs');
  try {
    const S = r.modeUnitary.map((row) => row.map(A.pc)),
      cols = Array.from({ length: m }, (_, j) => S.map((row) => row[j]!));
    for (let i = 0; i < m; i++)
      for (let j = 0; j < m; j++) {
        const v = A.dot(cols[i]!, cols[j]!);
        if (v.im.n !== 0n || v.re.n !== (i === j ? v.re.d : 0n))
          return mismatch('mode columns not exactly unitary');
      }
    const weights = cols.map((x) => A.norm(x[r.readoutMode]!)),
      local = [];
    let offset = 0;
    for (const bit of r.inputBits) {
      const mean = (occ: readonly number[]) =>
        occ.reduce(
          (sum, count, i) => A.add(sum, A.scale(weights[offset + i]!, BigInt(count))),
          A.f(0n),
        );
      local.push([mean(bit.zero), mean(bit.one)] as const);
      offset += bit.zero.length;
    }
    const aux = r.fixedAuxiliaryOccupations.reduce(
        (sum, count, i) => A.add(sum, A.scale(weights[offset + i]!, BigInt(count))),
        A.f(0n),
      ),
      totals = Array.from({ length: N }, (_, word) =>
        r.inputBits.reduce(
          (sum, bit, j) => sum + ((word >> j) & 1 ? bit.one : bit.zero).reduce((s, v) => s + v, 0),
          r.fixedAuxiliaryOccupations.reduce((s, v) => s + v, 0),
        ),
      ),
      cutoff = Math.max(1, ...totals);
    if (cutoff > r.maxPhotonCutoff || cutoff !== c.verifiedTotalPhotonCutoff)
      return mismatch('verified total photon cutoff differs');
    let sum = A.f(0n),
      max = A.f(0n),
      faceMax = A.f(0n);
    const expectations: SignedRational[] = [];
    for (let k = 0; k < N; k++) {
      const expectation = local.reduce((s, v, i) => A.add(s, v[((k >> i) & 1) as 0 | 1]), aux),
        diff = A.sub(expectation, A.f(BigInt(r.targetTruthTable[k]!))),
        trace = A.f(diff.n < 0n ? -diff.n : diff.n, diff.d * BigInt(cutoff));
      expectations.push(expectation);
      sum = A.add(sum, trace);
      if (cmp(trace, max) > 0n) max = trace;
      if (
        JSON.stringify(c.rows[k]) !==
        JSON.stringify({
          inputWord: k,
          outputPhotonExpectation: ser(expectation),
          targetPhotonExpectation: r.targetTruthTable[k]!,
          traceDistanceLowerBound: ser(trace),
        })
      )
        return mismatch('readout expectation or trace-distance transfer differs');
    }
    let at = 0;
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++)
        for (let x = 0; x < N; x++) {
          if ((x >> i) & 1 || (x >> j) & 1) continue;
          const face = [x, x + 2 ** i, x + 2 ** j, x + 2 ** i + 2 ** j],
            signs = [1, -1, -1, 1],
            target = face.reduce((s, k, f) => s + signs[f]! * r.targetTruthTable[k]!, 0),
            actual = face.reduce(
              (s, k, f) => A.add(s, A.scale(expectations[k]!, BigInt(signs[f]!))),
              A.f(0n),
            ),
            lower = A.f(BigInt(Math.abs(target)), BigInt(4 * cutoff));
          if (actual.n !== 0n) return mismatch('actual readout is not additive');
          if (cmp(lower, faceMax) > 0n) faceMax = lower;
          if (
            JSON.stringify(c.faces[at++]) !==
            JSON.stringify({
              firstBit: i,
              secondBit: j,
              baseWord: x,
              targetNumberAdditivityDefect: target,
              meanTraceDistanceLowerBound: ser(lower),
            })
          )
            return mismatch('Boolean face trace-distance bound differs');
        }
    const mean = ser(A.scale(sum, 1n, BigInt(N)));
    if (
      at !== c.faces.length ||
      JSON.stringify([
        c.meanTraceDistanceLowerBound,
        c.worstInputTraceDistanceLowerBound,
        c.networkIndependentWorstFaceMeanTraceDistanceLowerBound,
        c.passiveUnitaryVerified,
        c.postselectionUsed,
        c.hardwareExecuted,
      ]) !== JSON.stringify([mean, ser(max), ser(faceMax), true, false, false])
    )
      return mismatch('complete quantum-number obstruction or scope differs');
    return {
      status: 'verified-finite-passive-Fock-number-obstruction' as const,
      certificate: {
        verifiedTotalPhotonCutoff: cutoff,
        meanTraceDistanceLowerBound: mean,
        networkIndependentWorstFaceMeanTraceDistanceLowerBound: ser(faceMax),
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return { status: 'passive-Fock-replay-integer-budget-exhausted' as const, certificate: null };
    throw e;
  }
}
