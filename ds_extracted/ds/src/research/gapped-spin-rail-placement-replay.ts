import { createHash } from 'node:crypto';
import type {
  GappedSpinRailPlacementRequest,
  optimizeGappedSpinRailPlacement,
} from './gapped-spin-rail-placement.js';
export type GappedSpinRailPlacementReport = ReturnType<typeof optimizeGappedSpinRailPlacement>;
/** Iterative partial-permutation traversal independently verifies the
 * complete original finite gapped coordinate population and swept spans. */
export function verifyGappedSpinRailPlacement(
  input: GappedSpinRailPlacementRequest,
  claimed: GappedSpinRailPlacementReport,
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
      !safe(r.maximumWork, 1, 100000000) ||
      !safe(maxIndependentWork, 1, 100000000)
    )
      return mismatch('Original complete bounded gapped coordinate model invalid');
    const count = (n: number, k: number) => {
        let p = 1n;
        for (let i = 0; i < k; i++) p *= BigInt(n - i);
        return p;
      },
      total = r.conveyorRails.reduce(
        (s, x) => s * count(x.eligibleCheckSlots.length, x.checkIds.length),
        count(r.eligibleDataColumns.length, r.dataIds.length),
      ),
      work = total * BigInt(r.interactions.length + r.dataIds.length + checks.length + 16),
      independent =
        total *
        BigInt(
          r.interactions.length * (r.dataIds.length + checks.length + 2) +
            32 * (r.dataIds.length + checks.length) +
            16,
        );
    if (total > BigInt(r.maximumPlacements) || work > BigInt(r.maximumWork))
      return mismatch('Original claimed gapped optimum exceeds work caps');
    if (independent > BigInt(maxIndependentWork))
      return {
        status: 'independent-gapped-spin-placement-work-withheld' as const,
        certificate: null,
      };
    function* enumerate(values: readonly number[], k: number) {
      const sorted = [...values].sort((a, b) => a - b),
        digits = Array.from({ length: k }, (_, i) => i);
      for (;;) {
        yield digits.map((i) => sorted[i]!);
        let found = false;
        for (let i = k - 1; i >= 0 && !found; i--) {
          const prefix = new Set(digits.slice(0, i));
          for (let next = digits[i]! + 1; next < sorted.length; next++)
            if (!prefix.has(next)) {
              digits[i] = next;
              prefix.add(next);
              for (let j = i + 1; j < k; j++) {
                let q = 0;
                while (prefix.has(q)) q++;
                digits[j] = q;
                prefix.add(q);
              }
              found = true;
              break;
            }
        }
        if (!found) return;
      }
    }
    const rails = r.conveyorRails.map((x) => [
        ...enumerate(x.eligibleCheckSlots, x.checkIds.length),
      ]),
      objective = (p: typeof c.placement) => [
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
    let best: typeof c.placement | null = null,
      examined = 0,
      eligible = 0;
    for (const dataColumns of enumerate(r.eligibleDataColumns, r.dataIds.length))
      for (const left of rails[0]!)
        for (const right of rails[1] ?? [[]]) {
          examined++;
          const checkSlots = rails.length === 1 ? [left] : [left, right],
            offsets = r.interactions.map((e) => {
              const i = r.conveyorRails.findIndex((x) => x.checkIds.includes(e.checkId)),
                j = r.conveyorRails[i]!.checkIds.indexOf(e.checkId);
              return {
                interactionId: e.id,
                railId: r.conveyorRails[i]!.id,
                offset: dataColumns[r.dataIds.indexOf(e.dataId)]! - checkSlots[i]![j]!,
              };
            });
          let leftmost = Math.min(...dataColumns),
            rightmost = Math.max(...dataColumns),
            allocatedDots = rightmost - leftmost + 1,
            totalOffsetSweep = 0;
          const dataRailSpan = allocatedDots;
          const railSpans = r.conveyorRails.map((rail, i) => {
            let minimumOffset = 0,
              maximumOffset = 0;
            for (const o of offsets)
              if (o.railId === rail.id) {
                minimumOffset = Math.min(minimumOffset, o.offset);
                maximumOffset = Math.max(maximumOffset, o.offset);
              }
            const minSlot = Math.min(...checkSlots[i]!),
              maxSlot = Math.max(...checkSlots[i]!),
              dots = maxSlot + maximumOffset - (minSlot + minimumOffset) + 1;
            leftmost = Math.min(leftmost, minSlot + minimumOffset);
            rightmost = Math.max(rightmost, maxSlot + maximumOffset);
            allocatedDots += dots;
            totalOffsetSweep += maximumOffset - minimumOffset;
            return {
              railId: rail.id,
              minSlot,
              maxSlot,
              minimumOffset,
              maximumOffset,
              allocatedDots: dots,
            };
          });
          const width = rightmost - leftmost + 1,
            largestOffset = offsets.reduce((s, x) => Math.max(s, Math.abs(x.offset)), 0);
          if (
            width > r.maximumWidth ||
            allocatedDots > r.maximumAllocatedDots ||
            largestOffset > r.maximumAbsoluteOffset
          )
            continue;
          eligible++;
          const value = {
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
          if (!best || less(objective(value), objective(best))) best = value;
        }
    if (BigInt(examined) !== total || !best)
      return mismatch(
        'Independent original injective gapped placement population or eligible optimum missing',
      );
    const artifactDigest = createHash('sha256')
      .update(JSON.stringify([r, best, examined, eligible]))
      .digest('hex');
    if (
      !Object.is(p.status, 'certified-optimal-declared-gapped-spin-rail-placement') ||
      !Object.is(p.scope, 'finite-declared-gapped-static-data-uniform-conveyor-rail-placement') ||
      JSON.stringify([
        c.placement,
        c.enumeratedPlacements,
        c.admissiblePlacements,
        c.artifactDigest,
        c.unrestrictedLayoutOptimumEstablished,
        c.circuitDistanceEstablished,
        c.hardwareExecuted,
      ]) !== JSON.stringify([best, examined, eligible, artifactDigest, false, false, false])
    )
      return mismatch('Original exact gapped placement objective, swept extent or scope differs');
    return {
      status: 'verified-optimal-declared-gapped-spin-rail-placement' as const,
      certificate: { placement: best, artifactDigest, hardwareExecuted: false as const },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
