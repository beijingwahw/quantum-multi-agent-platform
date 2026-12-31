import { parseBinaryRow, gf2Rank } from './binary-linear.js';

/** Necessary Bell-pair cut capacity in an exact distributed pure graph-state
 * preparation model. The network starts with declared Bell inventories and
 * per-round capacity upper bounds. The cut inequalities are necessary, not
 * a routing schedule or proof that joint deadlines can be achieved.
 */
export interface GraphBellCutCapacityRequest {
  readonly adjacency: readonly string[];
  readonly modules: readonly string[];
  /** One module index per graph-state vertex. */
  readonly placement: readonly number[];
  readonly links: ReadonlyArray<{
    readonly left: number;
    readonly right: number;
    readonly initialPairs: number;
    readonly pairsPerRound: number;
    /** No new pair is available until after this many complete rounds. */
    readonly startupRounds: number;
  }>;
  readonly deadlineRounds: number;
}
const isArray = (v: unknown): boolean => Array.isArray(v);
const count = (v: number) => Number.isSafeInteger(v) && v >= 0 && v <= 1_000_000;
const bit = (i: number) => 1n << BigInt(i);
export function certifyGraphBellCutCapacity(r: GraphBellCutCapacityRequest) {
  const { adjacency, modules, placement, links, deadlineRounds } = r;
  if (
    !isArray(modules) ||
    modules.length < 2 ||
    modules.length > 12 ||
    new Set(modules).size !== modules.length ||
    modules.some((s) => typeof s !== 'string' || s.length === 0 || s.length > 128) ||
    !isArray(adjacency) ||
    adjacency.length < 1 ||
    adjacency.length > 128 ||
    !isArray(placement) ||
    placement.length !== adjacency.length ||
    !isArray(links) ||
    links.length > 132 ||
    !count(deadlineRounds)
  )
    throw new RangeError('Invalid bounded graph Bell-capacity model');
  const n = adjacency.length,
    m = modules.length;
  if (Array.from(placement).some((v) => !Number.isSafeInteger(v) || v < 0 || v >= m))
    throw new RangeError('Invalid graph vertex placement');
  const g = Array.from(adjacency, (x) => parseBinaryRow(x, n, 'graph adjacency'));
  for (let i = 0; i < n; i++) {
    if ((g[i]! & bit(i)) !== 0n) throw new RangeError('Invalid graph self-loop');
    for (let j = 0; j < i; j++)
      if (((g[i]! & bit(j)) !== 0n) !== ((g[j]! & bit(i)) !== 0n))
        throw new RangeError('Asymmetric graph adjacency');
  }
  const seen = new Set<string>();
  for (const l of links) {
    if (
      !Number.isSafeInteger(l.left) ||
      !Number.isSafeInteger(l.right) ||
      l.left < 0 ||
      l.right < 0 ||
      l.left >= m ||
      l.right >= m ||
      l.left === l.right ||
      !count(l.initialPairs) ||
      !count(l.pairsPerRound) ||
      !count(l.startupRounds)
    )
      throw new RangeError('Invalid Bell link envelope');
    const key = [l.left, l.right].sort((a, b) => a - b).join(':');
    if (seen.has(key)) throw new RangeError('Duplicate Bell link envelope');
    seen.add(key);
  }
  const moduleMasks = Array<bigint>(m).fill(0n);
  placement.forEach((v, i) => (moduleMasks[v]! |= bit(i)));
  const all = bit(n) - 1n;
  const cuts: Array<{
    modules: string[];
    requiredEbits: number;
    initialPairs: number;
    capacityAtDeadline: number;
    minimumRounds: number | null;
  }> = [];
  let maxRounds = 0,
    impossible = false,
    infeasibleCuts = 0;
  // Fix module zero in the left side to count each complementary cut once.
  for (let mask = 1; mask < (1 << m) - 1; mask += 2) {
    let left = 0n;
    const selected: string[] = [];
    for (let j = 0; j < m; j++)
      if ((mask & (1 << j)) !== 0) {
        left |= moduleMasks[j]!;
        selected.push(modules[j]!);
      }
    const right = all ^ left,
      rows = g.filter((_, i) => (left & bit(i)) !== 0n).map((x) => x & right);
    const requiredEbits = gf2Rank(rows);
    const crossing = links.filter((l) => ((mask >> l.left) & 1) !== ((mask >> l.right) & 1));
    const initialPairs = crossing.reduce((sum, l) => sum + l.initialPairs, 0);
    const capacity = (t: number) =>
      crossing.reduce(
        (sum, l) => sum + l.initialPairs + l.pairsPerRound * Math.max(0, t - l.startupRounds),
        0,
      );
    const atDeadline = capacity(deadlineRounds);
    let minimumRounds: number | null = 0;
    if (initialPairs < requiredEbits) {
      if (!crossing.some((l) => l.pairsPerRound > 0)) {
        minimumRounds = null;
        impossible = true;
      } else {
        let lo = 0,
          hi = Math.max(...crossing.map((l) => l.startupRounds)) + requiredEbits;
        while (hi - lo > 1) {
          const mid = lo + Math.floor((hi - lo) / 2);
          if (capacity(mid) >= requiredEbits) hi = mid;
          else lo = mid;
        }
        minimumRounds = hi;
        maxRounds = Math.max(maxRounds, hi);
      }
    }
    if (atDeadline < requiredEbits) infeasibleCuts++;
    cuts.push({
      modules: selected,
      requiredEbits,
      initialPairs,
      capacityAtDeadline: atDeadline,
      minimumRounds,
    });
  }
  const bottleneck =
    cuts.find((c) => c.minimumRounds === null) ??
    cuts.reduce((best, c) => (c.minimumRounds! > best.minimumRounds! ? c : best));
  return {
    status: impossible
      ? ('disconnected-infeasible' as const)
      : infeasibleCuts > 0
        ? ('deadline-infeasible' as const)
        : ('passes-necessary-cuts' as const),
    cutsChecked: cuts.length,
    violatedCuts: infeasibleCuts,
    minimumRoundLowerBound: impossible ? null : maxRounds,
    bottleneck,
    cuts,
    evidenceScope: 'necessary-pure-graph-state-bell-cut-capacity' as const,
  };
}
