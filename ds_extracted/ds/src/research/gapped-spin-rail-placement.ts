import { createHash } from 'node:crypto';
export interface GappedSpinRailPlacementRequest {
  readonly dataIds: readonly string[];
  readonly eligibleDataColumns: readonly number[];
  readonly conveyorRails: ReadonlyArray<{
    readonly id: string;
    readonly checkIds: readonly string[];
    readonly eligibleCheckSlots: readonly number[];
  }>;
  readonly interactions: ReadonlyArray<{
    readonly id: string;
    readonly dataId: string;
    readonly checkId: string;
  }>;
  readonly maximumWidth: number;
  readonly maximumAllocatedDots: number;
  readonly maximumAbsoluteOffset: number;
  readonly maximumPlacements: number;
  readonly maximumWork: number;
}
type Placement = {
  dataColumns: number[];
  checkSlots: number[][];
  dataRailSpan: number;
  railSpans: Array<{
    railId: string;
    minSlot: number;
    maxSlot: number;
    minimumOffset: number;
    maximumOffset: number;
    allocatedDots: number;
  }>;
  offsets: Array<{ interactionId: string; railId: string; offset: number }>;
  leftmost: number;
  rightmost: number;
  width: number;
  allocatedDots: number;
  largestOffset: number;
  totalOffsetSweep: number;
};
/** Exact finite injective gapped placement on original declared
 * coordinate domains. Account for every intermediate dot in the occupied
 * and swept span, not merely the number of assigned qubits. */
export function optimizeGappedSpinRailPlacement(input: GappedSpinRailPlacementRequest) {
  const r = structuredClone(input),
    scope = 'finite-declared-gapped-static-data-uniform-conveyor-rail-placement' as const;
  const safe = (x: number, min: number, max: number) =>
      Number.isSafeInteger(x) && x >= min && x <= max,
    id = (x: string) => typeof x === 'string' && x.trim().length > 0,
    domain = (x: readonly number[], needed: number) =>
      safe(x.length, needed, 12) &&
      new Set(x).size === x.length &&
      x.every((v) => safe(v, -32, 32));
  const checks = r.conveyorRails.flatMap((x) => x.checkIds),
    data = new Set(r.dataIds),
    check = new Set(checks);
  if (
    !safe(r.dataIds.length, 1, 8) ||
    !domain(r.eligibleDataColumns, r.dataIds.length) ||
    !safe(r.conveyorRails.length, 1, 2) ||
    r.conveyorRails.some(
      (x) =>
        !id(x.id) ||
        !safe(x.checkIds.length, 1, 8) ||
        !domain(x.eligibleCheckSlots, x.checkIds.length),
    ) ||
    new Set(r.conveyorRails.map((x) => x.id)).size !== r.conveyorRails.length ||
    data.size !== r.dataIds.length ||
    check.size !== checks.length ||
    r.dataIds.some((x) => !id(x) || check.has(x)) ||
    checks.some((x) => !id(x)) ||
    !safe(r.interactions.length, 1, 128) ||
    new Set(r.interactions.map((x) => x.id)).size !== r.interactions.length ||
    new Set(r.interactions.map((x) => JSON.stringify([x.dataId, x.checkId]))).size !==
      r.interactions.length ||
    r.interactions.some((x) => !id(x.id) || !data.has(x.dataId) || !check.has(x.checkId)) ||
    r.dataIds.some((x) => !r.interactions.some((e) => e.dataId === x)) ||
    checks.some((x) => !r.interactions.some((e) => e.checkId === x)) ||
    !safe(r.maximumWidth, 1, 128) ||
    !safe(r.maximumAllocatedDots, 1, 384) ||
    !safe(r.maximumAbsoluteOffset, 0, 64) ||
    !safe(r.maximumPlacements, 1, 1000000) ||
    !safe(r.maximumWork, 1, 100000000)
  )
    throw new RangeError('Invalid bounded original gapped rail placement domains');
  const permCount = (n: number, k: number) => {
    let p = 1n;
    for (let i = 0; i < k; i++) p *= BigInt(n - i);
    return p;
  };
  const total = r.conveyorRails.reduce(
      (s, x) => s * permCount(x.eligibleCheckSlots.length, x.checkIds.length),
      permCount(r.eligibleDataColumns.length, r.dataIds.length),
    ),
    work = total * BigInt(r.interactions.length + r.dataIds.length + checks.length + 16);
  if (total > BigInt(r.maximumPlacements) || work > BigInt(r.maximumWork))
    return { status: 'gapped-rail-placement-work-withheld' as const, scope, certificate: null };
  function* injective(
    domain: readonly number[],
    k: number,
    used: number[] = [],
  ): Generator<number[]> {
    if (used.length === k) {
      yield used;
      return;
    }
    for (const value of domain)
      if (!used.includes(value)) yield* injective(domain, k, [...used, value]);
  }
  const dataIndex = new Map(r.dataIds.map((id, i) => [id, i])),
    checkIndex = new Map(
      r.conveyorRails.flatMap((rail, i) => rail.checkIds.map((id, j) => [id, { i, j }] as const)),
    );
  const objective = (p: Placement) => [
      p.width,
      p.allocatedDots,
      p.largestOffset,
      p.totalOffsetSweep,
      ...p.dataColumns,
      ...p.checkSlots.flat(),
    ],
    less = (x: readonly number[], y: readonly number[]) => {
      for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i]! < y[i]!;
      return false;
    };
  const best: { value: Placement | null } = { value: null };
  let examined = 0,
    eligible = 0;
  const assess = (dataColumns: number[], checkSlots: number[][]) => {
    examined++;
    const offsets = r.interactions.map((e) => {
      const q = dataIndex.get(e.dataId)!,
        { i, j } = checkIndex.get(e.checkId)!;
      return {
        interactionId: e.id,
        railId: r.conveyorRails[i]!.id,
        offset: dataColumns[q]! - checkSlots[i]![j]!,
      };
    });
    const dataMin = Math.min(...dataColumns),
      dataMax = Math.max(...dataColumns),
      dataRailSpan = dataMax - dataMin + 1;
    const railSpans = r.conveyorRails.map((r, i) => {
      const minSlot = Math.min(...checkSlots[i]!),
        maxSlot = Math.max(...checkSlots[i]!),
        values = offsets.filter((x) => x.railId === r.id).map((x) => x.offset),
        minimumOffset = Math.min(0, ...values),
        maximumOffset = Math.max(0, ...values);
      return {
        railId: r.id,
        minSlot,
        maxSlot,
        minimumOffset,
        maximumOffset,
        allocatedDots: maxSlot - minSlot + 1 + maximumOffset - minimumOffset,
      };
    });
    const leftmost = Math.min(dataMin, ...railSpans.map((x) => x.minSlot + x.minimumOffset)),
      rightmost = Math.max(dataMax, ...railSpans.map((x) => x.maxSlot + x.maximumOffset)),
      width = rightmost - leftmost + 1,
      allocatedDots = dataRailSpan + railSpans.reduce((s, x) => s + x.allocatedDots, 0),
      largestOffset = Math.max(...offsets.map((x) => Math.abs(x.offset))),
      totalOffsetSweep = railSpans.reduce((s, x) => s + x.maximumOffset - x.minimumOffset, 0);
    if (
      width > r.maximumWidth ||
      allocatedDots > r.maximumAllocatedDots ||
      largestOffset > r.maximumAbsoluteOffset
    )
      return;
    eligible++;
    const p = {
      dataColumns,
      checkSlots,
      dataRailSpan,
      railSpans,
      offsets,
      leftmost,
      rightmost,
      width,
      allocatedDots,
      largestOffset,
      totalOffsetSweep,
    };
    if (!best.value || less(objective(p), objective(best.value))) best.value = p;
  };
  const visit = (d: number[], rails: number[][]) => {
    if (rails.length === r.conveyorRails.length) {
      assess(d, rails);
      return;
    }
    const rail = r.conveyorRails[rails.length]!;
    for (const s of injective(rail.eligibleCheckSlots, rail.checkIds.length))
      visit(d, [...rails, s]);
  };
  for (const d of injective(r.eligibleDataColumns, r.dataIds.length)) visit(d, []);
  if (examined !== Number(total))
    throw new Error('Original full gapped placement population incomplete');
  if (!best.value)
    return { status: 'no-declared-gapped-spin-rail-placement' as const, scope, certificate: null };
  const placement = best.value,
    artifactDigest = createHash('sha256')
      .update(JSON.stringify([r, placement, examined, eligible]))
      .digest('hex');
  return {
    status: 'certified-optimal-declared-gapped-spin-rail-placement' as const,
    scope,
    certificate: {
      placement,
      enumeratedPlacements: examined,
      admissiblePlacements: eligible,
      artifactDigest,
      unrestrictedLayoutOptimumEstablished: false as const,
      circuitDistanceEstablished: false as const,
      hardwareExecuted: false as const,
    },
  };
}
