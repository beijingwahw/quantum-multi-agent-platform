import type {
  BoundedMappingRequest,
  BoundedLoopMappingRequest,
  optimizeBoundedMappingMerge,
  optimizeBoundedLoopMappings,
} from './bounded-multi-mapping.js';
export type BoundedMappingMergeReport = ReturnType<typeof optimizeBoundedMappingMerge>;
export type BoundedLoopMappingsReport = ReturnType<typeof optimizeBoundedLoopMappings>;
type Incoming = BoundedMappingRequest['incoming'][number];
type Repair = BoundedMappingMergeReport['repairs'][number];
type Candidate = BoundedMappingRequest['candidates'][number];
/** Independently calculate forward shortest swap distances using inverse
 * physical-token states, enumerate every bounded representative subset,
 * and replay every claimed physical edge witness. */
function verify(
  input: BoundedMappingRequest,
  claimed: BoundedMappingMergeReport,
  maximumWork: number,
  loopRows: ReadonlyMap<string, readonly Incoming[]> | null,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    n = r.qubits,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(n, 1, 7) ||
    !safe(r.candidates.length, 1, 12) ||
    !safe(r.budget, 1, r.candidates.length) ||
    !safe(maximumWork, 1, 200000000)
  )
    throw new RangeError('Invalid bounded mapping replay');
  const validLayout = (v: readonly number[]) =>
    v.length === n && new Set(v).size === n && v.every((q) => safe(q, 0, n - 1));
  const validRows = (rows: readonly Incoming[]) =>
    safe(rows.length, 1, 32) &&
    new Set(rows.map((x) => x.id)).size === rows.length &&
    rows.every(
      (x) =>
        x.id &&
        validLayout(x.layout) &&
        safe(x.weight, 0, 1000000) &&
        (x.maxRepairSwaps === undefined || safe(x.maxRepairSwaps, 0, 1000000)),
    );
  if (
    !validRows(r.incoming) ||
    new Set(r.candidates.map((c) => c.id)).size !== r.candidates.length ||
    new Set(r.candidates.map((c) => c.layout.join(','))).size !== r.candidates.length ||
    r.candidates.some(
      (c) => !c.id || !validLayout(c.layout) || !safe(c.continuationCost ?? 0, 0, 1000000),
    ) ||
    (loopRows && r.candidates.some((c) => !loopRows.has(c.id) || !validRows(loopRows.get(c.id)!)))
  )
    throw new RangeError('Invalid mapping replay layout or population');
  const edges = r.edges.map(([a, b]) => [Math.min(a, b), Math.max(a, b)] as const);
  if (
    edges.some(([a, b]) => !safe(a, 0, n - 1) || !safe(b, 0, n - 1) || a === b) ||
    new Set(edges.map((e) => e.join(','))).size !== edges.length
  )
    throw new RangeError('Invalid mapping replay edge graph');
  const edgeSet = new Set(edges.map((e) => e.join(',')));
  const ordered = [...r.candidates].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const inverse = (layout: readonly number[]) => {
    const tokens = new Array<number>(n);
    for (const [logical, physical] of layout.entries()) tokens[physical] = logical;
    return tokens;
  };
  const key = (tokens: readonly number[]) => tokens.join(',');
  const cache = new Map<string, Map<string, number>>();
  let work = 0;
  class Cap extends Error {}
  const spend = (units = 1) => {
    work += units;
    if (work > maximumWork) throw new Cap();
  };
  function distances(layout: readonly number[]) {
    const start = inverse(layout),
      k = key(start),
      prior = cache.get(k);
    if (prior) return prior;
    const d = new Map([[k, 0]]),
      queue = [start];
    for (const current of queue) {
      const value = d.get(key(current))!;
      for (const [a, b] of edges) {
        spend();
        const next = [...current];
        [next[a], next[b]] = [next[b]!, next[a]!];
        const name = key(next);
        if (!d.has(name)) {
          d.set(name, value + 1);
          queue.push(next);
        }
      }
    }
    cache.set(k, d);
    return d;
  }
  type Pick = { candidate: Candidate; distance: number; weighted: bigint };
  function choose(row: Incoming, selected: readonly Candidate[]): Pick | null {
    const d = distances(row.layout);
    let best: Pick | null = null;
    for (const c of selected) {
      spend();
      const length = d.get(key(inverse(c.layout)));
      if (length === undefined || length > (row.maxRepairSwaps ?? Infinity)) continue;
      const weighted = BigInt(row.weight) * (BigInt(length) + BigInt(c.continuationCost ?? 0));
      if (
        !best ||
        weighted < best.weighted ||
        (weighted === best.weighted && length < best.distance)
      )
        best = { candidate: c, distance: length, weighted };
    }
    return best;
  }
  const mismatch = (reason: string) => ({
    status: 'proof-mismatch' as const,
    reason,
    certificate: null,
  });
  try {
    let examined = 0,
      feasible = 0,
      best: { selected: Candidate[]; cost: bigint } | null = null;
    for (let mask = 1; mask < 1 << ordered.length; mask++) {
      const selected = ordered.filter((_, i) => (mask & (1 << i)) !== 0);
      if (selected.length > r.budget) continue;
      spend();
      examined++;
      const rows = [
        ...r.incoming,
        ...(loopRows ? selected.flatMap((c) => loopRows.get(c.id)!) : []),
      ];
      let cost = 0n,
        valid = true;
      for (const row of rows) {
        const picked = choose(row, selected);
        if (!picked) {
          valid = false;
          break;
        }
        cost += picked.weighted;
      }
      if (!valid) continue;
      feasible++;
      if (
        !best ||
        cost < best.cost ||
        (cost === best.cost && selected.length < best.selected.length)
      )
        best = { selected, cost };
    }
    if (p.examined !== examined || p.feasible !== feasible)
      return mismatch('independent candidate subset population differs');
    if (!best)
      return p.status === 'infeasible' &&
        Object.is(p.weightedCost, null) &&
        p.representativeIds.length === 0 &&
        p.repairs.length === 0 &&
        p.backedges.length === 0
        ? {
            status: 'verified-infeasible-bounded-mapping' as const,
            certificate: { examined, feasible, work },
          }
        : mismatch('independent mapping infeasibility differs');
    if (
      p.status !== 'optimal-in-declared-candidates' ||
      BigInt(p.weightedCost) !== best.cost ||
      JSON.stringify(p.representativeIds) !== JSON.stringify(best.selected.map((c) => c.id)) ||
      p.repairs.length !== r.incoming.length ||
      p.backedges.length !== (loopRows ? best.selected.length : 0)
    )
      return mismatch('independent mapping optimum or repair population differs');
    const selected = best.selected;
    function replayRepair(row: Incoming, repair: Repair) {
      const picked = choose(row, selected);
      if (
        !picked ||
        repair.incomingId !== row.id ||
        repair.representativeId !== picked.candidate.id ||
        repair.swaps.length !== picked.distance ||
        BigInt(repair.weightedCost) !== picked.weighted
      )
        return false;
      const tokens = inverse(row.layout);
      for (const [a, b] of repair.swaps) {
        spend();
        if (
          !safe(a, 0, n - 1) ||
          !safe(b, 0, n - 1) ||
          !edgeSet.has([Math.min(a, b), Math.max(a, b)].join(','))
        )
          return false;
        [tokens[a], tokens[b]] = [tokens[b]!, tokens[a]!];
      }
      return key(tokens) === key(inverse(picked.candidate.layout));
    }
    if (r.incoming.some((row, i) => !replayRepair(row, p.repairs[i]!)))
      return mismatch('physical initial swap witness differs');
    if (
      loopRows &&
      selected.some((c, i) => {
        const entry = p.backedges[i]!,
          rows = loopRows.get(c.id)!;
        return (
          entry.from !== c.id ||
          entry.repairs.length !== rows.length ||
          rows.some((row, j) => !replayRepair(row, entry.repairs[j]!))
        );
      })
    )
      return mismatch('physical loop backedge swap witness differs');
    return {
      status: 'verified-optimal-bounded-mapping' as const,
      certificate: {
        examined,
        feasible,
        representativeIds: selected.map((c) => c.id),
        weightedCost: String(best.cost),
        work,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (!(e instanceof Cap)) throw e;
    return {
      status: 'independent-bounded-mapping-replay-work-withheld' as const,
      certificate: null,
    };
  }
}
export function verifyBoundedMappingMerge(
  input: BoundedMappingRequest,
  claimed: BoundedMappingMergeReport,
  maximumWork: number,
) {
  return verify(input, claimed, maximumWork, null);
}
export function verifyBoundedLoopMappings(
  input: BoundedLoopMappingRequest,
  claimed: BoundedLoopMappingsReport,
  maximumWork: number,
) {
  const r = structuredClone(input);
  return verify(r, claimed, maximumWork, new Map(r.candidates.map((c) => [c.id, c.backedges])));
}

export type { BoundedMappingRepairWitness } from './bounded-multi-mapping.js';
