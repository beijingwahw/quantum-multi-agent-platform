import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import { verifyPackedSpinRailCorrelatedPhaseLedger } from './packed-spin-rail-correlated-phase-ledger-replay.js';
import type {
  PackedSpinRailCorrelatedEchoOptimizationRequest,
  optimizePackedSpinRailCorrelatedEchoes,
} from './packed-spin-rail-correlated-echo-optimization.js';
export type PackedSpinRailCorrelatedEchoOptimizationReport = ReturnType<
  typeof optimizePackedSpinRailCorrelatedEchoes
>;
/** Independent enumeration of all eligible toggle masks, recomputing full
 * quadratic contrast variance directly for each selected mask. */
export function verifyPackedSpinRailCorrelatedEchoes(
  input: PackedSpinRailCorrelatedEchoOptimizationRequest,
  claimed: PackedSpinRailCorrelatedEchoOptimizationReport,
  maxIndependentWork: number,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (!c) return { status: 'producer-withheld' as const, certificate: null };
  try {
    const count = r.eligibleToggles.length,
      safe = (x: number, min: number, max: number) =>
        Number.isSafeInteger(x) && x >= min && x <= max;
    if (
      !safe(count, 0, 16) ||
      new Set(r.eligibleToggles.map((x) => JSON.stringify([x.qubitId, x.tick]))).size !== count ||
      !safe(r.maximumTotalEchoes, 0, count) ||
      !safe(r.maximumEchoesPerQubit, 0, 16) ||
      !safe(r.maximumSelections, 1, 1000000) ||
      !safe(r.maximumSearchWork, 1, 100000000) ||
      !safe(r.maximumIndependentLedgerWork, 1, 100000000) ||
      !safe(maxIndependentWork, 1, 100000000)
    )
      return mismatch('Original bounded echo selection model invalid');
    const base = verifyPackedSpinRailCorrelatedPhaseLedger(
      { ...r.base, echoToggles: [] },
      c.baseProof,
      r.maximumIndependentLedgerWork,
    );
    if (
      !base.certificate ||
      Object.is(c.baseProof.certificate, null) ||
      JSON.stringify(base) !== JSON.stringify(c.baseReplay)
    )
      return mismatch('Original zero-echo exposure proof withheld');
    const ex = c.baseProof.certificate.exposures,
      E = ex.length;
    if (
      E * E > 262144 ||
      r.eligibleToggles.some((x) => !ex.some((e) => e.qubitId === x.qubitId && e.tick === x.tick))
    )
      return mismatch('Original echo kernel size or eligible idle samples differs');
    const a = boundedComplexRational(r.base.maxRationalBits),
      f = (x: { numerator: number | string; denominator: number | string }) =>
        a.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
      zero = a.f(0n),
      one = a.f(1n),
      x = f(r.base.rhoPosition),
      y = f(r.base.rhoRail),
      z = f(r.base.rhoTime),
      scale = f(r.base.stationarySampleVariance),
      weights = new Map(r.base.contrast.map((v) => [v.qubitId, v.weight])),
      gap = E
        ? Math.max(...ex.map((x) => x.scaledPosition)) -
          Math.min(...ex.map((x) => x.scaledPosition))
        : 0;
    const baseWork =
      E *
      E *
      (2 * Math.ceil(Math.log2(gap + 1)) +
        2 * Math.ceil(Math.log2(r.base.maximumSampleTicks + 1)) +
        4);
    if (baseWork > r.maximumSearchWork)
      return mismatch('Original declared echo kernel work exceeds cap');
    let work = baseWork;
    if (work > maxIndependentWork)
      return { status: 'independent-rail-echo-work-withheld' as const, certificate: null };
    const power = (v: SignedRational) => {
      const cache = new Map<number, SignedRational>([
        [0, one],
        [1, v],
      ]);
      function pow(n: number): SignedRational {
        const old = cache.get(n);
        if (old) return old;
        const half = pow(Math.floor(n / 2)),
          square = a.mul(half, half),
          value = n % 2 ? a.mul(square, v) : square;
        cache.set(n, value);
        return value;
      }
      return pow;
    };
    const px = power(x),
      py = power(y),
      pt = power(z),
      K = ex.map((e) =>
        ex.map((h) =>
          a.scale(
            a.mul(
              scale,
              a.mul(
                px(Math.abs(e.scaledPosition - h.scaledPosition)),
                a.mul(py(Math.abs(e.rail - h.rail)), pt(Math.abs(e.tick - h.tick))),
              ),
            ),
            BigInt(weights.get(e.qubitId)! * weights.get(h.qubitId)!),
          ),
        ),
      );
    const effects = r.eligibleToggles.map((toggle) =>
        ex.map((e) => toggle.qubitId === e.qubitId && e.tick >= toggle.tick),
      ),
      spend = (n = 1) => {
        work += n;
        if (work > maxIndependentWork) throw new Error('independent-rail-echo-work-withheld');
      };
    let examined = 0,
      best: SignedRational | null = null,
      bestIndices: number[] = [];
    const preferable = (indices: readonly number[], v: SignedRational) => {
      if (!best) return true;
      const diff = a.sub(v, best).n;
      if (diff !== 0n) return diff < 0n;
      if (indices.length !== bestIndices.length) return indices.length < bestIndices.length;
      for (let i = 0; i < indices.length; i++)
        if (indices[i] !== bestIndices[i]) return indices[i]! < bestIndices[i]!;
      return false;
    };
    for (let mask = 0; mask < 2 ** count; mask++) {
      spend();
      const indices = r.eligibleToggles.flatMap((_, i) => (mask & (1 << i) ? [i] : []));
      if (indices.length > r.maximumTotalEchoes) continue;
      const counts = new Map<string, number>();
      for (const i of indices) {
        const id = r.eligibleToggles[i]!.qubitId;
        counts.set(id, (counts.get(id) ?? 0) + 1);
      }
      if ([...counts.values()].some((x) => x > r.maximumEchoesPerQubit)) continue;
      if (++examined > r.maximumSelections)
        return mismatch('Original claimed echo optimum exceeds declared complete selection cap');
      const sign = ex.map((_, j) => indices.reduce((s, i) => (effects[i]![j] ? -s : s), 1));
      let v = zero;
      for (let i = 0; i < E; i++)
        for (let j = 0; j < E; j++) {
          spend();
          v = a.add(v, a.scale(K[i]![j]!, BigInt(sign[i]! * sign[j]!)));
        }
      if (v.n < 0n) return mismatch('Independent exact echo phase variance negative');
      if (preferable(indices, v)) {
        best = v;
        bestIndices = indices;
      }
    }
    if (!best) return mismatch('Original eligible echo population empty');
    const toggles = bestIndices.map((i) => r.eligibleToggles[i]!),
      final = verifyPackedSpinRailCorrelatedPhaseLedger(
        { ...r.base, echoToggles: toggles },
        c.finalProof,
        r.maximumIndependentLedgerWork,
      );
    if (
      !final.certificate ||
      JSON.stringify(final) !== JSON.stringify(c.finalReplay) ||
      JSON.stringify(final.certificate.contrastVariance) !==
        JSON.stringify(serializeSignedRational(best))
    )
      return mismatch('Original independently verified final chosen echo ledger differs');
    if (
      !Object.is(p.status, 'certified-optimal-declared-rail-correlated-echo-signs') ||
      !Object.is(
        p.scope,
        'finite-declared-rail-idle-commuting-correlated-echo-sign-optimization',
      ) ||
      JSON.stringify([
        c.selectedIndices,
        c.selectedToggles,
        c.minimumContrastVariance,
        c.examinedSelections,
        c.physicalEchoPulseScheduleEstablished,
        c.actualCircuitNoiseEstablished,
        c.hardwareExecuted,
      ]) !==
        JSON.stringify([
          bestIndices,
          toggles,
          serializeSignedRational(best),
          examined,
          false,
          false,
          false,
        ])
    )
      return mismatch('Original exact correlated echo budget optimum or scope differs');
    return {
      status: 'verified-optimal-declared-rail-correlated-echo-signs' as const,
      certificate: {
        selectedToggles: toggles,
        minimumContrastVariance: serializeSignedRational(best),
        examinedSelections: examined,
        actualCircuitNoiseEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    if (error instanceof Error && error.message === 'independent-rail-echo-work-withheld')
      return { status: 'independent-rail-echo-work-withheld' as const, certificate: null };
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
