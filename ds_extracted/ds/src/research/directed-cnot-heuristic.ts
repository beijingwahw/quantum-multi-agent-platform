import { createHash } from 'node:crypto';
import { parseBinaryRow, binaryMaskToRow, gf2Rank } from './binary-linear.js';
import type { CnotArc } from './exact-cnot-depth.js';

/** Bounded ancilla-free directed synthesis reference. Compares plain routed
 * row elimination with common-state disjoint positive-gain preprocessing.
 * Not a replication of LOWER or an optimal arbitrary-topology compiler. */
export interface DirectedCnotHeuristicRequest {
  readonly contextId: string;
  readonly qubits: number;
  /** Coordinate zero is the first character of each parity mask. */
  readonly targetRows: readonly string[];
  readonly allowedArcs: readonly CnotArc[];
  readonly maxGatesPerCandidate: number;
  readonly maxPreprocessingLayers: number;
}
type Layer = CnotArc[];
type Strategy = 'gaussian' | 'positive-gain-layer';
type Candidate =
  | {
      strategy: Strategy;
      status: 'feasible';
      preLayers: number;
      layers: Layer[];
      depth: number;
      cnotCount: number;
    }
  | {
      strategy: Strategy;
      status: 'budget-exceeded' | 'heuristic-stalled';
      preLayers: number;
      layers: null;
      depth: null;
      cnotCount: null;
    };
const isArray = (x: unknown): boolean => Array.isArray(x);
const pop = (x: bigint) => {
  let count = 0;
  for (let v = x; v !== 0n; v &= v - 1n) count++;
  return count;
};
const key = (a: CnotArc) => a.control + ':' + a.target;
function prepare(r: DirectedCnotHeuristicRequest) {
  const {
    contextId,
    qubits: n,
    targetRows,
    allowedArcs,
    maxGatesPerCandidate,
    maxPreprocessingLayers,
  } = r;
  if (
    typeof contextId !== 'string' ||
    !contextId.trim() ||
    !Number.isSafeInteger(n) ||
    n < 1 ||
    n > 64 ||
    !isArray(targetRows) ||
    targetRows.length !== n ||
    !isArray(allowedArcs) ||
    allowedArcs.length > n * (n - 1) ||
    !Number.isSafeInteger(maxGatesPerCandidate) ||
    maxGatesPerCandidate < 0 ||
    maxGatesPerCandidate > 1_000_000 ||
    !Number.isSafeInteger(maxPreprocessingLayers) ||
    maxPreprocessingLayers < 0 ||
    maxPreprocessingLayers > 256
  )
    throw new RangeError('Invalid bounded directed CNOT heuristic model');
  const rows = Array.from(targetRows, (row) => parseBinaryRow(row, n, 'target'));
  if (gf2Rank(rows) !== n) throw new RangeError('Target GF(2) map must be invertible');
  const arcs = Array.from(allowedArcs, (a) => {
    const raw: unknown = a;
    if (
      raw === null ||
      typeof raw !== 'object' ||
      !Number.isSafeInteger(a.control) ||
      !Number.isSafeInteger(a.target) ||
      a.control < 0 ||
      a.target < 0 ||
      a.control >= n ||
      a.target >= n ||
      a.control === a.target
    )
      throw new RangeError('Invalid directed CNOT arc');
    return { control: a.control, target: a.target };
  }).sort((a, b) => a.control - b.control || a.target - b.target);
  const seen = new Set(arcs.map(key));
  if (seen.size !== arcs.length) throw new RangeError('Duplicate directed CNOT arc');
  const neighbors = Array.from({ length: n }, (_, i) =>
    arcs.filter((a) => a.control === i).map((a) => a.target),
  );
  const paths = Array.from({ length: n }, (_, source) => {
    const parent = new Int32Array(n).fill(-1),
      queue = [source];
    parent[source] = source;
    for (const current of queue)
      for (const next of neighbors[current]!)
        if (parent[next] === -1) {
          parent[next] = current;
          queue.push(next);
        }
    return Array.from({ length: n }, (_, target) => {
      if (parent[target] === -1) return null;
      const path = [target];
      while (path.at(-1) !== source) path.push(parent[path.at(-1)!]!);
      return path.reverse();
    });
  });
  return {
    n,
    rows,
    arcs,
    seen,
    paths,
    identity: Array.from({ length: n }, (_, i) => 1n << BigInt(i)),
    contextDigest: createHash('sha256')
      .update(JSON.stringify([contextId, n, targetRows, arcs]))
      .digest('hex'),
  };
}
/** A path of length k implements exactly one remote CNOT with 4k-4 native
 * CNOTs for k>=2, restoring every intermediate wire without ancillas. */
function pathGates(path: readonly number[]) {
  const k = path.length - 1,
    gates: CnotArc[] = [];
  const edge = (i: number) => gates.push({ control: path[i]!, target: path[i + 1]! });
  for (let i = 0; i < k; i++) edge(i);
  if (k > 1) {
    for (let i = k - 2; i >= 0; i--) edge(i);
    for (let i = 1; i < k; i++) edge(i);
    for (let i = k - 2; i >= 1; i--) edge(i);
  }
  return gates;
}
function replay(n: number, seen: Set<string>, layers: readonly Layer[], maxGates: number) {
  const rows = Array.from({ length: n }, (_, i) => 1n << BigInt(i));
  let gateCount = 0;
  if (!isArray(layers) || layers.length > maxGates)
    throw new RangeError('CNOT witness exceeds gate budget');
  for (const l of layers) {
    if (!isArray(l) || l.length === 0 || l.length > Math.floor(n / 2))
      throw new RangeError('Invalid CNOT layer');
    const endpoints = new Set<number>();
    for (const a of l) {
      if (!seen.has(key(a)) || endpoints.has(a.control) || endpoints.has(a.target))
        throw new RangeError('CNOT layer violates topology or exclusivity');
      endpoints.add(a.control);
      endpoints.add(a.target);
      rows[a.target]! ^= rows[a.control]!;
      if (++gateCount > maxGates) throw new RangeError('CNOT witness exceeds gate budget');
    }
  }
  return { rows, gateCount };
}
export function verifyDirectedCnotHeuristicWitness(
  r: DirectedCnotHeuristicRequest,
  layers: readonly Layer[],
) {
  const p = prepare(r),
    actual = replay(p.n, p.seen, layers, r.maxGatesPerCandidate);
  return {
    valid: actual.rows.every((v, i) => v === p.rows[i]),
    contextDigest: p.contextDigest,
    depth: layers.length,
    cnotCount: actual.gateCount,
    rows: actual.rows.map((v) => binaryMaskToRow(v, p.n)),
  };
}
export function synthesizeDirectedCnotHeuristic(
  r: DirectedCnotHeuristicRequest,
  onlyStrategy?: Strategy,
) {
  const rawStrategy: unknown = onlyStrategy;
  if (
    rawStrategy !== undefined &&
    rawStrategy !== 'gaussian' &&
    rawStrategy !== 'positive-gain-layer'
  )
    throw new RangeError('Invalid synthesis strategy');
  const p = prepare(r),
    { n, rows, identity, paths, arcs } = p;
  let lowerBoundDepth = 0;
  let unreachableInfluence: null | { input: number; output: number } = null;
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++)
      if ((rows[j]! & (1n << BigInt(i))) !== 0n) {
        const path = paths[i]![j] ?? null;
        if (path === null) {
          unreachableInfluence = { input: i, output: j };
          break;
        }
        lowerBoundDepth = Math.max(lowerBoundDepth, path.length - 1);
      }
  const support = Math.max(
    ...rows.map(pop),
    ...Array.from(
      { length: n },
      (_, i) => rows.filter((row) => (row & (1n << BigInt(i))) !== 0n).length,
    ),
  );
  lowerBoundDepth = Math.max(
    lowerBoundDepth,
    Math.ceil(Math.log2(support)),
    rows.some((v, i) => v !== identity[i]) ? 1 : 0,
  );
  const attempt = (strategy: Strategy): Candidate => {
    const working = rows.slice(),
      reduction: CnotArc[] = [];
    let preLayers = 0;
    const fail = (status: 'budget-exceeded' | 'heuristic-stalled'): Candidate => ({
      strategy,
      status,
      preLayers,
      layers: null,
      depth: null,
      cnotCount: null,
    });
    const apply = (gates: readonly CnotArc[]) => {
      if (gates.length > r.maxGatesPerCandidate - reduction.length) return false;
      for (const g of gates) {
        working[g.target]! ^= working[g.control]!;
        reduction.push(g);
      }
      return true;
    };
    if (strategy === 'positive-gain-layer')
      for (; preLayers < r.maxPreprocessingLayers; preLayers++) {
        const scored = arcs
          .map((a) => ({
            a,
            gain: pop(working[a.target]!) - pop(working[a.target]! ^ working[a.control]!),
          }))
          .filter((x) => x.gain > 0)
          .sort((a, b) => b.gain - a.gain || a.a.control - b.a.control || a.a.target - b.a.target);
        const used = new Set<number>(),
          layer: CnotArc[] = [];
        for (const { a } of scored)
          if (!used.has(a.control) && !used.has(a.target)) {
            used.add(a.control);
            used.add(a.target);
            layer.push(a);
          }
        if (layer.length === 0) break;
        if (!apply(layer)) return fail('budget-exceeded');
      }
    for (let c = 0; c < n; c++) {
      const bit = 1n << BigInt(c);
      if ((working[c]! & bit) === 0n) {
        let pivot = -1,
          best = Infinity;
        for (let j = c + 1; j < n; j++)
          if ((working[j]! & bit) !== 0n) {
            const forward = paths[c]![j],
              back = paths[j]![c];
            if (forward && back) {
              const cost = pathGates(forward).length * 2 + pathGates(back).length;
              if (cost < best) {
                best = cost;
                pivot = j;
              }
            }
          }
        if (pivot < 0) return fail('heuristic-stalled');
        const forward = pathGates(paths[c]![pivot]!),
          back = pathGates(paths[pivot]![c]!);
        if (!apply([...forward, ...back, ...forward])) return fail('budget-exceeded');
      }
      for (let j = 0; j < n; j++)
        if (j !== c && (working[j]! & bit) !== 0n) {
          const path = paths[c]![j];
          if (!path) return fail('heuristic-stalled');
          if (!apply(pathGates(path))) return fail('budget-exceeded');
        }
    }
    if (!working.every((v, i) => v === identity[i]))
      throw new Error('Directed row elimination failed exact replay');
    // Every reduction gate is its own inverse. Disjoint occurrences commute;
    // preserve the original order of every shared-wire pair.
    const layers: Layer[] = [],
      last = new Int32Array(n).fill(-1);
    for (const g of reduction.reverse()) {
      const depth = 1 + Math.max(last[g.control]!, last[g.target]!);
      (layers[depth] ??= []).push(g);
      last[g.control] = last[g.target] = depth;
    }
    const verified = replay(n, p.seen, layers, r.maxGatesPerCandidate);
    if (!verified.rows.every((v, i) => v === rows[i]))
      throw new Error('Synthesized directed CNOT witness failed exact replay');
    return {
      strategy,
      status: 'feasible' as const,
      preLayers,
      layers,
      depth: layers.length,
      cnotCount: verified.gateCount,
    };
  };
  if (unreachableInfluence !== null)
    return {
      status: 'unreachable' as const,
      contextDigest: p.contextDigest,
      lowerBoundDepth,
      unreachableInfluence,
      candidates: [],
      selected: null,
      depthOptimalityProven: false,
    };
  const candidates =
    onlyStrategy === undefined
      ? [attempt('gaussian'), attempt('positive-gain-layer')]
      : [attempt(onlyStrategy)];
  const feasible = candidates
    .filter((c): c is Extract<Candidate, { status: 'feasible' }> => c.status === 'feasible')
    .sort((a, b) => a.depth - b.depth || a.cnotCount - b.cnotCount);
  const selected = feasible[0] ?? null;
  return {
    status: selected === null ? ('no-feasible-witness' as const) : ('feasible' as const),
    contextDigest: p.contextDigest,
    lowerBoundDepth,
    unreachableInfluence: null,
    candidates: candidates.map(({ layers: _, ...c }) => c),
    selected,
    depthOptimalityProven: selected?.depth === lowerBoundDepth,
  };
}
