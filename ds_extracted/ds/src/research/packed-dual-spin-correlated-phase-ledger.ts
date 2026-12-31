import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import {
  optimizePackedDualSpinConveyorTiming,
  type PackedDualSpinConveyorTimingRequest,
} from './packed-dual-spin-conveyor-timing.js';
import { verifyPackedDualSpinConveyorTiming } from './packed-dual-spin-conveyor-timing-replay.js';
import type { PackedSpinRailCorrelatedPhaseLedgerRequest } from './packed-spin-rail-correlated-phase-ledger.js';
export interface PackedDualSpinCorrelatedPhaseLedgerRequest extends Omit<
  PackedSpinRailCorrelatedPhaseLedgerRequest,
  'timing'
> {
  readonly timing: PackedDualSpinConveyorTimingRequest;
}
type Exposure = {
  qubitId: string;
  tick: number;
  scaledPosition: number;
  rail: number;
  sign: number;
};
/** Two independent conveyor offsets on either side of the data rail.
 * Evaluate an explicit separable discrete stationary covariance on actual
 * signed idle sample trajectories, not a calibrated continuous device. */
export function certifyPackedDualSpinCorrelatedPhaseLedger(
  input: PackedDualSpinCorrelatedPhaseLedgerRequest,
) {
  const r = structuredClone(input),
    scope =
      'finite-declared-discrete-dual-conveyor-spatiotemporal-commuting-idle-phase-ledger' as const,
    t = r.timing,
    placement = t.readouts[0].placement;
  const safe = (x: number, min: number, max: number) =>
    Number.isSafeInteger(x) && x >= min && x <= max;
  if (
    !safe(r.maximumIndependentTimingWork, 1, 100000000) ||
    !safe(r.maximumSampleTicks, 1, 512) ||
    !safe(r.maximumExposures, 1, 5000) ||
    !safe(r.maximumCovarianceWork, 1, 100000000) ||
    r.echoToggles.length > 5000
  )
    throw new RangeError('Invalid bounded dual conveyor phase ledger');
  const timingProof = optimizePackedDualSpinConveyorTiming(t),
    timingReplay = verifyPackedDualSpinConveyorTiming(
      t,
      timingProof,
      r.maximumIndependentTimingWork,
    );
  if (!timingProof.certificate || !timingReplay.certificate)
    return { status: 'dual-rail-phase-timing-proof-withheld' as const, scope, certificate: null };
  const timing = timingReplay.certificate.timing,
    placed =
      timingProof.certificate.readoutProofs[0]!.certificate?.placementReplay.certificate?.placement;
  if (!placed) throw new Error('Original dual packed placement proof missing');
  if (timing.cycleTicks > r.maximumSampleTicks)
    return { status: 'dual-rail-phase-sample-horizon-withheld' as const, scope, certificate: null };
  const data = placement.dataIds,
    checks = placement.conveyorRails.flatMap((rail) => rail.checkIds),
    ids = [...data, ...checks],
    contrast = new Map(r.contrast.map((x) => [x.qubitId, x.weight]));
  if (
    r.contrast.length !== ids.length ||
    contrast.size !== ids.length ||
    ids.some((id) => !contrast.has(id)) ||
    r.contrast.some((x) => !safe(x.weight, -16, 16)) ||
    r.contrast.every((x) => x.weight === 0) ||
    r.echoToggles.some(
      (x) => !ids.includes(x.qubitId) || !safe(x.tick, 0, timing.cycleTicks - 1),
    ) ||
    new Set(r.echoToggles.map((x) => JSON.stringify([x.qubitId, x.tick]))).size !==
      r.echoToggles.length
  )
    throw new RangeError('Invalid original dual contrast or echo eligibility');
  const a = boundedComplexRational(r.maxRationalBits),
    f = (x: { numerator: number | string; denominator: number | string }) =>
      a.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    rx = f(r.rhoPosition),
    ry = f(r.rhoRail),
    rt = f(r.rhoTime),
    variance = f(r.stationarySampleVariance),
    zero = a.f(0n),
    one = a.f(1n);
  if ([rx, ry, rt].some((v) => v.n > v.d || v.n < -v.d) || variance.n < 0n)
    throw new RangeError('Invalid declared separable stationary covariance');
  const siteTicks = t.shuttleTicksPerSite,
    timeline = [Array<number>(timing.cycleTicks).fill(0), Array<number>(timing.cycleTicks).fill(0)];
  let cursor = 0,
    previous = [0, 0];
  const fill = (next: readonly number[], start: number, end: number) => {
    for (let rail = 0; rail < 2; rail++) {
      for (let tick = cursor; tick < start; tick++)
        timeline[rail]![tick] = previous[rail]! * siteTicks;
      const length = Math.abs(next[rail]! - previous[rail]!) * siteTicks,
        sign = Math.sign(next[rail]! - previous[rail]!);
      for (let tick = start; tick < end; tick++)
        timeline[rail]![tick] = previous[rail]! * siteTicks + sign * Math.min(length, tick - start);
    }
    cursor = end;
    previous = [...next];
  };
  for (const stop of timing.gateStops) fill(stop.offsets, stop.moveStartTick, stop.gateEndTick);
  for (const stop of timing.readoutStops)
    fill(stop.offsets, stop.moveStartTick, stop.measurementEndTick);
  fill([0, 0], cursor, timing.cycleTicks);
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
  for (const id of ids) {
    const di = data.indexOf(id),
      ri = di >= 0 ? -1 : placement.conveyorRails.findIndex((x) => x.checkIds.includes(id)),
      index = ri < 0 ? di : placement.conveyorRails[ri]!.checkIds.indexOf(id),
      slot = ri < 0 ? placed.dataColumns[index]! : placed.checkSlots[ri]![index]!,
      rail = ri < 0 ? 0 : ri === 0 ? -1 : 1;
    const life =
        ri < 0
          ? { firstGateTick: 0, readoutTick: timing.cycleTicks }
          : timing.checks.find((x) => x.checkId === id)!,
      toggles = new Set(r.echoToggles.filter((x) => x.qubitId === id).map((x) => x.tick));
    let sign = 1;
    for (let tick = life.firstGateTick; tick < life.readoutTick; tick++) {
      if (busy.get(id)!.has(tick)) {
        if (toggles.has(tick))
          throw new RangeError('Original dual echo toggle on active operation');
        continue;
      }
      if (toggles.has(tick)) {
        sign = -sign;
        toggles.delete(tick);
      }
      if (exposures.length >= r.maximumExposures)
        return {
          status: 'dual-rail-phase-exposure-cap-withheld' as const,
          scope,
          certificate: null,
        };
      exposures.push({
        qubitId: id,
        tick,
        scaledPosition: slot * siteTicks + (ri < 0 ? 0 : timeline[ri]![tick]!),
        rail,
        sign,
      });
    }
    if (toggles.size) throw new RangeError('Original dual echo outside idle lifetime');
  }
  const positions = exposures.map((e) => e.scaledPosition),
    gap = positions.length ? Math.max(...positions) - Math.min(...positions) : 0,
    work =
      exposures.length ** 2 *
        (2 * Math.ceil(Math.log2(gap + 1)) + 2 * Math.ceil(Math.log2(timing.cycleTicks + 1)) + 6) +
      ids.length ** 2 +
      timing.cycleTicks * ids.length;
  if (work > r.maximumCovarianceWork)
    return {
      status: 'dual-rail-phase-covariance-work-withheld' as const,
      scope,
      certificate: null,
    };
  const power = (v: SignedRational) => {
    const cache = new Map<number, SignedRational>([[0, one]]);
    return (k: number) => {
      const old = cache.get(k);
      if (old) return old;
      let b = v,
        n = k,
        value = one;
      while (n) {
        if (n % 2) value = a.mul(value, b);
        n = Math.floor(n / 2);
        if (n) b = a.mul(b, b);
      }
      cache.set(k, value);
      return value;
    };
  };
  const px = power(rx),
    py = power(ry),
    pt = power(rt),
    groups = ids.map((id) => exposures.filter((x) => x.qubitId === id));
  const covariance = groups.map((A) =>
    groups.map((B) => {
      let sum = zero;
      for (const e of A)
        for (const h of B)
          sum = a.add(
            sum,
            a.scale(
              a.mul(
                px(Math.abs(e.scaledPosition - h.scaledPosition)),
                a.mul(py(Math.abs(e.rail - h.rail)), pt(Math.abs(e.tick - h.tick))),
              ),
              BigInt(e.sign * h.sign),
            ),
          );
      return a.mul(sum, variance);
    }),
  );
  let full = zero,
    independent = zero;
  for (let i = 0; i < ids.length; i++)
    for (let j = 0; j < ids.length; j++) {
      const v = a.scale(
        covariance[i]![j]!,
        BigInt(contrast.get(ids[i]!)! * contrast.get(ids[j]!)!),
      );
      full = a.add(full, v);
      if (i === j) independent = a.add(independent, v);
    }
  if (full.n < 0n || independent.n < 0n)
    throw new Error('Original dual separable covariance negative');
  const lower = a.f(full.n, 2n * (2n * full.d + full.n)),
    linear = a.scale(full, 1n, 4n),
    upper = a.sub(linear, a.f(1n, 2n)).n > 0n ? a.f(1n, 2n) : linear;
  return {
    status: 'certified-packed-dual-spin-correlated-idle-phase-ledger' as const,
    scope,
    certificate: {
      timingProof,
      timingReplay,
      qubitOrder: ids,
      exposures,
      covariance: covariance.map((row) => row.map(serializeSignedRational)),
      requiredWork: work,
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
