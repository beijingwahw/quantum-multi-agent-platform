import { validateFiberGroup } from './subspace-kernel-context.js';
import type { SubspaceModel } from './subspace-optimizer.js';
/** Verify the declared compact fiber graph and find connected components
 * without expanding large cliques into quadratic edge lists. Multiplicity
 * counts repeated edges if arbitrary supplied groups overlap. This is graph
 * reachability, not full controllability or an optimization guarantee. */
export function diagnoseFeasibleFiberConnectivity(model: SubspaceModel, maxWork = 2_000_000) {
  const dim = model.dimension;
  if (
    !Number.isSafeInteger(dim) ||
    dim < 1 ||
    dim > 2 ** 21 ||
    !Number.isSafeInteger(maxWork) ||
    maxWork < 1 ||
    maxWork > 20_000_000 ||
    dim * (model.mixers.length + 1) > maxWork
  )
    throw new RangeError('Invalid bounded fiber connectivity context');
  const parent = Int32Array.from({ length: dim }, (_, i) => i),
    rank = new Uint8Array(dim);
  function find(v: number): number {
    let r = v;
    while (parent[r] !== r) r = parent[r]!;
    while (parent[v] !== v) {
      const next = parent[v]!;
      parent[v] = r;
      v = next;
    }
    return r;
  }
  function join(a: number, b: number) {
    let x = find(a),
      y = find(b);
    if (x === y) return;
    if (rank[x]! < rank[y]!) [x, y] = [y, x];
    parent[y] = x;
    if (rank[x] === rank[y]) rank[x]!++;
  }
  let edgeMultiplicity = 0n,
    nontrivialGroups = 0;
  for (const g of model.mixers) {
    validateFiberGroup(dim, g, 0, false);
    if (g.runs.length > 0) nontrivialGroups++;
    for (let i = 0; i < g.runs.length; i += 2) {
      const start = g.runs[i]!,
        end = g.runs[i + 1]!,
        k = end - start;
      edgeMultiplicity += (BigInt(k) * BigInt(k - 1)) / 2n;
      for (let j = start + 1; j < end; j++) join(g.order[start]!, g.order[j]!);
    }
  }
  const sizes = new Map<number, number>();
  for (let i = 0; i < dim; i++) {
    const r = find(i);
    sizes.set(r, (sizes.get(r) ?? 0) + 1);
  }
  return {
    dimension: dim,
    connectedComponents: sizes.size,
    componentSizes: [...sizes.values()].sort((a, b) => b - a),
    edgeMultiplicity: edgeMultiplicity.toString(),
    nontrivialGroups,
    connected: sizes.size === 1,
    allDeclaredMixerEdgesAbsent: edgeMultiplicity === 0n,
    graphReachabilityOnly: true as const,
    quantumOptimizationOrControllabilityCertified: false as const,
  };
}
