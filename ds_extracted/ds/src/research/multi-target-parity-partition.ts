import { createHash } from 'node:crypto';
import { optimizeFixedTargetParityTour } from './fixed-target-parity-tour.js';
export interface MultiTargetParityPartitionRequest {
  readonly contextId: string;
  readonly angleUnitId: string;
  readonly qubits: readonly string[];
  readonly directedCnotCosts: ReadonlyArray<{
    readonly control: string;
    readonly target: string;
    readonly cost: number;
  }>;
  readonly terms: ReadonlyArray<{
    readonly qubits: readonly string[];
    readonly angleUnits: number | string;
  }>;
  readonly maxStates: number;
  readonly maxWork: number;
}
const id = (s: string) => typeof s === 'string' && s.trim().length > 0;
const pos = (x: number) => Number.isSafeInteger(x) && x > 0;
const arr = (x: unknown): boolean => Array.isArray(x);
function integer(x: number | string) {
  if (
    (typeof x === 'number' && !Number.isSafeInteger(x)) ||
    (typeof x === 'string' && !/^(0|-?[1-9][0-9]{0,255})$/.test(x)) ||
    (typeof x !== 'number' && typeof x !== 'string')
  )
    throw new RangeError('Invalid phase units');
  return BigInt(x);
}
/** Exact partition of fused commuting Z phases into closed fixed-target
 * star tours. All subset tours for each pivot are shared by one Held-Karp
 * table; a final subset partition DP picks the minimum-cost cover.
 * Identity-output on every group; not general parity-network optimum. */
export function optimizeMultiTargetParityPartition(input: MultiTargetParityPartitionRequest) {
  const r = structuredClone(input);
  if (
    !id(r.contextId) ||
    !id(r.angleUnitId) ||
    !arr(r.qubits) ||
    r.qubits.length < 1 ||
    r.qubits.length > 32 ||
    !r.qubits.every(id) ||
    new Set(r.qubits).size !== r.qubits.length ||
    !arr(r.directedCnotCosts) ||
    r.directedCnotCosts.length > 1024 ||
    !arr(r.terms) ||
    r.terms.length > 4096 ||
    !pos(r.maxStates) ||
    r.maxStates > 2000000 ||
    !pos(r.maxWork) ||
    r.maxWork > 20000000
  )
    throw new RangeError('Invalid bounded multi-target parity partition');
  const index = new Map(r.qubits.map((q, i) => [q, i])),
    edges = Array.from({ length: r.qubits.length }, () => new Map<number, bigint>());
  for (const e of r.directedCnotCosts) {
    const a = index.get(e.control),
      b = index.get(e.target);
    if (a === undefined || b === undefined || a === b || !pos(e.cost) || edges[b]!.has(a))
      throw new RangeError('Invalid directed CNOT cost');
    edges[b]!.set(a, BigInt(e.cost));
  }
  const fused = new Map<bigint, bigint>();
  for (const t of r.terms) {
    if (
      !arr(t.qubits) ||
      t.qubits.length < 1 ||
      t.qubits.length > r.qubits.length ||
      new Set(t.qubits).size !== t.qubits.length
    )
      throw new RangeError('Invalid parity term support');
    let mask = 0n;
    for (const q of t.qubits) {
      const i = index.get(q);
      if (i === undefined) throw new RangeError('Unknown parity qubit');
      mask |= 1n << BigInt(i);
    }
    const c = (fused.get(mask) ?? 0n) + integer(t.angleUnits);
    if (c === 0n) fused.delete(mask);
    else fused.set(mask, c);
  }
  const terms = [...fused].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
    m = terms.length;
  if (m > 12) throw new RangeError('Multi-target parity subset width exceeded');
  const full = (1 << m) - 1,
    groupBest = new Map<number, { cost: bigint; pivot: number }>(),
    singleton = Array<bigint | null>(m).fill(null);
  let work = 0,
    states = 0;
  const charge = (v = 1) => {
    work += v;
    if (work > r.maxWork) throw new RangeError('Multi-target parity partition work exhausted');
  };
  const state = () => {
    if (++states > r.maxStates)
      throw new RangeError('Multi-target parity partition state cap exhausted');
  };
  for (const [pivot, controlCosts] of edges.entries()) {
    const bit = 1n << BigInt(pivot),
      local = terms.flatMap(([mask], i) => {
        if (!(mask & bit)) return [];
        const parity = mask ^ bit;
        for (let j = 0; j < r.qubits.length; j++)
          if ((parity & (1n << BigInt(j))) !== 0n && !controlCosts.has(j)) return [];
        return [{ global: i, parity }];
      }),
      n = local.length;
    if (n === 0) continue;
    const count = 1 << n;
    function dist(a: bigint, b: bigint) {
      let c = 0n;
      for (const [i, w] of controlCosts) {
        if (((a ^ b) & (1n << BigInt(i))) !== 0n) c += w;
      }
      charge(controlCosts.size + 1);
      return c;
    }
    const start = local.map((x) => dist(0n, x.parity)),
      matrix = local.map((x) => local.map((y) => dist(x.parity, y.parity)));
    const dp = Array.from({ length: count }, () => new Map<number, bigint>());
    for (let j = 0; j < n; j++) {
      dp[1 << j]!.set(j, start[j]!);
      state();
      const old = singleton[local[j]!.global],
        cost = 2n * start[j]!;
      if (old === null || old === undefined || cost < old) singleton[local[j]!.global] = cost;
    }
    for (let mask = 1; mask < count; mask++) {
      let groupCost: bigint | null = null;
      for (const [last, v] of dp[mask]!) {
        const total = v + start[last]!;
        if (groupCost === null || total < groupCost) groupCost = total;
        for (let j = 0; j < n; j++) {
          if ((mask & (1 << j)) !== 0) continue;
          charge();
          const next = dp[mask | (1 << j)]!,
            cost = v + matrix[last]![j]!,
            old = next.get(j);
          if (old === undefined || cost < old) {
            if (old === undefined) state();
            next.set(j, cost);
          }
        }
      }
      if (groupCost !== null) {
        let global = 0;
        for (let j = 0; j < n; j++) if ((mask & (1 << j)) !== 0) global |= 1 << local[j]!.global;
        const old = groupBest.get(global);
        if (old === undefined || groupCost < old.cost)
          groupBest.set(global, { cost: groupCost, pivot });
      }
    }
  }
  const optimal = new Map<number, { cost: bigint; group: number }>([[0, { cost: 0n, group: 0 }]]);
  state();
  for (let mask = 1; mask <= full; mask++) {
    const first = mask & -mask;
    for (let subset = mask; subset !== 0; subset = (subset - 1) & mask) {
      if ((subset & first) === 0) continue;
      charge();
      const g = groupBest.get(subset),
        other = optimal.get(mask ^ subset);
      if (g === undefined || other === undefined) continue;
      const cost = g.cost + other.cost,
        old = optimal.get(mask);
      if (old === undefined || cost < old.cost) {
        if (old === undefined) state();
        optimal.set(mask, { cost, group: subset });
      }
    }
  }
  const result = optimal.get(full);
  const groups = [];
  if (result !== undefined) {
    let mask = full,
      paid = 0n;
    while (mask !== 0) {
      const gmask = optimal.get(mask)!.group,
        g = groupBest.get(gmask)!,
        pivot = r.qubits[g.pivot]!,
        subset = terms.flatMap(([bits, angle], i) =>
          (gmask & (1 << i)) === 0
            ? []
            : [
                {
                  controls: r.qubits.filter(
                    (_q, j) => j !== g.pivot && (bits & (1n << BigInt(j))) !== 0n,
                  ),
                  angleUnits: angle.toString(),
                },
              ],
        );
      const remaining = r.maxWork - work;
      if (remaining < 1) throw new RangeError('Multi-target parity replay budget exhausted');
      const witness = optimizeFixedTargetParityTour({
        contextId: r.contextId,
        pivot,
        angleUnitId: r.angleUnitId,
        controls: [...edges[g.pivot]!].map(([i, c]) => ({ id: r.qubits[i]!, cnotCost: Number(c) })),
        terms: subset,
        maxStates: r.maxStates,
        maxWork: remaining,
      });
      charge(witness.work + 1);
      if (BigInt(witness.minimumCnotCost) !== g.cost)
        throw new Error('Multi-target group optimum replay mismatch');
      paid += g.cost;
      groups.push({
        pivot,
        termIndices: terms.flatMap((_t, i) => ((gmask & (1 << i)) !== 0 ? [i] : [])),
        witness,
      });
      mask ^= gmask;
    }
    if (paid !== result.cost) throw new Error('Multi-target parity objective replay mismatch');
  }
  return {
    contextDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
    status:
      result === undefined
        ? ('infeasible-declared-directed-stars' as const)
        : ('minimum-closed-star-partition-cost-proved' as const),
    minimumCost: result?.cost.toString() ?? null,
    independentTermCost: singleton.every((v) => v !== null)
      ? singleton.reduce<bigint>((a, v) => a + v, 0n).toString()
      : null,
    groups,
    states,
    work,
    scope: 'closed-identity-fixed-target-star-partition' as const,
    hardwareGlobalOptimumOrAdvantageProved: false as const,
  };
}
