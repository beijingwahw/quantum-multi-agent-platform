/**
 * Diagnostics for constrained mixers.
 *
 * Feasibility and graph connectivity are not enough to describe a shallow
 * QAOA mixer.  This module computes the reachable orbit of an initial state
 * under a real symmetric mixer and exposes a deterministic, hardware-neutral
 * partition plan for locally acting Grover mixers.
 */

export interface MixerGraph {
  readonly dimension: number;
  /** Undirected edges. Duplicate edges are ignored. */
  readonly edges: ReadonlyArray<readonly [number, number]>;
}

export interface ReachabilityDiagnostics {
  readonly dimension: number;
  readonly edgeCount: number;
  readonly connectedComponents: number;
  readonly reachableStates: number;
  /** Numerical dimension of the cyclic subspace span{v, Av, A²v, …}. */
  readonly orbitDimension: number;
  readonly initialSupport: number;
}

export interface LocalGroverPartition {
  readonly partitions: ReadonlyArray<readonly number[]>;
  readonly partitionCount: number;
  readonly estimatedGlobalControlledPhaseDepth: number;
  readonly estimatedLocalPhaseDepth: number;
}

function validateVertex(vertex: number, dimension: number): void {
  if (!Number.isInteger(vertex) || vertex < 0 || vertex >= dimension) {
    throw new RangeError(`vertex ${vertex} is outside [0, ${dimension})`);
  }
}

function dot(a: Float64Array, b: Float64Array): number {
  let result = 0;
  for (let i = 0; i < a.length; i++) result += a[i]! * b[i]!;
  return result;
}

/**
 * Orthogonalized Krylov basis (two-pass modified Gram–Schmidt). Normalizing
 * every vector avoids exponentially growing raw adjacency powers. The result
 * is a numerical rank estimate, not exact Lie-algebra controllability.
 */
function krylovDimension(
  adjacency: ReadonlyArray<ReadonlySet<number>>,
  initial: readonly number[],
  reachable: readonly number[],
  epsilon = 1e-10,
): number {
  const first = new Float64Array(adjacency.length);
  for (const v of initial) first[v] = 1 / Math.sqrt(initial.length);
  const basis = [first];
  while (basis.length < reachable.length) {
    const current = basis[basis.length - 1]!;
    const next = new Float64Array(adjacency.length);
    for (const v of reachable) {
      for (const w of adjacency[v]!) next[w] = next[w]! + current[v]!;
    }
    const scale = Math.sqrt(dot(next, next));
    for (let pass = 0; pass < 2; pass++) {
      for (const q of basis) {
        const projection = dot(next, q);
        for (const v of reachable) next[v] = next[v]! - projection * q[v]!;
      }
    }
    const norm = Math.sqrt(dot(next, next));
    if (norm <= epsilon * Math.max(1, scale)) break;
    for (const v of reachable) next[v] = next[v]! / norm;
    basis.push(next);
  }
  return basis.length;
}

/** Compute connectedness and Krylov-orbit diagnostics for a constrained mixer. */
export function diagnoseMixerReachability(
  graph: MixerGraph,
  initialState: readonly number[] | number,
): ReachabilityDiagnostics {
  if (!Number.isInteger(graph.dimension) || graph.dimension < 1)
    throw new RangeError('dimension must be positive');
  const initial = typeof initialState === 'number' ? [initialState] : [...new Set(initialState)];
  if (initial.length === 0) throw new RangeError('initialState must not be empty');
  for (const v of initial) validateVertex(v, graph.dimension);
  const adjacency = Array.from({ length: graph.dimension }, () => new Set<number>());
  let edgeCount = 0;
  for (const [a, b] of graph.edges) {
    validateVertex(a, graph.dimension);
    validateVertex(b, graph.dimension);
    if (a === b || adjacency[a]!.has(b)) continue;
    edgeCount++;
    adjacency[a]!.add(b);
    adjacency[b]!.add(a);
  }
  const seen = new Uint8Array(graph.dimension);
  let components = 0;
  for (let root = 0; root < graph.dimension; root++) {
    if (seen[root]) continue;
    components++;
    const queue = [root];
    seen[root] = 1;
    // The BFS queue grows while it is traversed.
    // eslint-disable-next-line @typescript-eslint/prefer-for-of
    for (let i = 0; i < queue.length; i++) {
      for (const next of adjacency[queue[i]!]!)
        if (!seen[next]) {
          seen[next] = 1;
          queue.push(next);
        }
    }
  }
  const reachable = new Uint8Array(graph.dimension);
  const queue = initial.slice();
  for (const v of queue) reachable[v] = 1;
  // The BFS queue grows while it is traversed.
  // eslint-disable-next-line @typescript-eslint/prefer-for-of
  for (let i = 0; i < queue.length; i++) {
    for (const next of adjacency[queue[i]!]!)
      if (!reachable[next]) {
        reachable[next] = 1;
        queue.push(next);
      }
  }
  const reachableList = queue;
  return {
    dimension: graph.dimension,
    edgeCount,
    connectedComponents: components,
    reachableStates: reachableList.length,
    orbitDimension: krylovDimension(adjacency, initial, reachableList),
    initialSupport: initial.length,
  };
}

/**
 * Produce a conservative local-Grover partition plan.  The plan is only a
 * circuit-cost estimate; it does not claim the partitions preserve a given
 * problem's objective without a separate simulation.
 */
export function planLocalGroverPartitions(
  qubits: number,
  partitionSize: number,
): LocalGroverPartition {
  if (!Number.isInteger(qubits) || qubits < 1) throw new RangeError('qubits must be positive');
  if (!Number.isInteger(partitionSize) || partitionSize < 1)
    throw new RangeError('partitionSize must be positive');
  const partitions: number[][] = [];
  for (let start = 0; start < qubits; start += partitionSize) {
    partitions.push(
      Array.from({ length: Math.min(partitionSize, qubits - start) }, (_, i) => start + i),
    );
  }
  return {
    partitions,
    partitionCount: partitions.length,
    estimatedGlobalControlledPhaseDepth: qubits,
    estimatedLocalPhaseDepth: Math.max(...partitions.map((p) => p.length)),
  };
}
