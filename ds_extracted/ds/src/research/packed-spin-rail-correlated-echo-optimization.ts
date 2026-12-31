import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import {
  certifyPackedSpinRailCorrelatedPhaseLedger,
  type PackedSpinRailCorrelatedPhaseLedgerRequest,
} from './packed-spin-rail-correlated-phase-ledger.js';
import { verifyPackedSpinRailCorrelatedPhaseLedger } from './packed-spin-rail-correlated-phase-ledger-replay.js';
export interface PackedSpinRailCorrelatedEchoOptimizationRequest {
  readonly base: Omit<PackedSpinRailCorrelatedPhaseLedgerRequest, 'echoToggles'>;
  readonly eligibleToggles: ReadonlyArray<{ readonly qubitId: string; readonly tick: number }>;
  readonly maximumTotalEchoes: number;
  readonly maximumEchoesPerQubit: number;
  readonly maximumSelections: number;
  readonly maximumSearchWork: number;
  readonly maximumIndependentLedgerWork: number;
}
/** Exact finite instantaneous echo sign selection over actual verified idle
 * samples. Incrementally update full correlated contrast variance when
 * a suffix of one qubit's exposure vector changes sign. */
export function optimizePackedSpinRailCorrelatedEchoes(
  input: PackedSpinRailCorrelatedEchoOptimizationRequest,
) {
  const r = structuredClone(input),
    scope = 'finite-declared-rail-idle-commuting-correlated-echo-sign-optimization' as const,
    count = r.eligibleToggles.length;
  const safe = (x: number, min: number, max: number) =>
    Number.isSafeInteger(x) && x >= min && x <= max;
  if (
    !safe(count, 0, 16) ||
    new Set(r.eligibleToggles.map((x) => JSON.stringify([x.qubitId, x.tick]))).size !== count ||
    !safe(r.maximumTotalEchoes, 0, count) ||
    !safe(r.maximumEchoesPerQubit, 0, 16) ||
    !safe(r.maximumSelections, 1, 1000000) ||
    !safe(r.maximumSearchWork, 1, 100000000) ||
    !safe(r.maximumIndependentLedgerWork, 1, 100000000)
  )
    throw new RangeError('Invalid bounded declared rail echo optimization caps');
  const baseRequest = { ...r.base, echoToggles: [] },
    baseProof = certifyPackedSpinRailCorrelatedPhaseLedger(baseRequest),
    baseReplay = verifyPackedSpinRailCorrelatedPhaseLedger(
      baseRequest,
      baseProof,
      r.maximumIndependentLedgerWork,
    );
  if (!baseProof.certificate || !baseReplay.certificate)
    return { status: 'rail-echo-original-ledger-withheld' as const, scope, certificate: null };
  const exposures = baseProof.certificate.exposures,
    E = exposures.length;
  if (
    r.eligibleToggles.some(
      (x) => !exposures.some((e) => e.qubitId === x.qubitId && e.tick === x.tick),
    )
  )
    throw new RangeError('Original echo menu includes non-idle sample');
  const a = boundedComplexRational(r.base.maxRationalBits),
    f = (x: { numerator: number | string; denominator: number | string }) =>
      a.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    zero = a.f(0n),
    one = a.f(1n),
    rhoX = f(r.base.rhoPosition),
    rhoY = f(r.base.rhoRail),
    rhoT = f(r.base.rhoTime),
    variance = f(r.base.stationarySampleVariance),
    weights = new Map(r.base.contrast.map((x) => [x.qubitId, x.weight]));
  const maxGap = E
      ? Math.max(...exposures.map((x) => x.scaledPosition)) -
        Math.min(...exposures.map((x) => x.scaledPosition))
      : 0,
    baseWork =
      E *
      E *
      (2 * Math.ceil(Math.log2(maxGap + 1)) +
        2 * Math.ceil(Math.log2(r.base.maximumSampleTicks + 1)) +
        4);
  if (E * E > 262144)
    return { status: 'rail-echo-kernel-size-withheld' as const, scope, certificate: null };
  if (baseWork > r.maximumSearchWork)
    return { status: 'rail-echo-kernel-work-withheld' as const, scope, certificate: null };
  const pow = (v: SignedRational) => {
    const cache = new Map<number, SignedRational>([[0, one]]);
    return (k: number) => {
      const old = cache.get(k);
      if (old) return old;
      let b = v,
        p = k,
        out = one;
      while (p) {
        if (p % 2) out = a.mul(out, b);
        p = Math.floor(p / 2);
        if (p) b = a.mul(b, b);
      }
      cache.set(k, out);
      return out;
    };
  };
  const px = pow(rhoX),
    py = pow(rhoY),
    pt = pow(rhoT);
  const kernel = exposures.map((e, i) =>
    exposures.map((h, j) =>
      a.scale(
        a.mul(
          variance,
          a.mul(
            px(Math.abs(e.scaledPosition - h.scaledPosition)),
            a.mul(py(Math.abs(e.rail - h.rail)), pt(Math.abs(e.tick - h.tick))),
          ),
        ),
        BigInt(weights.get(exposures[i]!.qubitId)! * weights.get(exposures[j]!.qubitId)!),
      ),
    ),
  );
  const effects = r.eligibleToggles.map((x) =>
      exposures.map((e) => e.qubitId === x.qubitId && e.tick >= x.tick),
    ),
    sign = Array<number>(E).fill(1),
    chosen: number[] = [],
    perQubit = new Map<string, number>();
  let work = baseWork,
    examined = 0,
    best = f(baseReplay.certificate.contrastVariance),
    bestIndices: number[] = [];
  const spend = (n = 1) => {
    work += n;
    if (work > r.maximumSearchWork) throw new Error('rail-echo-search-work-withheld');
  };
  const better = (v: SignedRational, indices: readonly number[]) => {
    const cmp = a.sub(v, best).n;
    if (cmp !== 0n) return cmp < 0n;
    if (indices.length !== bestIndices.length) return indices.length < bestIndices.length;
    for (let i = 0; i < indices.length; i++)
      if (indices[i] !== bestIndices[i]) return indices[i]! < bestIndices[i]!;
    return false;
  };
  const toggle = (index: number, v: SignedRational) => {
    const effect = effects[index]!;
    let cross = zero;
    for (let i = 0; i < E; i++)
      if (effect[i])
        for (let j = 0; j < E; j++)
          if (!effect[j]) {
            spend();
            cross = a.add(cross, a.scale(kernel[i]![j]!, BigInt(sign[i]! * sign[j]!)));
          }
    for (let i = 0; i < E; i++) if (effect[i]) sign[i] = -sign[i]!;
    return a.sub(v, a.scale(cross, 4n));
  };
  const visit = (at: number, v: SignedRational) => {
    if (++examined > r.maximumSelections) throw new Error('rail-echo-selection-work-withheld');
    spend();
    if (v.n < 0n) throw new Error('Original incremental separable echo variance negative');
    if (better(v, chosen)) {
      best = v;
      bestIndices = [...chosen];
    }
    if (chosen.length >= r.maximumTotalEchoes) return;
    for (let i = at; i < count; i++) {
      const id = r.eligibleToggles[i]!.qubitId,
        used = perQubit.get(id) ?? 0;
      if (used >= r.maximumEchoesPerQubit) continue;
      const next = toggle(i, v);
      chosen.push(i);
      perQubit.set(id, used + 1);
      visit(i + 1, next);
      perQubit.set(id, used);
      chosen.pop();
      // Restore signs without recomputing the already known parent variance.
      for (let j = 0; j < E; j++) if (effects[i]![j]) sign[j] = -sign[j]!;
    }
  };
  try {
    visit(0, best);
  } catch (error) {
    if (
      error instanceof Error &&
      ['rail-echo-search-work-withheld', 'rail-echo-selection-work-withheld'].includes(
        error.message,
      )
    )
      return { status: 'rail-echo-search-withheld' as const, scope, certificate: null };
    throw error;
  }
  const selectedToggles = bestIndices.map((i) => r.eligibleToggles[i]!),
    finalRequest = { ...r.base, echoToggles: selectedToggles },
    finalProof = certifyPackedSpinRailCorrelatedPhaseLedger(finalRequest),
    finalReplay = verifyPackedSpinRailCorrelatedPhaseLedger(
      finalRequest,
      finalProof,
      r.maximumIndependentLedgerWork,
    );
  if (!finalReplay.certificate || !finalProof.certificate)
    return { status: 'rail-echo-final-ledger-withheld' as const, scope, certificate: null };
  if (
    JSON.stringify(finalReplay.certificate.contrastVariance) !==
    JSON.stringify(serializeSignedRational(best))
  )
    throw new Error('Original actual chosen signed-exposure replay differs');
  return {
    status: 'certified-optimal-declared-rail-correlated-echo-signs' as const,
    scope,
    producerDiagnostics: { searchWork: work },
    certificate: {
      baseProof,
      baseReplay,
      selectedIndices: bestIndices,
      selectedToggles,
      minimumContrastVariance: serializeSignedRational(best),
      examinedSelections: examined,
      finalProof,
      finalReplay,
      physicalEchoPulseScheduleEstablished: false as const,
      actualCircuitNoiseEstablished: false as const,
      hardwareExecuted: false as const,
    },
  };
}
