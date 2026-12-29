import { createHash } from 'node:crypto';

/** Local fixed-boundary SWAP-only reference (arXiv:2612.24816v1).
 * No gate merging, empty-site shortcuts, or claim of full-circuit optimality. */
export type SwapEdge = readonly [number, number];
export interface SwapBoundaryModel {
  readonly contextId: string;
  readonly sites: number;
  readonly edges: readonly SwapEdge[];
  /** Physical destination of the occupant of each original site. */
  readonly destinations: readonly number[];
  readonly feedbackVertices?: readonly number[];
}
const array = (x: unknown): boolean => Array.isArray(x);
const pair = (x: unknown): boolean => Array.isArray(x) && x.length === 2;
function prepare(model: SwapBoundaryModel) {
  const { contextId, sites: n, destinations, feedbackVertices } = model;
  if (
    typeof contextId !== 'string' ||
    !contextId.trim() ||
    !Number.isSafeInteger(n) ||
    n < 1 ||
    n > 256 ||
    !array(model.edges) ||
    model.edges.length > (n * (n - 1)) / 2 ||
    !array(destinations) ||
    destinations.length !== n
  )
    throw new RangeError('Invalid bounded SWAP boundary model');
  const site = (x: unknown): x is number =>
    typeof x === 'number' && Number.isSafeInteger(x) && x >= 0 && x < n;
  if (!Array.from(destinations).every(site) || new Set(destinations).size !== n)
    throw new RangeError('Boundary mapping must be a complete permutation');
  const key = (a: number, b: number) => Math.min(a, b) * n + Math.max(a, b);
  const edgeKeys = new Set<number>();
  const edges = model.edges
    .map((e): SwapEdge => {
      if (!pair(e) || !site(e[0]) || !site(e[1]) || e[0] === e[1] || edgeKeys.has(key(e[0], e[1])))
        throw new RangeError('Invalid or duplicate coupling edge');
      edgeKeys.add(key(e[0], e[1]));
      return [Math.min(e[0], e[1]), Math.max(e[0], e[1])];
    })
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let feedback: Set<number> | null = null;
  const roots = (excluded: ReadonlySet<number>) => {
    const parent = Array.from({ length: n }, (_, i) => i);
    const find = (x: number): number => {
      let root = x;
      while (parent[root] !== root) root = parent[root]!;
      while (parent[x] !== x) {
        const next = parent[x]!;
        parent[x] = root;
        x = next;
      }
      return root;
    };
    let cyclic = false;
    for (const [a, b] of edges) {
      if (excluded.has(a) || excluded.has(b)) continue;
      const u = find(a),
        v = find(b);
      if (u === v) cyclic = true;
      else parent[u] = v;
    }
    return { components: parent.map((_, i) => find(i)), cyclic };
  };
  if (feedbackVertices !== undefined) {
    if (
      !array(feedbackVertices) ||
      feedbackVertices.length > n ||
      !Array.from(feedbackVertices).every(site) ||
      new Set(feedbackVertices).size !== feedbackVertices.length
    )
      throw new RangeError('Invalid feedback vertex set');
    feedback = new Set(feedbackVertices);
    if (roots(feedback).cyclic)
      throw new RangeError('Declared feedback vertex set does not leave a forest');
  }
  const components = roots(new Set()).components;
  const digest = createHash('sha256')
    .update(JSON.stringify([contextId, n, edges, destinations]))
    .digest('hex');
  return { n, edges, edgeKeys, key, site, feedback, components, digest };
}
export function certifySingleSwapTransition(model: SwapBoundaryModel) {
  const p = prepare(model),
    { destinations: d } = model;
  const localMoves = d.every((v, u) => u === v || p.edgeKeys.has(p.key(u, v)));
  const fullInvolution = d.every((v, u) => d[v] === u);
  const restrictedInvolution =
    p.feedback === null ? null : [...p.feedback].every((u) => d[d[u]!] === u);
  if (localMoves && restrictedInvolution !== null && restrictedInvolution !== fullInvolution)
    throw new Error('Feedback vertex set certificate contradicted full involution');
  const matching =
    localMoves && fullInvolution ? d.flatMap((v, u): SwapEdge[] => (u < v ? [[u, v]] : [])) : null;
  const cycles: number[][] = [];
  const visited = new Set<number>();
  for (let u = 0; u < p.n; u++) {
    if (visited.has(u)) continue;
    const cycle: number[] = [];
    for (let v = u; !visited.has(v); v = d[v]!) {
      visited.add(v);
      cycle.push(v);
    }
    if (cycle.length > 1) cycles.push(cycle);
  }
  return {
    modelDigest: p.digest,
    localMoves,
    fullInvolution,
    restrictedInvolution,
    feedbackVertexCount: p.feedback?.size ?? null,
    oneLayerFeasible: matching !== null,
    matching,
    cycles,
    unrestrictedSwapCountLowerBound: cycles.reduce((s, c) => s + c.length - 1, 0),
    scope: 'fixed-boundary-complete-occupancy' as const,
  };
}
function replay(
  model: SwapBoundaryModel,
  p: ReturnType<typeof prepare>,
  layers: ReadonlyArray<readonly SwapEdge[]>,
) {
  if (!array(layers) || layers.length > 500_000)
    throw new RangeError('Invalid bounded SWAP witness');
  const occupants = Array.from({ length: p.n }, (_, i) => i);
  let count = 0;
  for (const layer of layers) {
    if (!array(layer) || layer.length === 0 || layer.length > Math.floor(p.n / 2))
      throw new RangeError('Invalid SWAP layer');
    const used = new Set<number>();
    for (const edge of layer) {
      if (
        !pair(edge) ||
        !p.site(edge[0]) ||
        !p.site(edge[1]) ||
        !p.edgeKeys.has(p.key(edge[0], edge[1])) ||
        used.has(edge[0]) ||
        used.has(edge[1])
      )
        throw new RangeError('SWAP layer is not a coupling matching');
      const [a, b] = edge;
      used.add(a);
      used.add(b);
      [occupants[a], occupants[b]] = [occupants[b]!, occupants[a]!];
      count++;
    }
  }
  return {
    modelDigest: p.digest,
    valid: occupants.every((u, v) => model.destinations[u] === v),
    depth: layers.length,
    swapCount: count,
    occupants,
  };
}
export function verifySwapBoundaryWitness(
  model: SwapBoundaryModel,
  layers: ReadonlyArray<readonly SwapEdge[]>,
) {
  return replay(model, prepare(model), layers);
}
export interface ExactSwapBoundaryRequest extends SwapBoundaryModel {
  readonly maxMatchings: number;
  readonly maxStates: number;
  readonly maxTransitions: number;
}
export function solveExactSwapBoundary(r: ExactSwapBoundaryRequest) {
  const p = prepare(r);
  if (
    p.n > 8 ||
    !Number.isSafeInteger(r.maxMatchings) ||
    r.maxMatchings < 1 ||
    r.maxMatchings > 100_000 ||
    !Number.isSafeInteger(r.maxStates) ||
    r.maxStates < 1 ||
    r.maxStates > 100_000 ||
    !Number.isSafeInteger(r.maxTransitions) ||
    r.maxTransitions < 1 ||
    r.maxTransitions > 20_000_000
  )
    throw new RangeError('Invalid bounded exact SWAP search');
  type Layer = readonly SwapEdge[];
  type Node = { occupants: number[]; cost: number; parent: string | null; layer: Layer | null };
  const start = Array.from({ length: p.n }, (_, i) => i);
  const target = start.slice();
  for (let u = 0; u < p.n; u++) target[r.destinations[u]!] = u;
  const encode = (x: readonly number[]) => x.join(',');
  const first = encode(start),
    goal = encode(target);
  let transitions = 0,
    depth = 0,
    discovered = 1;
  const matchings: Layer[] = [];
  const nodes = new Map<string, Node>([
    [first, { occupants: start, cost: 0, parent: null, layer: null }],
  ]);
  const result = (
    status: 'optimal' | 'unreachable' | 'budget-exceeded',
    layers: Layer[] | null,
    lowerBoundDepth: number,
  ) => ({
    status,
    modelDigest: p.digest,
    layers,
    lowerBoundDepth,
    depth: layers?.length ?? null,
    swapCount: layers?.reduce((s, l) => s + l.length, 0) ?? null,
    lexicographicOptimalityProven: status === 'optimal',
    states: discovered,
    transitions,
    enumeratedMatchings: matchings.length,
    scope: 'fixed-boundary-swap-layer-depth-then-count' as const,
  });
  if (first === goal) return result('optimal', [], 0);
  if (r.destinations.some((v, u) => p.components[u] !== p.components[v]))
    return result('unreachable', null, 0);
  const generate = (begin: number, mask: number, current: SwapEdge[]): boolean => {
    if (current.length) {
      if (matchings.length === r.maxMatchings) return false;
      matchings.push(current.slice());
    }
    for (let i = begin; i < p.edges.length; i++) {
      const edge = p.edges[i]!,
        bits = (1 << edge[0]) | (1 << edge[1]);
      if (mask & bits) continue;
      current.push(edge);
      if (!generate(i + 1, mask | bits, current)) return false;
      current.pop();
    }
    return true;
  };
  if (!generate(0, 0, [])) return result('budget-exceeded', null, 1);
  let frontier = [first];
  while (frontier.length) {
    const next = new Map<string, Node>();
    for (const parent of frontier) {
      const node = nodes.get(parent)!;
      for (const layer of matchings) {
        if (transitions === r.maxTransitions) return result('budget-exceeded', null, depth + 1);
        transitions++;
        const occupants = node.occupants.slice();
        for (const [a, b] of layer) [occupants[a], occupants[b]] = [occupants[b]!, occupants[a]!];
        const key = encode(occupants);
        if (nodes.has(key)) continue;
        const old = next.get(key),
          cost = node.cost + layer.length;
        if (old === undefined && nodes.size + next.size === r.maxStates)
          return result('budget-exceeded', null, depth + 1);
        if (old === undefined) discovered++;
        if (old === undefined || cost < old.cost) next.set(key, { occupants, cost, parent, layer });
      }
    }
    depth++;
    for (const [key, node] of next) nodes.set(key, node);
    if (next.has(goal)) {
      const layers: Layer[] = [];
      for (let key = goal; key !== first;) {
        const node = nodes.get(key)!;
        if (node.layer === null || node.parent === null) throw new Error('Broken SWAP parent');
        layers.push(node.layer);
        key = node.parent;
      }
      layers.reverse();
      const proof = replay(r, p, layers);
      if (!proof.valid || proof.depth !== depth || proof.swapCount !== nodes.get(goal)!.cost)
        throw new Error('Exact SWAP witness replay failed');
      return result('optimal', layers, depth);
    }
    frontier = [...next.keys()];
  }
  return result('unreachable', null, depth);
}
