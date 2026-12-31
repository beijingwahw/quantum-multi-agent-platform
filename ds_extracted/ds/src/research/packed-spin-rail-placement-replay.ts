import { createHash } from 'node:crypto';
import type {
  PackedSpinRailPlacementRequest,
  optimizePackedSpinRailPlacement,
} from './packed-spin-rail-placement.js';
export type PackedSpinRailPlacementReport = ReturnType<typeof optimizePackedSpinRailPlacement>;
export interface PackedSpinRailPlacementVerifiedCertificate {
  placement: NonNullable<PackedSpinRailPlacementReport['certificate']>['placement'];
  artifactDigest: string;
  hardwareExecuted: false;
}

/** Verify full finite packed layout optimum via iterative lexicographic
 * permutations and independent per-edge absolute swept extents. */
export function verifyPackedSpinRailPlacement(
  input: PackedSpinRailPlacementRequest,
  claimed: PackedSpinRailPlacementReport,
  maxIndependentWork: number,
): {
  status: string;
  reason?: string;
  certificate: PackedSpinRailPlacementVerifiedCertificate | null;
} {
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
      !safe(r.maximumWork, 1, 100000000) ||
      !safe(maxIndependentWork, 1, 100000000)
    )
      return mismatch('Original bounded packed rail model invalid');
    const factorial = (n: number) => {
      let f = 1;
      for (let i = 2; i <= n; i++) f *= i;
      return f;
    };
    const total = r.conveyorRails.reduce(
        (s, x) => s * BigInt(factorial(x.checkIds.length)),
        BigInt(factorial(r.dataIds.length)),
      ),
      work = total * BigInt(r.interactions.length + r.dataIds.length + checks.length + 10),
      independentWork =
        total *
        BigInt(
          r.interactions.length * (r.dataIds.length + checks.length + 2) +
            r.dataIds.length +
            checks.length +
            10,
        );
    if (total > BigInt(r.maximumPlacements) || work > BigInt(r.maximumWork))
      return mismatch('Original claimed packed proof exceeds declared producer caps');
    if (independentWork > BigInt(maxIndependentWork))
      return {
        status: 'independent-packed-spin-placement-work-withheld' as const,
        certificate: null,
      };
    function* perm(n: number) {
      const a = Array.from({ length: n }, (_, i) => i);
      for (;;) {
        yield [...a];
        let i = n - 2;
        while (i >= 0 && a[i]! >= a[i + 1]!) i--;
        if (i < 0) return;
        let j = n - 1;
        while (a[j]! <= a[i]!) j--;
        [a[i], a[j]] = [a[j]!, a[i]!];
        for (let l = i + 1, h = n - 1; l < h; l++, h--) [a[l], a[h]] = [a[h]!, a[l]!];
      }
    }
    const rails = r.conveyorRails.map((x) => [...perm(x.checkIds.length)]),
      data = perm(r.dataIds.length);
    const compare = (a: readonly number[], b: readonly number[]) => {
      for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! - b[i]!;
      return 0;
    };
    const objective = (x: typeof c.placement) => [
      x.width,
      x.largestOffset,
      x.totalOffsetSweep,
      x.packedDotCount,
      ...x.dataColumns,
      ...x.checkSlots.flat(),
    ];
    let best: typeof c.placement | null = null,
      visited = 0,
      admissible = 0;
    for (const dataColumns of data)
      for (const left of rails[0]!)
        for (const right of rails[1] ?? [[]]) {
          visited++;
          const checkSlots = rails.length === 1 ? [left] : [left, right];
          const offsets = r.interactions.map((edge) => {
            const ri = r.conveyorRails.findIndex((x) => x.checkIds.includes(edge.checkId)),
              rail = r.conveyorRails[ri]!,
              i = rail.checkIds.indexOf(edge.checkId);
            return {
              interactionId: edge.id,
              railId: rail.id,
              offset: dataColumns[r.dataIds.indexOf(edge.dataId)]! - checkSlots[ri]![i]!,
            };
          });
          const railSpans = r.conveyorRails.map((rail) => {
            let min = 0,
              max = 0;
            for (const offset of offsets)
              if (offset.railId === rail.id) {
                min = Math.min(min, offset.offset);
                max = Math.max(max, offset.offset);
              }
            return {
              railId: rail.id,
              minimumOffset: min,
              maximumOffset: max,
              packedDots: rail.checkIds.length + max - min,
            };
          });
          let leftmost = 0,
            rightmost = r.dataIds.length - 1,
            packedDotCount = r.dataIds.length,
            totalOffsetSweep = 0;
          for (const [i, x] of railSpans.entries()) {
            leftmost = Math.min(leftmost, x.minimumOffset);
            rightmost = Math.max(
              rightmost,
              x.maximumOffset + r.conveyorRails[i]!.checkIds.length - 1,
            );
            packedDotCount += x.packedDots;
            totalOffsetSweep += x.maximumOffset - x.minimumOffset;
          }
          const width = rightmost - leftmost + 1,
            largestOffset = offsets.reduce((s, x) => Math.max(s, Math.abs(x.offset)), 0);
          if (width > r.maximumWidth || packedDotCount > r.maximumPackedDotCount) continue;
          admissible++;
          const candidate = {
            dataColumns,
            checkSlots,
            offsets,
            railSpans,
            leftmost,
            rightmost,
            width,
            packedDotCount,
            largestOffset,
            totalOffsetSweep,
          };
          if (!best || compare(objective(candidate), objective(best)) < 0) best = candidate;
        }
    if (visited !== Number(total) || !best)
      return mismatch('Independent packed placement population incomplete or no eligible solution');
    const artifactDigest = createHash('sha256')
      .update(JSON.stringify([r, best, visited, admissible]))
      .digest('hex');
    if (
      !Object.is(p.status, 'certified-optimal-declared-packed-spin-rail-placement') ||
      !Object.is(p.scope, 'finite-packed-static-data-and-uniform-conveyor-rail-placement') ||
      JSON.stringify([
        c.placement,
        c.enumeratedPlacements,
        c.admissiblePlacements,
        c.artifactDigest,
        c.globalTimingOptimumEstablished,
        c.circuitDistanceEstablished,
        c.hardwareExecuted,
      ]) !== JSON.stringify([best, visited, admissible, artifactDigest, false, false, false])
    )
      return mismatch('Original packed placement exact optimum or scope differs');
    return {
      status: 'verified-optimal-declared-packed-spin-rail-placement' as const,
      certificate: { placement: best, artifactDigest, hardwareExecuted: false as const },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
