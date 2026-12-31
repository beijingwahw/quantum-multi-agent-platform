import { createHash } from 'node:crypto';
export interface ProtectedBellPairWindow {
  readonly id: string;
  readonly channelId: string;
  readonly availableAt: number;
  readonly expiresAt: number;
}
export interface ProtectedBellPairDemand {
  readonly id: string;
  readonly channelId: string;
  readonly consumeTick: number;
}
export interface ProtectedBellPairBackfillRequest {
  readonly windows: readonly ProtectedBellPairWindow[];
  readonly protectedDemands: readonly ProtectedBellPairDemand[];
  readonly backfill: ReadonlyArray<{
    readonly id: string;
    readonly demands: readonly ProtectedBellPairDemand[];
  }>;
  readonly maximumEdgeChecks: number;
  readonly maximumMatchingWork: number;
}
type Assignment = { demandId: string; pairId: string };
type Deficiency = { demandIds: string[]; neighborPairIds: string[] };
type Result = { assignments: Assignment[] | null; deficiency: Deficiency | null };
/** Protect a complete matching for fixed high-priority Bell consumption
 * times first, then process lower groups in original order against only
 * remaining one-use pair identities. Each rejected matching supplies an
 * explicit Hall-deficiency set, not a prediction of future pair supply. */
export function planProtectedBellPairBackfill(input: ProtectedBellPairBackfillRequest) {
  const r = structuredClone(input),
    scope = 'declared-fixed-tick-one-use-Bell-pair-protection-and-backfill' as const;
  const safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b,
    id = (x: string) => typeof x === 'string' && x.trim().length > 0;
  if (
    r.windows.length > 4096 ||
    r.protectedDemands.length < 1 ||
    r.protectedDemands.length > 256 ||
    r.backfill.length > 128 ||
    !safe(r.maximumEdgeChecks, 1, 20000000) ||
    !safe(r.maximumMatchingWork, 1, 100000000)
  )
    throw new RangeError('Invalid bounded protected Bell matching request');
  if (
    new Set(r.windows.map((x) => x.id)).size !== r.windows.length ||
    r.windows.some(
      (x) =>
        !id(x.id) ||
        !id(x.channelId) ||
        !safe(x.availableAt, 0, Number.MAX_SAFE_INTEGER) ||
        !safe(x.expiresAt, 0, Number.MAX_SAFE_INTEGER) ||
        x.expiresAt <= x.availableAt,
    )
  )
    throw new RangeError('Invalid original Bell pair windows');
  if (
    new Set(r.backfill.map((x) => x.id)).size !== r.backfill.length ||
    r.backfill.some((x) => !id(x.id) || x.demands.length < 1 || x.demands.length > 64)
  )
    throw new RangeError('Invalid lower Bell-pair demand group');
  const demands = [...r.protectedDemands, ...r.backfill.flatMap((x) => x.demands)];
  if (
    new Set(demands.map((x) => x.id)).size !== demands.length ||
    demands.some(
      (x) => !id(x.id) || !id(x.channelId) || !safe(x.consumeTick, 0, Number.MAX_SAFE_INTEGER),
    )
  )
    throw new RangeError('Invalid or duplicate original Bell consumption identity');
  let edgeChecks = 0,
    matchingWork = 0;
  const budget = 'Protected Bell matching work withheld';
  const available = new Set(r.windows.map((w) => w.id));
  function match(group: readonly ProtectedBellPairDemand[]): Result {
    const pool = r.windows.filter((w) => available.has(w.id)),
      checks = group.length * pool.length;
    if (edgeChecks + checks > r.maximumEdgeChecks) throw new Error(budget);
    edgeChecks += checks;
    const adjacency = group.map((d) =>
      pool.flatMap((w, i) =>
        w.channelId === d.channelId && w.availableAt <= d.consumeTick && d.consumeTick < w.expiresAt
          ? [i]
          : [],
      ),
    );
    const edges = adjacency.reduce((s, x) => s + x.length, 0),
      work = (group.length + 1) * (edges + group.length + pool.length + 1);
    if (matchingWork + work > r.maximumMatchingWork) throw new Error(budget);
    matchingWork += work;
    const owner = Array<number>(pool.length).fill(-1);
    function augment(left: number, visited: Set<number>): boolean {
      for (const right of adjacency[left]!) {
        if (visited.has(right)) continue;
        visited.add(right);
        if (owner[right] === -1 || augment(owner[right]!, visited)) {
          owner[right] = left;
          return true;
        }
      }
      return false;
    }
    for (let i = 0; i < group.length; i++) augment(i, new Set<number>());
    const chosen = Array<number>(group.length).fill(-1);
    for (let j = 0; j < owner.length; j++) if (owner[j] !== -1) chosen[owner[j]!] = j;
    if (chosen.every((x) => x >= 0))
      return {
        assignments: group.map((d, i) => ({ demandId: d.id, pairId: pool[chosen[i]!]!.id })),
        deficiency: null,
      };
    const leftSet = new Set(chosen.flatMap((v, i) => (v < 0 ? [i] : []))),
      rightSet = new Set<number>(),
      queue = [...leftSet];
    for (const i of queue)
      for (const j of adjacency[i]!) {
        rightSet.add(j);
        const own = owner[j]!;
        if (own >= 0 && !leftSet.has(own)) {
          leftSet.add(own);
          queue.push(own);
        }
      }
    if (rightSet.size >= leftSet.size)
      throw new Error('Missing Hall deficiency after maximal matching');
    return {
      assignments: null,
      deficiency: {
        demandIds: group.filter((_, i) => leftSet.has(i)).map((d) => d.id),
        neighborPairIds: pool.filter((_, i) => rightSet.has(i)).map((w) => w.id),
      },
    };
  }
  try {
    const protectedResult = match(r.protectedDemands),
      rows = [];
    if (protectedResult.assignments) {
      for (const x of protectedResult.assignments) available.delete(x.pairId);
      for (const group of r.backfill) {
        const result = match(group.demands);
        if (result.assignments) for (const x of result.assignments) available.delete(x.pairId);
        rows.push({ id: group.id, ...result });
      }
    }
    const certificate = {
      protectedResult,
      rows,
      acceptedBackfillIds: rows.filter((x) => x.assignments !== null).map((x) => x.id),
      edgeChecks,
      matchingWork,
      hardwareExecuted: false as const,
      completeNetworkSupplyHistoryEstablished: false as const,
    };
    return {
      status: 'planned-protected-Bell-pair-backfill' as const,
      scope,
      certificate: {
        ...certificate,
        digest: createHash('sha256')
          .update(JSON.stringify([r, certificate]))
          .digest('hex'),
      },
    };
  } catch (error) {
    if (error instanceof Error && error.message === budget)
      return {
        status: 'protected-Bell-pair-matching-work-withheld' as const,
        scope,
        certificate: null,
      };
    throw error;
  }
}
