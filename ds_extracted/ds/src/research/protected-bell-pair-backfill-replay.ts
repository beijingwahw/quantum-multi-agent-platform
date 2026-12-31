import { createHash } from 'node:crypto';
import type {
  ProtectedBellPairBackfillRequest,
  ProtectedBellPairDemand,
  planProtectedBellPairBackfill,
} from './protected-bell-pair-backfill.js';
export type ProtectedBellPairBackfillReport = ReturnType<typeof planProtectedBellPairBackfill>;
/** Independent certificate validation: complete matchings must use unique
 * original compatible pair windows; each rejected group must prove a
 * Hall deficiency against all remaining original neighbors. No rerun of
 * the matching algorithm or assumption of future pair generation. */
export function verifyProtectedBellPairBackfill(
  input: ProtectedBellPairBackfillRequest,
  claimed: ProtectedBellPairBackfillReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    c = p.certificate;
  const mismatch = (reason: string) => ({
    status: 'proof-mismatch' as const,
    reason,
    certificate: null,
  });
  if (!c) return { status: 'producer-withheld' as const, certificate: null };
  try {
    const safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b,
      id = (x: string) => typeof x === 'string' && x.trim().length > 0;
    if (
      r.windows.length > 4096 ||
      r.protectedDemands.length < 1 ||
      r.protectedDemands.length > 256 ||
      r.backfill.length > 128 ||
      !safe(r.maximumEdgeChecks, 1, 20000000) ||
      !safe(r.maximumMatchingWork, 1, 100000000) ||
      new Set(r.windows.map((x) => x.id)).size !== r.windows.length ||
      r.windows.some(
        (x) =>
          !id(x.id) ||
          !id(x.channelId) ||
          !safe(x.availableAt, 0, Number.MAX_SAFE_INTEGER) ||
          !safe(x.expiresAt, 0, Number.MAX_SAFE_INTEGER) ||
          x.expiresAt <= x.availableAt,
      ) ||
      new Set(r.backfill.map((x) => x.id)).size !== r.backfill.length ||
      r.backfill.some((x) => !id(x.id) || x.demands.length < 1 || x.demands.length > 64)
    )
      return mismatch('Invalid original Bell window or matching bounds');
    const demands = [...r.protectedDemands, ...r.backfill.flatMap((x) => x.demands)];
    if (
      new Set(demands.map((x) => x.id)).size !== demands.length ||
      demands.some(
        (x) => !id(x.id) || !id(x.channelId) || !safe(x.consumeTick, 0, Number.MAX_SAFE_INTEGER),
      )
    )
      return mismatch('Original consumption identities differ');
    const available = new Set(r.windows.map((w) => w.id));
    let edgeChecks = 0,
      matchingWork = 0;
    const verify = (
      group: readonly ProtectedBellPairDemand[],
      result: typeof c.protectedResult,
    ) => {
      const pool = r.windows.filter((w) => available.has(w.id));
      edgeChecks += group.length * pool.length;
      const graph = new Map(
        group.map((d) => [
          d.id,
          pool
            .filter(
              (w) =>
                w.channelId === d.channelId &&
                w.availableAt <= d.consumeTick &&
                d.consumeTick < w.expiresAt,
            )
            .map((w) => w.id),
        ]),
      );
      const edges = [...graph.values()].reduce((s, x) => s + x.length, 0);
      matchingWork += (group.length + 1) * (edges + group.length + pool.length + 1);
      if (edgeChecks > r.maximumEdgeChecks || matchingWork > r.maximumMatchingWork)
        throw new Error('Original matching work cap exceeded');
      if (result.assignments !== null) {
        if (
          result.deficiency !== null ||
          result.assignments.length !== group.length ||
          new Set(result.assignments.map((x) => x.pairId)).size !== group.length ||
          result.assignments.some(
            (x, i) => x.demandId !== group[i]!.id || !graph.get(x.demandId)?.includes(x.pairId),
          )
        )
          throw new Error('Original assignment violates exact demand/window/one-use identity');
        for (const x of result.assignments) available.delete(x.pairId);
        return true;
      }
      const d = result.deficiency;
      if (
        !d ||
        d.demandIds.length < 1 ||
        new Set(d.demandIds).size !== d.demandIds.length ||
        d.demandIds.some((i) => !graph.has(i))
      )
        throw new Error('Missing or invalid original Hall left witness');
      const neighbors = new Set(d.demandIds.flatMap((i) => graph.get(i)!)),
        expected = pool.filter((x) => neighbors.has(x.id)).map((x) => x.id);
      if (
        neighbors.size >= d.demandIds.length ||
        JSON.stringify(d.neighborPairIds) !== JSON.stringify(expected)
      )
        throw new Error('Original Hall deficiency not established');
      return false;
    };
    const protectedOK = verify(r.protectedDemands, c.protectedResult),
      acceptedBackfillIds: string[] = [];
    if (protectedOK) {
      if (c.rows.length !== r.backfill.length)
        return mismatch('Incomplete original lower group population');
      for (let i = 0; i < r.backfill.length; i++) {
        const group = r.backfill[i]!,
          actual = c.rows[i]!;
        if (actual.id !== group.id) return mismatch('Original lower group order differs');
        if (verify(group.demands, actual)) acceptedBackfillIds.push(group.id);
      }
    } else if (c.rows.length !== 0)
      return mismatch('Lower group admitted after protected matching failure');
    const cert = {
      protectedResult: c.protectedResult,
      rows: c.rows,
      acceptedBackfillIds,
      edgeChecks,
      matchingWork,
      hardwareExecuted: false,
      completeNetworkSupplyHistoryEstablished: false,
    };
    const digest = createHash('sha256')
      .update(JSON.stringify([r, cert]))
      .digest('hex');
    if (
      !Object.is(p.status, 'planned-protected-Bell-pair-backfill') ||
      !Object.is(p.scope, 'declared-fixed-tick-one-use-Bell-pair-protection-and-backfill') ||
      JSON.stringify(c) !== JSON.stringify({ ...cert, digest })
    )
      return mismatch('Protected Bell matching census, scope or original digest differs');
    return {
      status: 'verified-protected-Bell-pair-backfill' as const,
      certificate: {
        protectedAssignments: c.protectedResult.assignments,
        acceptedBackfillIds,
        digest,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
