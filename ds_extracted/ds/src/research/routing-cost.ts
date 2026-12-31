import { isRoutingLabel, routingEdgeKey } from './routing-labels.js';

/** Topology-aware lower bound for compiler routing overhead. */

export interface RoutingCostMapping {
  readonly logical: string;
  readonly physical: string;
}

export interface RoutingCostOperation {
  readonly logicalA: string;
  readonly logicalB: string;
}

export interface RoutingCostEstimate {
  /** Maximum individual distance deficit, not their sum: SWAPs can serve multiple operations. */
  readonly totalSwapLowerBound: number;
  readonly perOperationSwapLowerBound: readonly number[];
  readonly unreachableOperationIndices: readonly number[];
  readonly unmappedOperationIndices: readonly number[];
  readonly disconnectedOperationIndices: readonly number[];
}

/**
 * Evidence for how closely a routed circuit met the static topology bound.
 * This is a consistency/diagnostic report, not an optimality proof: the
 * bound is computed for the initial mapping and does not model remapping.
 */
export interface RoutingSwapGap {
  readonly valid: boolean;
  readonly reasons: readonly string[];
  readonly lowerBound: number;
  readonly observedSwaps: number;
  readonly additiveGap: number | null;
  readonly observedToLowerBoundRatio: number | null;
  readonly meetsLowerBound: boolean;
}

function shortestPath(
  start: string,
  goal: string,
  adjacency: ReadonlyMap<string, ReadonlySet<string>>,
): number | null {
  if (start === goal) return 0;
  const queue: Array<[string, number]> = [[start, 0]];
  const seen = new Set([start]);
  for (const [node, distance] of queue) {
    for (const next of adjacency.get(node) ?? []) {
      if (next === goal) return distance + 1;
      if (!seen.has(next)) {
        seen.add(next);
        queue.push([next, distance + 1]);
      }
    }
  }
  return null;
}

/**
 * Estimate the static SWAP lower bound before a mutable routing pass.
 * In a fixed initial layout with adjacent SWAPs, each SWAP reduces any given
 * pair distance by at most one. One SWAP may help multiple gates, so only
 * the maximum distance deficit is a global lower bound, not their sum.
 * Gate resynthesis or free initial remapping is outside this model.
 */
export function estimateRoutingSwapLowerBound(
  mapping: readonly RoutingCostMapping[],
  couplingEdges: ReadonlyArray<readonly [string, string]>,
  operations: readonly RoutingCostOperation[],
): RoutingCostEstimate {
  const logicalToPhysical = new Map<string, string>();
  const physicalOwners = new Set<string>();
  for (const entry of mapping) {
    if (
      !isRoutingLabel(entry.logical) ||
      !isRoutingLabel(entry.physical) ||
      logicalToPhysical.has(entry.logical)
    ) {
      throw new RangeError('Routing mapping must use nonempty unique logical labels');
    }
    if (physicalOwners.has(entry.physical)) {
      throw new RangeError('Routing mapping must be injective over physical labels');
    }
    logicalToPhysical.set(entry.logical, entry.physical);
    physicalOwners.add(entry.physical);
  }
  const adjacency = new Map<string, Set<string>>();
  const edges = new Set<string>();
  for (const [a, b] of couplingEdges) {
    if (!isRoutingLabel(a) || !isRoutingLabel(b) || a === b)
      throw new RangeError('Routing coupling edges must be distinct labels');
    const key = routingEdgeKey(a, b);
    if (edges.has(key)) continue;
    edges.add(key);
    adjacency.set(a, adjacency.get(a) ?? new Set());
    adjacency.set(b, adjacency.get(b) ?? new Set());
    adjacency.get(a)!.add(b);
    adjacency.get(b)!.add(a);
  }
  const perOperationSwapLowerBound: number[] = [];
  const unreachableOperationIndices: number[] = [];
  const unmappedOperationIndices: number[] = [];
  const disconnectedOperationIndices: number[] = [];
  for (const [index, operation] of operations.entries()) {
    const physicalA = logicalToPhysical.get(operation.logicalA);
    const physicalB = logicalToPhysical.get(operation.logicalB);
    if (
      !isRoutingLabel(operation.logicalA) ||
      !isRoutingLabel(operation.logicalB) ||
      !physicalA ||
      !physicalB ||
      physicalA === physicalB
    ) {
      unreachableOperationIndices.push(index);
      unmappedOperationIndices.push(index);
      perOperationSwapLowerBound.push(0);
      continue;
    }
    const distance = shortestPath(physicalA, physicalB, adjacency);
    if (distance === null) {
      unreachableOperationIndices.push(index);
      disconnectedOperationIndices.push(index);
      perOperationSwapLowerBound.push(0);
    } else {
      perOperationSwapLowerBound.push(Math.max(0, distance - 1));
    }
  }
  return {
    totalSwapLowerBound: perOperationSwapLowerBound.reduce((max, value) => Math.max(max, value), 0),
    perOperationSwapLowerBound,
    unreachableOperationIndices,
    unmappedOperationIndices,
    disconnectedOperationIndices,
  };
}

function isSafeCountVector(value: unknown): value is readonly number[] {
  if (!Array.isArray(value)) return false;
  const items: readonly unknown[] = value;
  return Array.from(items).every(
    (item) => typeof item === 'number' && Number.isSafeInteger(item) && item >= 0,
  );
}

/** Validate the internal structure of imported routing-bound evidence. */
function validateRoutingCostEstimate(estimate: RoutingCostEstimate): void {
  const bounds = estimate.perOperationSwapLowerBound;
  if (!isSafeCountVector(bounds)) {
    throw new RangeError('Routing operation bounds must be safe non-negative integers');
  }
  const max = bounds.reduce((largest, value) => Math.max(largest, value), 0);
  if (estimate.totalSwapLowerBound !== max) {
    throw new RangeError('Routing lower bound must equal the maximum operation bound');
  }
  const indexSet = (values: readonly number[]): Set<number> => {
    if (
      !isSafeCountVector(values) ||
      values.some((i) => i >= bounds.length) ||
      new Set(values).size !== values.length
    ) {
      throw new RangeError('Routing operation indices must be unique and in bounds');
    }
    return new Set(values);
  };
  const unreachable = indexSet(estimate.unreachableOperationIndices);
  const unmapped = indexSet(estimate.unmappedOperationIndices);
  const disconnected = indexSet(estimate.disconnectedOperationIndices);
  if (
    unreachable.size !== unmapped.size + disconnected.size ||
    [...unmapped].some((i) => disconnected.has(i) || !unreachable.has(i)) ||
    [...disconnected].some((i) => !unreachable.has(i)) ||
    [...unreachable].some((i) => bounds[i] !== 0)
  ) {
    throw new RangeError(
      'Routing unreachable evidence must partition unmapped and disconnected indices',
    );
  }
}

/**
 * Compare a compiler's observed SWAP count with the topology lower bound.
 * A count below the bound is rejected rather than normalized away. Unmapped
 * or disconnected operations make the comparison non-comparable.
 */
export function evaluateRoutingSwapGap(
  estimate: RoutingCostEstimate,
  observedSwaps: number,
): RoutingSwapGap {
  if (!Number.isSafeInteger(observedSwaps) || observedSwaps < 0) {
    throw new RangeError('Observed routing SWAPs must be a safe non-negative integer');
  }
  if (!Number.isSafeInteger(estimate.totalSwapLowerBound) || estimate.totalSwapLowerBound < 0) {
    throw new RangeError('Routing lower bound must be a safe non-negative integer');
  }
  validateRoutingCostEstimate(estimate);
  const reasons: string[] = [];
  if (estimate.unmappedOperationIndices.length > 0) reasons.push('unmapped-operations');
  if (estimate.disconnectedOperationIndices.length > 0) reasons.push('disconnected-operations');
  const comparable = reasons.length === 0;
  const additiveGap = comparable ? observedSwaps - estimate.totalSwapLowerBound : null;
  if (comparable && observedSwaps < estimate.totalSwapLowerBound) {
    reasons.push('observed-below-lower-bound');
  }
  const meetsLowerBound = comparable && observedSwaps >= estimate.totalSwapLowerBound;
  return {
    valid: reasons.length === 0,
    reasons,
    lowerBound: estimate.totalSwapLowerBound,
    observedSwaps,
    additiveGap,
    observedToLowerBoundRatio:
      comparable && estimate.totalSwapLowerBound > 0
        ? observedSwaps / estimate.totalSwapLowerBound
        : null,
    meetsLowerBound,
  };
}
