import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
type Fraction = { readonly numerator: number | string; readonly denominator: number | string };
export interface RobustCorrelatedExposureEchoOptimizationRequest {
  readonly exposures: ReadonlyArray<{
    readonly qubitId: string;
    readonly tick: number;
    readonly scaledPosition: number;
    readonly rail: number;
  }>;
  readonly contrast: ReadonlyArray<{ readonly qubitId: string; readonly weight: number }>;
  readonly scenarios: ReadonlyArray<{
    readonly id: string;
    readonly rhoPosition: Fraction;
    readonly rhoRail: Fraction;
    readonly rhoTime: Fraction;
    readonly stationarySampleVariance: Fraction;
  }>;
  readonly eligibleToggles: ReadonlyArray<{ readonly qubitId: string; readonly tick: number }>;
  readonly maximumTotalEchoes: number;
  readonly maximumEchoesPerQubit: number;
  readonly maximumSelections: number;
  readonly maximumWork: number;
  readonly maxRationalBits: number;
}
/** Compare one common instantaneous echo-sign subset across declared
 * separable stationary covariance scenarios. Objective minimizes worst
 * variance, then sum variance, echo count, and original index order. */
export function optimizeRobustCorrelatedExposureEchoes(
  input: RobustCorrelatedExposureEchoOptimizationRequest,
) {
  const r = structuredClone(input),
    scope = 'finite-declared-robust-commuting-exposure-echo-sign-menu' as const,
    E = r.exposures.length,
    M = r.scenarios.length,
    J = r.eligibleToggles.length;
  const safe = (x: number, min: number, max: number) =>
      Number.isSafeInteger(x) && x >= min && x <= max,
    id = (x: string) => typeof x === 'string' && x.trim().length > 0,
    weights = new Map(r.contrast.map((x) => [x.qubitId, x.weight]));
  if (
    !safe(E, 1, 512) ||
    !safe(M, 1, 16) ||
    !safe(J, 0, 16) ||
    M * E * E > 262144 ||
    !safe(r.maximumTotalEchoes, 0, J) ||
    !safe(r.maximumEchoesPerQubit, 0, 16) ||
    !safe(r.maximumSelections, 1, 1000000) ||
    !safe(r.maximumWork, 1, 100000000) ||
    new Set(r.scenarios.map((x) => x.id)).size !== M ||
    r.scenarios.some((x) => !id(x.id)) ||
    new Set(r.eligibleToggles.map((x) => JSON.stringify([x.qubitId, x.tick]))).size !== J ||
    weights.size !== r.contrast.length ||
    r.contrast.some((x) => !id(x.qubitId) || !safe(x.weight, -16, 16)) ||
    r.contrast.every((x) => x.weight === 0) ||
    r.exposures.some(
      (x) =>
        !id(x.qubitId) ||
        !weights.has(x.qubitId) ||
        !safe(x.tick, 0, 512) ||
        !safe(x.scaledPosition, -10000000, 10000000) ||
        !safe(x.rail, -16, 16),
    ) ||
    new Set(r.exposures.map((x) => JSON.stringify([x.qubitId, x.tick]))).size !== E ||
    r.eligibleToggles.some(
      (x) => !r.exposures.some((e) => e.qubitId === x.qubitId && e.tick === x.tick),
    )
  )
    throw new RangeError('Invalid bounded declared robust correlated exposure echo model');
  const a = boundedComplexRational(r.maxRationalBits),
    zero = a.f(0n),
    one = a.f(1n),
    f = (x: Fraction) =>
      a.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re;
  const params = r.scenarios.map((s) => ({
    x: f(s.rhoPosition),
    y: f(s.rhoRail),
    t: f(s.rhoTime),
    v: f(s.stationarySampleVariance),
  }));
  if (params.some((s) => s.v.n < 0n || [s.x, s.y, s.t].some((v) => v.n > v.d || v.n < -v.d)))
    throw new RangeError('Invalid declared separable stationary covariance scenario');
  const positions = r.exposures.map((x) => x.scaledPosition),
    rails = r.exposures.map((x) => x.rail),
    times = r.exposures.map((x) => x.tick),
    gap = (x: number[]) => Math.max(...x) - Math.min(...x),
    baseWork =
      M *
      E *
      E *
      (2 * Math.ceil(Math.log2(gap(positions) + 1)) +
        2 * Math.ceil(Math.log2(gap(rails) + 1)) +
        2 * Math.ceil(Math.log2(gap(times) + 1)) +
        5);
  if (baseWork > r.maximumWork)
    return {
      status: 'robust-exposure-echo-kernel-work-withheld' as const,
      scope,
      certificate: null,
    };
  const power = (v: SignedRational) => {
    const cache = new Map<number, SignedRational>([[0, one]]);
    return (k: number) => {
      const old = cache.get(k);
      if (old) return old;
      let n = k,
        b = v,
        acc = one;
      while (n) {
        if (n % 2) acc = a.mul(acc, b);
        n = Math.floor(n / 2);
        if (n) b = a.mul(b, b);
      }
      cache.set(k, acc);
      return acc;
    };
  };
  const kernels = params.map((s) => {
    const px = power(s.x),
      py = power(s.y),
      pt = power(s.t);
    return r.exposures.map((e) =>
      r.exposures.map((h) =>
        a.scale(
          a.mul(
            s.v,
            a.mul(
              px(Math.abs(e.scaledPosition - h.scaledPosition)),
              a.mul(py(Math.abs(e.rail - h.rail)), pt(Math.abs(e.tick - h.tick))),
            ),
          ),
          BigInt(weights.get(e.qubitId)! * weights.get(h.qubitId)!),
        ),
      ),
    );
  });
  const effects = r.eligibleToggles.map((t) =>
      r.exposures.map((e) => e.qubitId === t.qubitId && e.tick >= t.tick),
    ),
    sign = Array<number>(E).fill(1),
    chosen: number[] = [],
    perQubit = new Map<string, number>();
  const base = kernels.map((K) => K.flat().reduce(a.add, zero)),
    maximum = (v: readonly SignedRational[]) =>
      v.reduce((x, y) => (a.sub(x, y).n >= 0n ? x : y), zero),
    sum = (v: readonly SignedRational[]) => v.reduce(a.add, zero);
  let best = [...base],
    bestIndices: number[] = [],
    examined = 0,
    work = baseWork;
  const spend = (n = 1) => {
    work += n;
    if (work > r.maximumWork) throw new Error('robust-exposure-echo-work-withheld');
  };
  const better = (v: SignedRational[]) => {
    const d = a.sub(maximum(v), maximum(best)).n;
    if (d !== 0n) return d < 0n;
    const second = a.sub(sum(v), sum(best)).n;
    if (second !== 0n) return second < 0n;
    if (chosen.length !== bestIndices.length) return chosen.length < bestIndices.length;
    for (let i = 0; i < chosen.length; i++)
      if (chosen[i] !== bestIndices[i]) return chosen[i]! < bestIndices[i]!;
    return false;
  };
  const toggle = (j: number, v: readonly SignedRational[]) => {
    const mask = effects[j]!,
      cross = params.map(() => zero);
    for (let e = 0; e < E; e++)
      if (mask[e])
        for (let h = 0; h < E; h++)
          if (!mask[h]) {
            spend(M);
            for (let s = 0; s < M; s++)
              cross[s] = a.add(
                cross[s]!,
                a.scale(kernels[s]![e]![h]!, BigInt(sign[e]! * sign[h]!)),
              );
          }
    for (let e = 0; e < E; e++) if (mask[e]) sign[e] = -sign[e]!;
    return v.map((value, s) => a.sub(value, a.scale(cross[s]!, 4n)));
  };
  const visit = (at: number, v: SignedRational[]) => {
    spend();
    if (++examined > r.maximumSelections)
      throw new Error('robust-exposure-echo-selection-withheld');
    if (v.some((x) => x.n < 0n))
      throw new Error('Original separable robust covariance variance negative');
    if (better(v)) {
      best = [...v];
      bestIndices = [...chosen];
    }
    if (chosen.length >= r.maximumTotalEchoes) return;
    for (let i = at; i < J; i++) {
      const id = r.eligibleToggles[i]!.qubitId,
        used = perQubit.get(id) ?? 0;
      if (used >= r.maximumEchoesPerQubit) continue;
      const next = toggle(i, v);
      chosen.push(i);
      perQubit.set(id, used + 1);
      visit(i + 1, next);
      chosen.pop();
      perQubit.set(id, used);
      for (let e = 0; e < E; e++) if (effects[i]![e]) sign[e] = -sign[e]!;
    }
  };
  try {
    visit(0, base);
  } catch (error) {
    if (
      error instanceof Error &&
      ['robust-exposure-echo-work-withheld', 'robust-exposure-echo-selection-withheld'].includes(
        error.message,
      )
    )
      return { status: 'robust-exposure-echo-search-withheld' as const, scope, certificate: null };
    throw error;
  }
  return {
    status: 'certified-optimal-declared-robust-exposure-echo-signs' as const,
    scope,
    producerDiagnostics: { work },
    certificate: {
      selectedIndices: bestIndices,
      selectedToggles: bestIndices.map((i) => r.eligibleToggles[i]!),
      scenarioVariances: best.map((v, i) => ({
        id: r.scenarios[i]!.id,
        variance: serializeSignedRational(v),
        zeroEchoVariance: serializeSignedRational(base[i]!),
      })),
      minimumWorstVariance: serializeSignedRational(maximum(best)),
      sumVariance: serializeSignedRational(sum(best)),
      examinedSelections: examined,
      scenarioCompletenessEstablished: false as const,
      physicalEchoPulseScheduleEstablished: false as const,
      hardwareExecuted: false as const,
    },
  };
}
