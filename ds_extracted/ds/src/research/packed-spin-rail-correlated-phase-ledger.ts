import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import {
  optimizePackedSpinRailTiming,
  type PackedSpinRailTimingRequest,
} from './packed-spin-rail-timing.js';
import { verifyPackedSpinRailTiming } from './packed-spin-rail-timing-replay.js';
type Fraction = { readonly numerator: number | string; readonly denominator: number | string };
export interface PackedSpinRailCorrelatedPhaseLedgerRequest {
  readonly timing: PackedSpinRailTimingRequest;
  readonly maximumIndependentTimingWork: number;
  readonly rhoPosition: Fraction;
  readonly rhoRail: Fraction;
  readonly rhoTime: Fraction;
  readonly stationarySampleVariance: Fraction;
  readonly contrast: ReadonlyArray<{ readonly qubitId: string; readonly weight: number }>;
  /** Instantaneous sign toggles in declared idle exposure ticks only. */
  readonly echoToggles: ReadonlyArray<{ readonly qubitId: string; readonly tick: number }>;
  readonly maximumSampleTicks: number;
  readonly maximumExposures: number;
  readonly maxRationalBits: number;
  readonly maximumCovarianceWork: number;
}
type Exposure = {
  qubitId: string;
  tick: number;
  scaledPosition: number;
  rail: number;
  sign: number;
};
/** Exact discrete separable spatial/temporal AR(1) covariance evaluated
 * along the independently verified rail itinerary. Only declared commuting
 * idle phase exposures are summed; not actual interleaved coherent circuit noise. */
export function certifyPackedSpinRailCorrelatedPhaseLedger(
  input: PackedSpinRailCorrelatedPhaseLedgerRequest,
) {
  const r = structuredClone(input),
    scope = 'finite-declared-discrete-spatiotemporal-commuting-rail-idle-phase-ledger' as const,
    t = r.timing,
    placement = t.readout.placement;
  const safe = (x: number, min: number, max: number) =>
    Number.isSafeInteger(x) && x >= min && x <= max;
  if (
    !safe(r.maximumIndependentTimingWork, 1, 100000000) ||
    !safe(r.maximumSampleTicks, 1, 512) ||
    !safe(r.maximumExposures, 1, 5000) ||
    !safe(r.maximumCovarianceWork, 1, 100000000) ||
    r.echoToggles.length > 5000
  )
    throw new RangeError('Invalid bounded discrete rail phase ledger');
  const timingProof = optimizePackedSpinRailTiming(t),
    timingReplay = verifyPackedSpinRailTiming(t, timingProof, r.maximumIndependentTimingWork);
  if (!timingProof.certificate || !timingReplay.certificate)
    return { status: 'rail-phase-timing-proof-withheld' as const, scope, certificate: null };
  const timing = timingReplay.certificate.timing,
    placed =
      timingProof.certificate.readoutProof.certificate?.placementReplay.certificate?.placement;
  if (!placed) throw new Error('Original verified packed placement missing');
  if (timing.cycleTicks > r.maximumSampleTicks)
    return { status: 'rail-phase-sample-horizon-withheld' as const, scope, certificate: null };
  const data = placement.dataIds,
    check = placement.conveyorRails[0]!.checkIds,
    ids = [...data, ...check];
  const contrastMap = new Map(r.contrast.map((x) => [x.qubitId, x.weight]));
  if (
    r.contrast.length !== ids.length ||
    contrastMap.size !== ids.length ||
    ids.some((id) => !contrastMap.has(id)) ||
    r.contrast.some((x) => !safe(x.weight, -16, 16)) ||
    r.contrast.every((x) => x.weight === 0) ||
    r.echoToggles.some(
      (x) => !ids.includes(x.qubitId) || !safe(x.tick, 0, timing.cycleTicks - 1),
    ) ||
    new Set(r.echoToggles.map((x) => JSON.stringify([x.qubitId, x.tick]))).size !==
      r.echoToggles.length
  )
    throw new RangeError('Original discrete contrast or echo identity manifest invalid');
  const a = boundedComplexRational(r.maxRationalBits),
    f = (x: Fraction) =>
      a.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    x = f(r.rhoPosition),
    y = f(r.rhoRail),
    z = f(r.rhoTime),
    variance = f(r.stationarySampleVariance),
    zero = a.f(0n),
    one = a.f(1n);
  if ([x, y, z].some((v) => v.n > v.d || v.n < -v.d) || variance.n < 0n)
    throw new RangeError('Original stationary separable covariance parameters invalid');
  const siteTicks = t.shuttleTicksPerSite,
    offsetByTick = Array<number>(timing.cycleTicks).fill(0);
  let cursor = 0,
    previous = 0;
  const travel = (next: number, moveStart: number, end: number) => {
    for (let i = cursor; i < moveStart; i++) offsetByTick[i] = previous * siteTicks;
    const length = Math.abs(next - previous) * siteTicks,
      dir = Math.sign(next - previous);
    for (let i = 0; i < length; i++) offsetByTick[moveStart + i] = previous * siteTicks + dir * i;
    for (let i = moveStart + length; i < end; i++) offsetByTick[i] = next * siteTicks;
    cursor = end;
    previous = next;
  };
  for (const stop of timing.gateStops) travel(stop.offset, stop.moveStartTick, stop.gateEndTick);
  for (const stop of timing.readoutStops)
    travel(stop.offset, stop.moveStartTick, stop.measurementEndTick);
  travel(0, cursor, timing.cycleTicks);
  const edges = new Map(placement.interactions.map((x) => [x.id, x])),
    busy = new Map(ids.map((id) => [id, new Set<number>()]));
  for (const stop of timing.gateStops) {
    for (const id of stop.interactionIds) {
      const e = edges.get(id)!;
      for (let tick = stop.gateStartTick; tick < stop.gateEndTick; tick++) {
        busy.get(e.dataId)!.add(tick);
        busy.get(e.checkId)!.add(tick);
      }
    }
    for (const id of stop.basisChanges)
      for (let tick = stop.gateStartTick - t.basisChangeTicks; tick < stop.gateStartTick; tick++)
        busy.get(id)!.add(tick);
  }
  for (const stop of timing.readoutStops)
    for (const id of stop.checkIds)
      for (
        let tick = stop.measurementStartTick - t.readoutBasisTicks;
        tick < stop.measurementStartTick;
        tick++
      )
        busy.get(id)!.add(tick);
  const exposures: Exposure[] = [];
  for (const [i, id] of ids.entries()) {
    const isData = i < data.length,
      life = isData
        ? { firstGateTick: 0, readoutTick: timing.cycleTicks }
        : timing.checks.find((x) => x.checkId === id)!;
    const toggles = new Set(r.echoToggles.filter((x) => x.qubitId === id).map((x) => x.tick));
    let sign = 1;
    const slot = isData ? placed.dataColumns[i]! : placed.checkSlots[0]![i - data.length]!;
    for (let tick = life.firstGateTick; tick < life.readoutTick; tick++) {
      if (busy.get(id)!.has(tick)) {
        if (toggles.has(tick))
          throw new RangeError('Declared echo toggle on non-idle gate exposure');
        continue;
      }
      if (toggles.has(tick)) {
        sign = -sign;
        toggles.delete(tick);
      }
      if (exposures.length >= r.maximumExposures)
        return { status: 'rail-phase-exposure-cap-withheld' as const, scope, certificate: null };
      exposures.push({
        qubitId: id,
        tick,
        scaledPosition: slot * siteTicks + (isData ? 0 : offsetByTick[tick]!),
        rail: isData ? 0 : 1,
        sign,
      });
    }
    if (toggles.size) throw new RangeError('Declared echo outside original lifetime idle exposure');
  }
  const positions = exposures.map((e) => e.scaledPosition),
    positionGap = positions.length ? Math.max(...positions) - Math.min(...positions) : 0;
  const requiredWork =
    exposures.length ** 2 *
      (2 * Math.ceil(Math.log2(positionGap + 1)) +
        2 * Math.ceil(Math.log2(timing.cycleTicks + 1)) +
        4) +
    ids.length ** 2 +
    timing.cycleTicks * ids.length;
  if (requiredWork > r.maximumCovarianceWork)
    return { status: 'rail-phase-covariance-work-withheld' as const, scope, certificate: null };
  const power = (v: SignedRational) => {
    const cache = new Map<number, SignedRational>([[0, one]]);
    return (k: number) => {
      const found = cache.get(k);
      if (found) return found;
      let n = k,
        base = v,
        acc = one;
      while (n > 0) {
        if (n % 2 === 1) acc = a.mul(acc, base);
        n = Math.floor(n / 2);
        if (n > 0) base = a.mul(base, base);
      }
      cache.set(k, acc);
      return acc;
    };
  };
  const px = power(x),
    pt = power(z),
    py = [one, y];
  const grouped = ids.map((id) => exposures.filter((e) => e.qubitId === id));
  const cov = grouped.map((A) =>
    grouped.map((B) => {
      let sum = zero;
      for (const e of A)
        for (const h of B) {
          const kernel = a.mul(
            px(Math.abs(e.scaledPosition - h.scaledPosition)),
            a.mul(py[Math.abs(e.rail - h.rail)]!, pt(Math.abs(e.tick - h.tick))),
          );
          sum = a.add(sum, a.scale(kernel, BigInt(e.sign * h.sign)));
        }
      return a.mul(sum, variance);
    }),
  );
  let full = zero,
    independent = zero;
  for (let i = 0; i < ids.length; i++)
    for (let j = 0; j < ids.length; j++) {
      const term = a.scale(
        cov[i]![j]!,
        BigInt(contrastMap.get(ids[i]!)! * contrastMap.get(ids[j]!)!),
      );
      full = a.add(full, term);
      if (i === j) independent = a.add(independent, term);
    }
  if (full.n < 0n || independent.n < 0n)
    throw new Error('Original separable stationary kernel variance negative');
  const lower = a.f(full.n, 2n * (2n * full.d + full.n)),
    linear = a.scale(full, 1n, 4n),
    upper = a.sub(linear, a.f(1n, 2n)).n > 0n ? a.f(1n, 2n) : linear;
  return {
    status: 'certified-packed-spin-rail-correlated-idle-phase-ledger' as const,
    scope,
    certificate: {
      timingProof,
      timingReplay,
      qubitOrder: ids,
      exposures,
      covariance: cov.map((row) => row.map(serializeSignedRational)),
      requiredWork,
      contrastVariance: serializeSignedRational(full),
      independentSameMarginalVariance: serializeSignedRational(independent),
      gaussianCommutingPlusInfidelityLower: serializeSignedRational(lower),
      gaussianCommutingPlusInfidelityUpper: serializeSignedRational(upper),
      kernelPsdBySeparableAr1: true as const,
      actualCircuitNoiseEstablished: false as const,
      hardwareExecuted: false as const,
    },
  };
}
