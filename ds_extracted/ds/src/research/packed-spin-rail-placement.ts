import { createHash } from 'node:crypto';
export interface PackedSpinRailPlacementRequest {
  readonly dataIds: readonly string[];
  readonly conveyorRails: ReadonlyArray<{
    readonly id: string;
    readonly checkIds: readonly string[];
  }>;
  readonly interactions: ReadonlyArray<{
    readonly id: string;
    readonly dataId: string;
    readonly checkId: string;
  }>;
  readonly maximumWidth: number;
  readonly maximumPackedDotCount: number;
  readonly maximumPlacements: number;
  readonly maximumWork: number;
}
type Placement = {
  dataColumns: number[];
  checkSlots: number[][];
  offsets: Array<{ interactionId: string; railId: string; offset: number }>;
  railSpans: Array<{
    railId: string;
    minimumOffset: number;
    maximumOffset: number;
    packedDots: number;
  }>;
  leftmost: number;
  rightmost: number;
  width: number;
  packedDotCount: number;
  largestOffset: number;
  totalOffsetSweep: number;
};
/** Exact bounded packed permutation placement for one static data rail
 * and one or two independent uniformly translated conveyor rails. */
export function optimizePackedSpinRailPlacement(input: PackedSpinRailPlacementRequest) {
  const r = structuredClone(input),
    scope = 'finite-packed-static-data-and-uniform-conveyor-rail-placement' as const;
  const safe = (x: number, min: number, max: number) =>
      Number.isSafeInteger(x) && x >= min && x <= max,
    id = (x: string) => typeof x === 'string' && x.trim().length > 0;
  const checks = r.conveyorRails.flatMap((x) => x.checkIds),
    dataSet = new Set(r.dataIds),
    checkSet = new Set(checks);
  if (
    !safe(r.dataIds.length, 1, 8) ||
    !safe(r.conveyorRails.length, 1, 2) ||
    r.conveyorRails.some((x) => !id(x.id) || !safe(x.checkIds.length, 1, 8)) ||
    new Set(r.conveyorRails.map((x) => x.id)).size !== r.conveyorRails.length ||
    dataSet.size !== r.dataIds.length ||
    checkSet.size !== checks.length ||
    r.dataIds.some((x) => !id(x) || checkSet.has(x)) ||
    checks.some((x) => !id(x)) ||
    !safe(r.interactions.length, 1, 128) ||
    new Set(r.interactions.map((x) => x.id)).size !== r.interactions.length ||
    new Set(r.interactions.map((x) => JSON.stringify([x.dataId, x.checkId]))).size !==
      r.interactions.length ||
    r.interactions.some((x) => !id(x.id) || !dataSet.has(x.dataId) || !checkSet.has(x.checkId)) ||
    r.dataIds.some((x) => !r.interactions.some((e) => e.dataId === x)) ||
    checks.some((x) => !r.interactions.some((e) => e.checkId === x)) ||
    !safe(r.maximumWidth, 1, 32) ||
    !safe(r.maximumPackedDotCount, 1, 96) ||
    !safe(r.maximumPlacements, 1, 1000000) ||
    !safe(r.maximumWork, 1, 100000000)
  )
    throw new RangeError('Invalid bounded packed spin rail placement');
  const factorial = (n: number) => {
    let f = 1n;
    for (let i = 2; i <= n; i++) f *= BigInt(i);
    return f;
  };
  const total = r.conveyorRails.reduce(
      (s, x) => s * factorial(x.checkIds.length),
      factorial(r.dataIds.length),
    ),
    perPlacement = r.interactions.length + r.dataIds.length + checks.length + 10;
  if (total > BigInt(r.maximumPlacements) || total * BigInt(perPlacement) > BigInt(r.maximumWork))
    return {
      status: 'packed-spin-rail-placement-work-withheld' as const,
      scope,
      certificate: null,
    };
  function* permutations(n: number, prefix: number[] = []): Generator<number[]> {
    if (prefix.length === n) {
      yield prefix;
      return;
    }
    for (let i = 0; i < n; i++) if (!prefix.includes(i)) yield* permutations(n, [...prefix, i]);
  }
  const dataIndex = new Map(r.dataIds.map((x, i) => [x, i])),
    checkIndex = new Map(
      r.conveyorRails.flatMap((rail, ri) => rail.checkIds.map((x, i) => [x, { ri, i }] as const)),
    );
  const lex = (a: readonly number[], b: readonly number[]) => {
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! - b[i]!;
    return 0;
  };
  const objective = (x: Placement) => [
    x.width,
    x.largestOffset,
    x.totalOffsetSweep,
    x.packedDotCount,
    ...x.dataColumns,
    ...x.checkSlots.flat(),
  ];
  let best: Placement | null = null,
    visited = 0,
    admissible = 0;
  const evaluate = (dataColumns: number[], checkSlots: number[][]) => {
    visited++;
    const offsets = r.interactions.map((x) => {
      const q = dataIndex.get(x.dataId)!,
        { ri, i } = checkIndex.get(x.checkId)!;
      return {
        interactionId: x.id,
        railId: r.conveyorRails[ri]!.id,
        offset: dataColumns[q]! - checkSlots[ri]![i]!,
      };
    });
    const railSpans = r.conveyorRails.map((rail) => {
      const list = offsets.filter((x) => x.railId === rail.id).map((x) => x.offset),
        lo = Math.min(0, ...list),
        hi = Math.max(0, ...list);
      return {
        railId: rail.id,
        minimumOffset: lo,
        maximumOffset: hi,
        packedDots: rail.checkIds.length + hi - lo,
      };
    });
    const leftmost = Math.min(0, ...railSpans.map((x) => x.minimumOffset)),
      rightmost = Math.max(
        r.dataIds.length - 1,
        ...railSpans.map((x, i) => x.maximumOffset + r.conveyorRails[i]!.checkIds.length - 1),
      ),
      width = rightmost - leftmost + 1,
      packedDotCount = r.dataIds.length + railSpans.reduce((s, x) => s + x.packedDots, 0),
      largestOffset = Math.max(...offsets.map((x) => Math.abs(x.offset))),
      totalOffsetSweep = railSpans.reduce((s, x) => s + x.maximumOffset - x.minimumOffset, 0);
    if (width > r.maximumWidth || packedDotCount > r.maximumPackedDotCount) return;
    admissible++;
    const candidate = {
      dataColumns: [...dataColumns],
      checkSlots: checkSlots.map((x) => [...x]),
      offsets,
      railSpans,
      leftmost,
      rightmost,
      width,
      packedDotCount,
      largestOffset,
      totalOffsetSweep,
    };
    if (!best || lex(objective(candidate), objective(best)) < 0) best = candidate;
  };
  const visit = (dataColumns: number[], rails: number[][]) => {
    if (rails.length === r.conveyorRails.length) {
      evaluate(dataColumns, rails);
      return;
    }
    for (const p of permutations(r.conveyorRails[rails.length]!.checkIds.length))
      visit(dataColumns, [...rails, p]);
  };
  for (const p of permutations(r.dataIds.length)) visit(p, []);
  if (visited !== Number(total))
    throw new Error('Original full packed placement population incomplete');
  const placement = best as Placement | null;
  if (!placement)
    return { status: 'no-declared-packed-spin-rail-placement' as const, scope, certificate: null };
  const artifactDigest = createHash('sha256')
    .update(JSON.stringify([r, placement, visited, admissible]))
    .digest('hex');
  return {
    status: 'certified-optimal-declared-packed-spin-rail-placement' as const,
    scope,
    certificate: {
      placement,
      enumeratedPlacements: visited,
      admissiblePlacements: admissible,
      artifactDigest,
      globalTimingOptimumEstablished: false as const,
      circuitDistanceEstablished: false as const,
      hardwareExecuted: false as const,
    },
  };
}
