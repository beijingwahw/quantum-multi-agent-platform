import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import { verifyPackedDualSpinConveyorTiming } from './packed-dual-spin-conveyor-timing-replay.js';
import type {
  PackedDualSpinCorrelatedPhaseLedgerRequest,
  certifyPackedDualSpinCorrelatedPhaseLedger,
} from './packed-dual-spin-correlated-phase-ledger.js';
export type PackedDualSpinCorrelatedPhaseLedgerReport = ReturnType<
  typeof certifyPackedDualSpinCorrelatedPhaseLedger
>;
/** Reconstruct every original idle sample from movement segments rather
 * than the producer tick-fill ledger, accumulate covariance over flattened
 * pairs, and independently check rational PSD Schur complements. */
export function verifyPackedDualSpinCorrelatedPhaseLedger(
  input: PackedDualSpinCorrelatedPhaseLedgerRequest,
  claimed: PackedDualSpinCorrelatedPhaseLedgerReport,
  maxIndependentWork: number,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    c = p.certificate,
    t = r.timing,
    placement = t.readouts[0].placement,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (!c) return { status: 'producer-withheld' as const, certificate: null };
  try {
    const safe = (x: number, min: number, max: number) =>
      Number.isSafeInteger(x) && x >= min && x <= max;
    if (
      !safe(r.maximumIndependentTimingWork, 1, 100000000) ||
      !safe(r.maximumSampleTicks, 1, 512) ||
      !safe(r.maximumExposures, 1, 5000) ||
      !safe(r.maximumCovarianceWork, 1, 100000000) ||
      !safe(maxIndependentWork, 1, 100000000) ||
      r.echoToggles.length > 5000
    )
      return mismatch('Original bounded phase sampling model invalid');
    const replay = verifyPackedDualSpinConveyorTiming(
      t,
      c.timingProof,
      r.maximumIndependentTimingWork,
    );
    if (
      !replay.certificate ||
      !c.timingProof.certificate ||
      JSON.stringify(replay) !== JSON.stringify(c.timingReplay)
    )
      return mismatch('Original packed timing independently withheld');
    const timing = replay.certificate.timing,
      placed =
        c.timingProof.certificate.readoutProofs[0]!.certificate?.placementReplay.certificate
          ?.placement;
    if (!placed || timing.cycleTicks > r.maximumSampleTicks)
      return mismatch('Original verified placement or sampling horizon missing');
    const data = placement.dataIds,
      check = placement.conveyorRails.flatMap((rail) => rail.checkIds),
      ids = [...data, ...check],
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
      return mismatch('Original contrast or echo population invalid');
    const a = boundedComplexRational(r.maxRationalBits),
      f = (x: { numerator: number | string; denominator: number | string }) =>
        a.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
      x = f(r.rhoPosition),
      y = f(r.rhoRail),
      z = f(r.rhoTime),
      variance = f(r.stationarySampleVariance),
      zero = a.f(0n),
      one = a.f(1n);
    if ([x, y, z].some((v) => v.n > v.d || v.n < -v.d) || variance.n < 0n)
      return mismatch('Original separable AR1 parameters invalid');
    const siteTicks = t.shuttleTicksPerSite,
      stops = [
        ...timing.gateStops.map((v) => ({ offsets: v.offsets, moveStartTick: v.moveStartTick })),
        ...timing.readoutStops.map((v) => ({ offsets: v.offsets, moveStartTick: v.moveStartTick })),
        {
          offsets: [0, 0],
          moveStartTick: timing.readoutStops[timing.readoutStops.length - 1]!.measurementEndTick,
        },
      ];
    const position = (tick: number, railIndex: number) => {
      let previous = 0;
      for (const stop of stops) {
        if (tick < stop.moveStartTick) return previous * siteTicks;
        const duration = Math.abs(stop.offsets[railIndex]! - previous) * siteTicks,
          elapsed = tick - stop.moveStartTick;
        if (elapsed < duration)
          return previous * siteTicks + Math.sign(stop.offsets[railIndex]! - previous) * elapsed;
        previous = stop.offsets[railIndex]!;
      }
      return previous * siteTicks;
    };
    const edges = new Map(placement.interactions.map((x) => [x.id, x])),
      exposures = [];
    for (const id of ids) {
      const di = data.indexOf(id),
        ri = di >= 0 ? -1 : placement.conveyorRails.findIndex((x) => x.checkIds.includes(id)),
        isData = ri < 0,
        index = isData ? di : placement.conveyorRails[ri]!.checkIds.indexOf(id),
        life = isData
          ? { firstGateTick: 0, readoutTick: timing.cycleTicks }
          : timing.checks.find((x) => x.checkId === id)!,
        slot = isData ? placed.dataColumns[index]! : placed.checkSlots[ri]![index]!;
      const toggles = r.echoToggles.filter((x) => x.qubitId === id).map((x) => x.tick),
        observed = new Set<number>();
      for (let tick = life.firstGateTick; tick < life.readoutTick; tick++) {
        const gateBusy = timing.gateStops.some(
          (s) =>
            tick >= s.gateStartTick &&
            tick < s.gateEndTick &&
            s.interactionIds.some((k) => {
              const e = edges.get(k)!;
              return e.checkId === id || e.dataId === id;
            }),
        );
        const basisBusy = timing.gateStops.some(
          (s) =>
            s.basisChanges.includes(id) &&
            tick >= s.gateStartTick - t.basisChangeTicks &&
            tick < s.gateStartTick,
        );
        const readoutBusy = timing.readoutStops.some(
          (s) =>
            s.checkIds.includes(id) &&
            tick >= s.measurementStartTick - t.readoutBasisTicks &&
            tick < s.measurementStartTick,
        );
        if (gateBusy || basisBusy || readoutBusy) continue;
        if (toggles.includes(tick)) observed.add(tick);
        if (exposures.length >= r.maximumExposures)
          return mismatch('Original exposure cap exceeded');
        exposures.push({
          qubitId: id,
          tick,
          scaledPosition: slot * siteTicks + (isData ? 0 : position(tick, ri)),
          rail: isData ? 0 : ri === 0 ? -1 : 1,
          sign: toggles.filter((x) => x <= tick).length % 2 ? -1 : 1,
        });
      }
      if (observed.size !== toggles.length)
        return mismatch('Original echo outside eligible idle exposure');
    }
    const positions = exposures.map((e) => e.scaledPosition),
      positionGap = positions.length ? Math.max(...positions) - Math.min(...positions) : 0,
      work =
        exposures.length ** 2 *
          (2 * Math.ceil(Math.log2(positionGap + 1)) +
            2 * Math.ceil(Math.log2(timing.cycleTicks + 1)) +
            6) +
        ids.length ** 2 +
        timing.cycleTicks * ids.length;
    const independentWork =
      work +
      ids.length ** 3 +
      timing.cycleTicks * ids.length * (timing.gateStops.length + timing.readoutStops.length + 1);
    if (work !== c.requiredWork || work > r.maximumCovarianceWork)
      return mismatch('Original covariance work cap or census differs');
    if (independentWork > maxIndependentWork)
      return {
        status: 'independent-dual-rail-phase-covariance-work-withheld' as const,
        certificate: null,
      };
    const power = (v: SignedRational) => {
      const cache = new Map<number, SignedRational>([
        [0, one],
        [1, v],
      ]);
      function pow(n: number): SignedRational {
        const old = cache.get(n);
        if (old) return old;
        const half = pow(Math.floor(n / 2)),
          sq = a.mul(half, half),
          value = n % 2 ? a.mul(sq, v) : sq;
        cache.set(n, value);
        return value;
      }
      return pow;
    };
    const px = power(x),
      pt = power(z),
      py = power(y),
      index = new Map(ids.map((id, i) => [id, i])),
      cov = ids.map(() => ids.map(() => zero));
    for (const e of exposures)
      for (const h of exposures) {
        const i = index.get(e.qubitId)!,
          j = index.get(h.qubitId)!,
          v = a.scale(
            a.mul(
              variance,
              a.mul(
                px(Math.abs(e.scaledPosition - h.scaledPosition)),
                a.mul(py(Math.abs(e.rail - h.rail)), pt(Math.abs(e.tick - h.tick))),
              ),
            ),
            BigInt(e.sign * h.sign),
          );
        cov[i]![j] = a.add(cov[i]![j]!, v);
      }
    // Exact Schur complements verify PSD as well as the kernel construction.
    const schur = cov.map((row) => [...row]);
    for (let k = 0; k < ids.length; k++) {
      const d = schur[k]![k]!;
      if (d.n < 0n) return mismatch('Original covariance not positive semidefinite');
      if (d.n === 0n) {
        if (schur[k]!.slice(k + 1).some((v) => v.n !== 0n))
          return mismatch('Original covariance zero pivot has nonzero coupling');
        continue;
      }
      for (let i = k + 1; i < ids.length; i++)
        for (let j = k + 1; j < ids.length; j++)
          schur[i]![j] = a.sub(
            schur[i]![j]!,
            a.scale(a.mul(schur[i]![k]!, schur[k]![j]!), d.d, d.n),
          );
    }
    let full = zero,
      independent = zero;
    for (let i = 0; i < ids.length; i++)
      for (let j = 0; j < ids.length; j++) {
        const v = a.scale(cov[i]![j]!, BigInt(contrast.get(ids[i]!)! * contrast.get(ids[j]!)!));
        full = a.add(full, v);
        if (i === j) independent = a.add(independent, v);
      }
    if (full.n < 0n || independent.n < 0n) return mismatch('Original contrast variance negative');
    const lower = a.f(full.n, 2n * (2n * full.d + full.n)),
      upper =
        a.sub(a.scale(full, 1n, 4n), a.f(1n, 2n)).n > 0n ? a.f(1n, 2n) : a.scale(full, 1n, 4n);
    if (
      !Object.is(p.status, 'certified-packed-dual-spin-correlated-idle-phase-ledger') ||
      !Object.is(
        p.scope,
        'finite-declared-discrete-dual-conveyor-spatiotemporal-commuting-idle-phase-ledger',
      ) ||
      JSON.stringify([
        c.qubitOrder,
        c.exposures,
        c.covariance,
        c.contrastVariance,
        c.independentSameMarginalVariance,
        c.gaussianCommutingPlusInfidelityLower,
        c.gaussianCommutingPlusInfidelityUpper,
        c.kernelPsdBySeparableAr1,
        c.actualCircuitNoiseEstablished,
        c.hardwareExecuted,
      ]) !==
        JSON.stringify([
          ids,
          exposures,
          cov.map((row) => row.map(serializeSignedRational)),
          serializeSignedRational(full),
          serializeSignedRational(independent),
          serializeSignedRational(lower),
          serializeSignedRational(upper),
          true,
          false,
          false,
        ])
    )
      return mismatch('Original discrete exposure, covariance or Gaussian bound differs');
    return {
      status: 'verified-packed-dual-spin-correlated-idle-phase-ledger' as const,
      certificate: {
        contrastVariance: serializeSignedRational(full),
        independentSameMarginalVariance: serializeSignedRational(independent),
        gaussianCommutingPlusInfidelityLower: serializeSignedRational(lower),
        gaussianCommutingPlusInfidelityUpper: serializeSignedRational(upper),
        covariancePsdVerified: true as const,
        actualCircuitNoiseEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
