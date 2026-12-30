/** QShell-inspired loaded-service admission, arXiv:2612.46409v1 §4.7/5.3.
 * Conservative serial round-robin model: one outstanding record per isolated
 * context, guaranteed minimum service-arrival gap, declared worst-case tick
 * bounds. Existing and inactive fallback routes reserve real capacity.
 * Not a hardware timing measurement or FPGA implementation. */
import { createHash } from 'node:crypto';
export interface QShellResourceVector {
  readonly lut: number;
  readonly bram: number;
  readonly dsp: number;
  readonly cpu: number;
}
export interface QShellDevice {
  readonly id: string;
  readonly target: string;
  readonly available: QShellResourceVector;
}
export interface QShellServiceContract {
  readonly id: string;
  readonly imageDigest: string;
  readonly deviceId: string;
  readonly target: string;
  readonly slotId: string;
  readonly family: string;
  readonly code: string;
  readonly distance: number;
  readonly syndromeSchema: string;
  readonly correctionSchema: string;
  readonly reachableEndpoints: readonly string[];
  readonly maxPayloadBits: number;
  readonly maxContexts: number;
  readonly maxQueueRecords: number;
  readonly contextIsolation: 'exclusive' | 'stateless' | 'private';
  readonly readyTick: number;
  readonly serviceTicks: number;
  readonly resources: QShellResourceVector;
}
export interface QShellRoute {
  readonly primaryServiceId: string;
  readonly routeInTicks: number;
  readonly routeOutTicks: number;
  readonly fallback?: {
    readonly serviceId: string;
    readonly activationCutoffTicks: number;
    readonly routeInTicks: number;
    readonly routeOutTicks: number;
  };
}
export interface QShellContext {
  readonly id: string;
  readonly code: string;
  readonly distance: number;
  readonly allowedFamilies: readonly string[];
  readonly syndromeSchema: string;
  readonly correctionSchema: string;
  readonly sourceEndpoint: string;
  readonly correctionEndpoint: string;
  readonly payloadBits: number;
  readonly firstRecordTick: number;
  readonly minServiceArrivalGapTicks: number;
  readonly decodingDeadlineTicks: number;
  readonly route: QShellRoute;
}
export interface QShellReservationRequest {
  readonly contextId: string;
  readonly tickUnit: string;
  readonly schedulingModel: 'serial-round-robin-one-outstanding-record';
  readonly devices: readonly QShellDevice[];
  readonly services: readonly QShellServiceContract[];
  readonly contexts: readonly QShellContext[];
}
const keys = ['lut', 'bram', 'dsp', 'cpu'] as const;
const nonneg = (x: number) => Number.isSafeInteger(x) && x >= 0;
const pos = (x: number) => Number.isSafeInteger(x) && x > 0;
const valid = (s: string) => typeof s === 'string' && !!s.trim() && s.length <= 256;
export function evaluateQShellReservations(input: QShellReservationRequest) {
  const r = structuredClone(input);
  const model: unknown = r.schedulingModel;
  if (
    model !== 'serial-round-robin-one-outstanding-record' ||
    !valid(r.contextId) ||
    !valid(r.tickUnit) ||
    r.devices.length < 1 ||
    r.devices.length > 256 ||
    r.services.length > 256 ||
    r.contexts.length > 512
  )
    throw new RangeError('Invalid bounded QShell reservation context');
  const devices = new Map<string, QShellDevice>(),
    services = new Map<string, QShellServiceContract>();
  const totals = new Map<string, Record<(typeof keys)[number], bigint>>();
  for (const d of r.devices) {
    if (
      !valid(d.id) ||
      !valid(d.target) ||
      devices.has(d.id) ||
      keys.some((k) => !nonneg(d.available[k]))
    )
      throw new RangeError('Invalid QShell device resource contract');
    devices.set(d.id, d);
    totals.set(d.id, { lut: 0n, bram: 0n, dsp: 0n, cpu: 0n });
  }
  const slots = new Set<string>();
  for (const s of r.services) {
    const d = devices.get(s.deviceId),
      slot = JSON.stringify([s.deviceId, s.slotId]);
    if (
      !valid(s.target) ||
      d?.target !== s.target ||
      services.has(s.id) ||
      slots.has(slot) ||
      ![
        s.id,
        s.imageDigest,
        s.slotId,
        s.family,
        s.code,
        s.syndromeSchema,
        s.correctionSchema,
      ].every(valid) ||
      !s.reachableEndpoints.every(valid) ||
      new Set(s.reachableEndpoints).size !== s.reachableEndpoints.length ||
      ![s.distance, s.maxPayloadBits, s.maxContexts, s.maxQueueRecords, s.serviceTicks].every(
        pos,
      ) ||
      !nonneg(s.readyTick) ||
      !['exclusive', 'stateless', 'private'].includes(s.contextIsolation) ||
      keys.some((k) => !nonneg(s.resources[k]))
    )
      throw new RangeError('Invalid QShell loaded service contract or occupied slot');
    slots.add(slot);
    services.set(s.id, s);
    for (const k of keys) totals.get(d.id)![k] += BigInt(s.resources[k]);
  }
  const reservations = new Map<string, number>(),
    ids = new Set<string>();
  for (const c of r.contexts) {
    if (
      ![
        c.id,
        c.code,
        c.syndromeSchema,
        c.correctionSchema,
        c.sourceEndpoint,
        c.correctionEndpoint,
      ].every(valid) ||
      ids.has(c.id) ||
      c.allowedFamilies.length < 1 ||
      !c.allowedFamilies.every(valid) ||
      ![c.distance, c.payloadBits, c.minServiceArrivalGapTicks, c.decodingDeadlineTicks].every(
        pos,
      ) ||
      !nonneg(c.firstRecordTick) ||
      ![c.route.routeInTicks, c.route.routeOutTicks].every(nonneg)
    )
      throw new RangeError('Invalid virtual decoder context');
    ids.add(c.id);
    const f = c.route.fallback;
    if (
      f &&
      (!services.has(f.serviceId) ||
        f.serviceId === c.route.primaryServiceId ||
        ![f.activationCutoffTicks, f.routeInTicks, f.routeOutTicks].every(nonneg))
    )
      throw new RangeError('Invalid distinct fallback reservation');
    if (!services.has(c.route.primaryServiceId)) throw new RangeError('Unknown primary service');
    for (const id of [c.route.primaryServiceId, ...(f ? [f.serviceId] : [])])
      reservations.set(id, (reservations.get(id) ?? 0) + 1);
  }
  const deviceReports = r.devices.map((d) => {
    const used = totals.get(d.id)!;
    const withinCapacity = keys.every((k) => used[k] <= BigInt(d.available[k]));
    return {
      id: d.id,
      resources: Object.fromEntries(keys.map((k) => [k, used[k].toString()])),
      withinCapacity,
    };
  });
  function evaluate(
    c: QShellContext,
    serviceId: string,
    inTicks: number,
    outTicks: number,
    activation: number,
  ) {
    const s = services.get(serviceId)!,
      n = reservations.get(serviceId)!;
    const reasons: string[] = [];
    if (
      s.code !== c.code ||
      s.distance !== c.distance ||
      !c.allowedFamilies.includes(s.family) ||
      s.syndromeSchema !== c.syndromeSchema ||
      s.correctionSchema !== c.correctionSchema ||
      c.payloadBits > s.maxPayloadBits ||
      !s.reachableEndpoints.includes(c.sourceEndpoint) ||
      !s.reachableEndpoints.includes(c.correctionEndpoint)
    )
      reasons.push('incompatible-service');
    if (s.readyTick > c.firstRecordTick) reasons.push('service-not-ready');
    if (n > s.maxContexts || n > s.maxQueueRecords || (n > 1 && s.contextIsolation === 'exclusive'))
      reasons.push('context-or-queue-capacity');
    if (!deviceReports.find((d) => d.id === s.deviceId)!.withinCapacity)
      reasons.push('device-resource-capacity');
    const service = BigInt(s.serviceTicks),
      cycle = BigInt(n) * service;
    const queue = (BigInt(n) - 1n) * service;
    const latency = BigInt(activation) + BigInt(inTicks) + queue + service + BigInt(outTicks);
    if (cycle > BigInt(c.minServiceArrivalGapTicks)) reasons.push('throughput');
    if (latency >= BigInt(c.decodingDeadlineTicks)) reasons.push('deadline');
    return {
      serviceId,
      reservedContexts: n,
      queueTicks: queue.toString(),
      latencyTicks: latency.toString(),
      reasons,
      admitted: reasons.length === 0,
    };
  }
  const rows = r.contexts.map((c) => {
    const p = evaluate(c, c.route.primaryServiceId, c.route.routeInTicks, c.route.routeOutTicks, 0);
    const f = c.route.fallback;
    const fallback = f
      ? evaluate(c, f.serviceId, f.routeInTicks, f.routeOutTicks, f.activationCutoffTicks)
      : null;
    return {
      id: c.id,
      primary: p,
      fallback,
      admitted: p.admitted && (fallback === null || fallback.admitted),
    };
  });
  return {
    digest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
    devices: deviceReports,
    contexts: rows,
    admitted: deviceReports.every((x) => x.withinCapacity) && rows.every((x) => x.admitted),
    scope: 'declared-bound-loaded-round-robin-services-not-fpga-measurement' as const,
  };
}
