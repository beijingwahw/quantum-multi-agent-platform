import { createHash } from 'node:crypto';
import {
  certifyQutritCssEncodedMagicInjection,
  type QutritCssEncodedMagicInjectionRequest,
} from './qutrit-css-encoded-magic-injection.js';
import {
  selectQutritEncodedMagicSupply,
  type QutritEncodedMagicSupplyRequest,
} from './qutrit-encoded-magic-supply.js';
export interface QutritEncodedInjectionScheduleRequest {
  readonly injection: QutritCssEncodedMagicInjectionRequest;
  readonly supply: Omit<QutritEncodedMagicSupplyRequest, 'injection' | 'demands'>;
  readonly events: ReadonlyArray<{
    readonly id: string;
    readonly dataBlockId: string;
    readonly startTick: number;
  }>;
  /** Dedicated capacity per injection; no shared controller scheduling claim. */
  readonly perInjectionMaximumParallelGates: number;
  readonly perInjectionMaximumActiveQutrits: number;
  readonly maximumConcurrentInjections: number;
  readonly declaredLogicalMeasurementTicks: number;
}
/** Actual verified encoded injection branch resources reserve a conservative
 * worst-branch schedule and exactly one typed ideal magic resource at each
 * start. Disjoint data-block occupancy and declared dedicated capacity
 * are checked; factory/measurement physical implementation is not assumed. */
export function certifyQutritEncodedInjectionSchedule(
  input: QutritEncodedInjectionScheduleRequest,
) {
  const r = structuredClone(input),
    safe = (v: number, hi: number) => Number.isSafeInteger(v) && v >= 1 && v <= hi;
  if (
    !safe(r.events.length, 100000) ||
    !safe(r.perInjectionMaximumParallelGates, 100000) ||
    !safe(r.perInjectionMaximumActiveQutrits, 100000) ||
    !safe(r.maximumConcurrentInjections, 100000) ||
    !safe(r.declaredLogicalMeasurementTicks, 1000000000)
  )
    throw new RangeError('Invalid bounded encoded qutrit injection schedule');
  const injection = certifyQutritCssEncodedMagicInjection(r.injection),
    scope =
      'verified-encoded-qutrit-injection-worst-branch-dedicated-capacity-and-typed-supply-schedule' as const;
  if (injection.certificate === null)
    return { status: 'injection-proof-withheld' as const, scope, certificate: null };
  const sumCap = Math.min(
      r.perInjectionMaximumParallelGates,
      Math.floor(r.perInjectionMaximumActiveQutrits / 2),
    ),
    singleCap = Math.min(r.perInjectionMaximumParallelGates, r.perInjectionMaximumActiveQutrits);
  if (sumCap < 1) return { status: 'sum-capacity-refused' as const, scope, certificate: null };
  const sumLayers = Math.ceil(injection.certificate.physicalSumPairs / sumCap);
  const branches = injection.certificate.branchLedgers.map((b) => {
    const phase = r.injection.dataPhaseSitePowers.filter(
        (v) => (v * b.centeredPhasePower) % 3 !== 0,
      ).length,
      z = b.physicalZPowers.filter((v) => v !== 0).length;
    if (phase + z !== b.physicalRecoveryGateCount)
      throw new Error('Encoded injection branch resource mismatch');
    return {
      outcome: b.outcome,
      phaseLayers: Math.ceil(phase / singleCap),
      zLayers: Math.ceil(z / singleCap),
    };
  });
  const recoveryLayers = Math.max(...branches.map((b) => b.phaseLayers + b.zLayers)),
    duration = sumLayers + r.declaredLogicalMeasurementTicks + recoveryLayers;
  const seen = new Set<string>(),
    lastByBlock = new Map<string, number>(),
    sweep: Array<{ tick: number; delta: number }> = [],
    events = [];
  let prior = 0;
  for (const e of r.events) {
    if (
      typeof e.id !== 'string' ||
      !e.id.trim() ||
      e.id.length > 256 ||
      seen.has(e.id) ||
      typeof e.dataBlockId !== 'string' ||
      !e.dataBlockId.trim() ||
      e.dataBlockId.length > 256 ||
      !Number.isSafeInteger(e.startTick) ||
      e.startTick < prior ||
      !Number.isSafeInteger(e.startTick + duration)
    )
      throw new RangeError('Invalid chronological qutrit injection demand');
    seen.add(e.id);
    prior = e.startTick;
    if (e.startTick < (lastByBlock.get(e.dataBlockId) ?? 0))
      return { status: 'data-block-overlap-refused' as const, scope, certificate: null };
    const endTick = e.startTick + duration;
    lastByBlock.set(e.dataBlockId, endTick);
    sweep.push({ tick: e.startTick, delta: 1 }, { tick: endTick, delta: -1 });
    events.push({ ...e, endTick });
  }
  let active = 0,
    peak = 0;
  for (const s of sweep.sort((a, b) => a.tick - b.tick || a.delta - b.delta)) {
    active += s.delta;
    peak = Math.max(peak, active);
  }
  if (active !== 0) throw new Error('Qutrit injection occupancy sweep mismatch');
  if (peak > r.maximumConcurrentInjections)
    return { status: 'dedicated-concurrency-capacity-refused' as const, scope, certificate: null };
  const supply = selectQutritEncodedMagicSupply({
    ...r.supply,
    injection: r.injection,
    demands: events.map((e) => ({ id: e.id, releaseTick: e.startTick, deadlineTick: e.startTick })),
  });
  if (supply.certificate === null)
    return { status: 'typed-supply-proof-withheld' as const, scope, certificate: null };
  return {
    status:
      supply.certificate.selected === null
        ? ('supply-deadline-refused' as const)
        : ('certified-scheduled-injection-demand' as const),
    scope,
    certificate: {
      scheduleDigest: createHash('sha256')
        .update(JSON.stringify([injection.certificate.injectionDigest, r, events, branches]))
        .digest('hex'),
      injectionDigest: injection.certificate.injectionDigest,
      branches,
      sumLayers,
      declaredMeasurementTicks: r.declaredLogicalMeasurementTicks,
      worstRecoveryLayers: recoveryLayers,
      worstDurationTicks: duration,
      events,
      peakConcurrentInjections: peak,
      declaredDataResidentQutrits: lastByBlock.size * r.injection.dataCode.physicalQudits,
      peakReservedResourceQutrits: peak * r.injection.resourceCode.physicalQudits,
      supply: supply.certificate,
      empiricalHardwareClaimAllowed: false as const,
    },
  };
}
