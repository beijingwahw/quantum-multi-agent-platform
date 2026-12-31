import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import type {
  RobustCorrelatedExposureEchoOptimizationRequest,
  optimizeRobustCorrelatedExposureEchoes,
} from './robust-correlated-exposure-echo-optimization.js';
export type RobustCorrelatedExposureEchoOptimizationReport = ReturnType<
  typeof optimizeRobustCorrelatedExposureEchoes
>;
/** Evaluate every common eligible toggle mask by direct quadratic
 * evaluation across all original scenarios, not incremental suffix updates. */
export function verifyRobustCorrelatedExposureEchoes(
  input: RobustCorrelatedExposureEchoOptimizationRequest,
  claimed: RobustCorrelatedExposureEchoOptimizationReport,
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
    const E = r.exposures.length,
      M = r.scenarios.length,
      J = r.eligibleToggles.length,
      safe = (x: number, min: number, max: number) =>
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
      !safe(maxIndependentWork, 1, 100000000) ||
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
      return mismatch('Original robust exposure scenario or eligible toggle population invalid');
    const a = boundedComplexRational(r.maxRationalBits),
      zero = a.f(0n),
      one = a.f(1n),
      f = (x: { numerator: number | string; denominator: number | string }) =>
        a.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re;
    const params = r.scenarios.map(
      (s) => [f(s.rhoPosition), f(s.rhoRail), f(s.rhoTime), f(s.stationarySampleVariance)] as const,
    );
    if (params.some((s) => s[3].n < 0n || s.slice(0, 3).some((v) => v.n > v.d || v.n < -v.d)))
      return mismatch('Original declared AR1 scenario invalid');
    const gap = (values: number[]) => Math.max(...values) - Math.min(...values),
      baseWork =
        M *
        E *
        E *
        (2 * Math.ceil(Math.log2(gap(r.exposures.map((x) => x.scaledPosition)) + 1)) +
          2 * Math.ceil(Math.log2(gap(r.exposures.map((x) => x.rail)) + 1)) +
          2 * Math.ceil(Math.log2(gap(r.exposures.map((x) => x.tick)) + 1)) +
          5);
    if (baseWork > r.maximumWork)
      return mismatch('Original robust covariance kernel work cap violated');
    let work = baseWork;
    if (work > maxIndependentWork)
      return { status: 'independent-robust-echo-work-withheld' as const, certificate: null };
    const power = (v: SignedRational) => {
      const cache = new Map<number, SignedRational>([
        [0, one],
        [1, v],
      ]);
      function pow(n: number): SignedRational {
        const old = cache.get(n);
        if (old) return old;
        const h = pow(Math.floor(n / 2)),
          sq = a.mul(h, h),
          z = n % 2 ? a.mul(sq, v) : sq;
        cache.set(n, z);
        return z;
      }
      return pow;
    };
    const kernels = params.map(([x, y, t, v]) => {
      const px = power(x),
        py = power(y),
        pt = power(t);
      return r.exposures.map((e) =>
        r.exposures.map((h) =>
          a.scale(
            a.mul(
              v,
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
    const base = kernels.map((K) => K.flat().reduce(a.add, zero)),
      max = (v: readonly SignedRational[]) =>
        v.reduce((x, y) => (a.sub(x, y).n >= 0n ? x : y), zero),
      sum = (v: readonly SignedRational[]) => v.reduce(a.add, zero),
      spend = (n = 1) => {
        work += n;
        if (work > maxIndependentWork) throw new Error('independent-robust-echo-work-withheld');
      };
    const effects = r.eligibleToggles.map((t) =>
      r.exposures.map((e) => t.qubitId === e.qubitId && e.tick >= t.tick),
    );
    let best: SignedRational[] | null = null,
      indices: number[] = [],
      examined = 0;
    const better = (v: SignedRational[], choice: number[]) => {
      if (!best) return true;
      const d = a.sub(max(v), max(best)).n;
      if (d !== 0n) return d < 0n;
      const s = a.sub(sum(v), sum(best)).n;
      if (s !== 0n) return s < 0n;
      if (choice.length !== indices.length) return choice.length < indices.length;
      for (let i = 0; i < choice.length; i++)
        if (choice[i] !== indices[i]) return choice[i]! < indices[i]!;
      return false;
    };
    for (let mask = 0; mask < 2 ** J; mask++) {
      spend();
      const choice = r.eligibleToggles.flatMap((_, i) => (mask & (1 << i) ? [i] : []));
      if (choice.length > r.maximumTotalEchoes) continue;
      const per = new Map<string, number>();
      for (const i of choice) {
        const id = r.eligibleToggles[i]!.qubitId;
        per.set(id, (per.get(id) ?? 0) + 1);
      }
      if ([...per.values()].some((x) => x > r.maximumEchoesPerQubit)) continue;
      if (++examined > r.maximumSelections)
        return mismatch('Original complete robust echo subset cap exceeded');
      const signs = r.exposures.map((_, i) =>
          choice.reduce((s, j) => (effects[j]![i] ? -s : s), 1),
        ),
        values = kernels.map((K) => {
          let v = zero;
          for (let i = 0; i < E; i++)
            for (let j = 0; j < E; j++) {
              spend();
              v = a.add(v, a.scale(K[i]![j]!, BigInt(signs[i]! * signs[j]!)));
            }
          return v;
        });
      if (values.some((v) => v.n < 0n))
        return mismatch('Independent robust scenario variance negative');
      if (better(values, choice)) {
        best = values;
        indices = choice;
      }
    }
    if (!best) return mismatch('Independent robust echo selection population empty');
    const toggles = indices.map((i) => r.eligibleToggles[i]!),
      scenarios = best.map((v, i) => ({
        id: r.scenarios[i]!.id,
        variance: serializeSignedRational(v),
        zeroEchoVariance: serializeSignedRational(base[i]!),
      })),
      worst = serializeSignedRational(max(best)),
      sumVariance = serializeSignedRational(sum(best));
    if (
      !Object.is(p.status, 'certified-optimal-declared-robust-exposure-echo-signs') ||
      !Object.is(p.scope, 'finite-declared-robust-commuting-exposure-echo-sign-menu') ||
      JSON.stringify([
        c.selectedIndices,
        c.selectedToggles,
        c.scenarioVariances,
        c.minimumWorstVariance,
        c.sumVariance,
        c.examinedSelections,
        c.scenarioCompletenessEstablished,
        c.physicalEchoPulseScheduleEstablished,
        c.hardwareExecuted,
      ]) !==
        JSON.stringify([
          indices,
          toggles,
          scenarios,
          worst,
          sumVariance,
          examined,
          false,
          false,
          false,
        ])
    )
      return mismatch('Original complete robust echo variance optimum or scope differs');
    return {
      status: 'verified-optimal-declared-robust-exposure-echo-signs' as const,
      certificate: {
        selectedToggles: toggles,
        scenarioVariances: scenarios,
        minimumWorstVariance: worst,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    if (error instanceof Error && error.message === 'independent-robust-echo-work-withheld')
      return { status: 'independent-robust-echo-work-withheld' as const, certificate: null };
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
