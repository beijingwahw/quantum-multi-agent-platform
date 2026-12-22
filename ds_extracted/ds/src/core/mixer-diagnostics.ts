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
  /** Rank of [v, Av, A²v, …], a lower bound/equality for the linear orbit. */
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

function rank(matrix: number[][], epsilon = 1e-10): number {
  let row = 0;
  const columns = matrix[0]?.length ?? 0;
  for (let col = 0; col < columns && row < matrix.length; col++) {
    let pivot = row;
    for (let i = row + 1; i < matrix.length; i++) {
      if (Math.abs(matrix[i]![col]!) > Math.abs(matrix[pivot]![col]!)) pivot = i;
    }
    if (Math.abs(matrix[pivot]![col]!) <= epsilon) continue;
    [matrix[row], matrix[pivot]] = [matrix[pivot]!, matrix[row]!];
    const pivotRow = matrix[row]!;
    const scale = pivotRow[col]!;
    for (let j = col; j < columns; j++) pivotRow[j] = pivotRow[j]! / scale;
    for (let i = 0; i < matrix.length; i++) {
      if (i === row) continue;
      const factor = matrix[i]![col]!;
      if (Math.abs(factor) <= epsilon) continue;
      const targetRow = matrix[i]!;
      for (let j = col; j < columns; j++) targetRow[j] = targetRow[j]! - factor * pivotRow[j]!;
    }
    row++;
  }
  return row;
}

/** Compute connectedness and Krylov-orbit diagnostics for a constrained mixer. */
export function diagnoseMixerReachability(
  graph: MixerGraph,
  initialState: readonly number[] | number,
): ReachabilityDiagnostics {
  if (!Number.isInteger(graph.dimension) || graph.dimension < 1)
    throw new RangeError('dimension must be positive');
  const initial = typeof initialState === 'number' ? [initialState] : [...initialState];
  if (initial.length === 0) throw new RangeError('initialState must not be empty');
  for (const v of initial) validateVertex(v, graph.dimension);
  const adjacency = Array.from({ length: graph.dimension }, () => new Set<number>());
  for (const [a, b] of graph.edges) {
    validateVertex(a, graph.dimension);
    validateVertex(b, graph.dimension);
    if (a === b) continue;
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
  const vectors: number[][] = [];
  let vector = new Float64Array(graph.dimension);
  for (const v of initial) vector[v] = 1 / Math.sqrt(initial.length);
  // Krylov powers are intentionally indexed to preserve iteration order.
  // eslint-disable-next-line @typescript-eslint/prefer-for-of
  for (let k = 0; k < reachableList.length; k++) {
    vectors.push(Array.from(vector));
    const next = new Float64Array(graph.dimension);
    for (const v of reachableList) for (const w of adjacency[v]!) next[w] = next[w]! + vector[v]!;
    vector = next;
  }
  const krylov = Array.from({ length: graph.dimension }, (_, i) =>
    vectors.map((column) => column[i]!),
  );
  return {
    dimension: graph.dimension,
    edgeCount: graph.edges.filter(([a, b]) => a !== b).length,
    connectedComponents: components,
    reachableStates: reachableList.length,
    orbitDimension: rank(krylov),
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
