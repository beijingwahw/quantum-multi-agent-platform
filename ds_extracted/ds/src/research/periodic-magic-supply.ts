import { createHash } from 'node:crypto';
/** Exact FIFO demand service under homogeneous periodic magic-state
 * supply, explicit startup and bounded storage. Excess supply can be
 * consumed directly at its production tick; leftovers are discarded.
 * This is a declared integer trace, not a factory physical design. */
export interface PeriodicMagicSupplyRequest {
  readonly contextId: string;
  readonly factories: number;
  readonly firstReleaseTick: number;
  readonly periodTicks: number;
  readonly bufferCapacity: number;
  readonly initialStored: number;
  readonly physicalQubitsPerFactory: number;
  readonly demands: ReadonlyArray<{
    readonly id: string;
    readonly releaseTick: number;
    readonly deadlineTick: number;
    readonly states: number;
  }>;
}
const pos = (n: number) => Number.isSafeInteger(n) && n > 0;
const nonneg = (n: number) => Number.isSafeInteger(n) && n >= 0;
const isArray = (x: unknown): boolean => Array.isArray(x);
const ceil = (a: bigint, b: bigint) => (a + b - 1n) / b;
function admit(r: PeriodicMagicSupplyRequest) {
  if (
    typeof r.contextId !== 'string' ||
    !r.contextId.trim() ||
    !pos(r.factories) ||
    !nonneg(r.firstReleaseTick) ||
    !pos(r.periodTicks) ||
    !nonneg(r.bufferCapacity) ||
    !nonneg(r.initialStored) ||
    r.initialStored > r.bufferCapacity ||
    !pos(r.physicalQubitsPerFactory) ||
    !isArray(r.demands) ||
    r.demands.length < 1 ||
    r.demands.length > 100000
  )
    throw new RangeError('Invalid bounded periodic magic supply');
  let prior = 0;
  const seen = new Set<string>();
  const demands = Array.from(r.demands, (d) => {
    const raw: unknown = d;
    if (
      raw === null ||
      typeof raw !== 'object' ||
      typeof d.id !== 'string' ||
      !d.id.trim() ||
      seen.has(d.id) ||
      !nonneg(d.releaseTick) ||
      d.releaseTick < prior ||
      !nonneg(d.deadlineTick) ||
      d.deadlineTick < d.releaseTick ||
      !pos(d.states)
    )
      throw new RangeError('Invalid chronological magic demand');
    seen.add(d.id);
    prior = d.releaseTick;
    return { id: d.id, releaseTick: d.releaseTick, deadlineTick: d.deadlineTick, states: d.states };
  });
  return {
    contextId: r.contextId,
    factories: r.factories,
    firstReleaseTick: r.firstReleaseTick,
    periodTicks: r.periodTicks,
    bufferCapacity: r.bufferCapacity,
    initialStored: r.initialStored,
    physicalQubitsPerFactory: r.physicalQubitsPerFactory,
    demands,
  };
}
export function evaluatePeriodicMagicSupply(input: PeriodicMagicSupplyRequest) {
  const r = admit(input),
    F = BigInt(r.factories),
    P = BigInt(r.periodTicks),
    B = BigInt(r.bufferCapacity);
  let now = 0n,
    next = BigInt(r.firstReleaseTick),
    stock = BigInt(r.initialStored),
    generated = 0n,
    discarded = 0n,
    consumed = 0n,
    peakStored = stock,
    periods = 0n;
  const store = () => {
    if (stock > B) {
      discarded += stock - B;
      stock = B;
    }
    if (stock > peakStored) peakStored = stock;
  };
  const release = (events: bigint) => {
    generated += events * F;
    stock += events * F;
    periods += events;
    next += events * P;
  };
  const rows = r.demands.map((d) => {
    const t = BigInt(d.releaseTick),
      need = BigInt(d.states);
    // No pending released demand between now and t. Bulk advances through
    // all idle release periods before t; no loop proportional to time.
    if (t > now) {
      store();
      if (next < t) {
        release(ceil(t - next, P));
        store();
      }
      now = t;
    }
    if (next === now) release(1n);
    if (stock < need) {
      const missing = need - stock,
        events = ceil(missing, F);
      now = next + (events - 1n) * P;
      release(events);
    }
    stock -= need;
    consumed += need;
    return {
      id: d.id,
      releaseTick: d.releaseTick,
      deadlineTick: d.deadlineTick,
      states: d.states,
      completionTick: now.toString(),
      latenessTicks: (now > BigInt(d.deadlineTick) ? now - BigInt(d.deadlineTick) : 0n).toString(),
      metDeadline: now <= BigInt(d.deadlineTick),
    };
  });
  store();
  if (BigInt(r.initialStored) + generated !== consumed + stock + discarded)
    throw new Error('Magic supply conservation invariant failed');
  const physicalQubits = F * BigInt(r.physicalQubitsPerFactory);
  return {
    modelDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
    eligible: rows.every((d) => d.metDeadline),
    demands: rows,
    factories: r.factories,
    lastCompletionTick: now.toString(),
    factoryPhysicalQubits: physicalQubits.toString(),
    factoryQubitTicks: (physicalQubits * now).toString(),
    producedStates: generated.toString(),
    consumedStates: consumed.toString(),
    discardedStates: discarded.toString(),
    finalStored: stock.toString(),
    peakStored: peakStored.toString(),
    releasedPeriods: periods.toString(),
    scope: 'declared-periodic-fifo-supply-with-direct-consumption' as const,
  };
}
/** Same periodic release times and larger cohort weakly dominate every
 * smaller cohort: FIFO would never need to wait for an earlier unmet demand
 * by adding states. Replay minimal adjacent cohort rather than an average. */
export function selectMinimumPeriodicMagicFactories(
  r: Omit<PeriodicMagicSupplyRequest, 'factories'>,
  maxFactories: number,
) {
  if (!pos(maxFactories) || maxFactories > 1000000)
    throw new RangeError('Invalid maximum factory census');
  let lo = 1,
    hi = maxFactories,
    probes = 1;
  const largest = evaluatePeriodicMagicSupply({ ...r, factories: hi });
  if (!largest.eligible)
    return {
      status: 'no-feasible-cohort-within-cap' as const,
      maximum: largest,
      selected: null,
      smaller: null,
      probes,
    };
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    const v = evaluatePeriodicMagicSupply({ ...r, factories: mid });
    probes++;
    if (v.eligible) hi = mid;
    else lo = mid + 1;
  }
  const selected = evaluatePeriodicMagicSupply({ ...r, factories: lo });
  probes++;
  const smaller = lo === 1 ? null : evaluatePeriodicMagicSupply({ ...r, factories: lo - 1 });
  if (smaller !== null) probes++;
  if (!selected.eligible || smaller?.eligible)
    throw new Error('Periodic supply minimum cohort invariant failed');
  return {
    status: 'minimum-feasible-cohort' as const,
    maximum: largest,
    selected,
    smaller,
    probes,
  };
}
