import { createHash } from 'node:crypto';
/** Small exact linear CNOT synthesis baseline, motivated by the exact
 * shard-synthesis goals of arXiv:2607.24195v3. Enumerates all legal nonempty
 * matching layers, then searches complete breadth-first depth levels over
 * invertible GF(2) maps. This is not the paper's STP algorithm or a
 * general optimal hardware compiler. */
export interface CnotArc {
  readonly control: number;
  readonly target: number;
}
export interface ExactCnotDepthRequest {
  readonly contextId: string;
  readonly qubits: number;
  /** Row bitmask: output q is parity of original input bits in targetRows[q]. */
  readonly targetRows: readonly number[];
  readonly allowedArcs: readonly CnotArc[];
  readonly maxStates: number;
  readonly maxLayerApplications: number;
}
type Layer = readonly CnotArc[];
const isArray = (v: unknown): boolean => Array.isArray(v);
function prepare(r: ExactCnotDepthRequest) {
  const { contextId, qubits: n, targetRows, allowedArcs, maxStates, maxLayerApplications } = r;
  if (
    typeof contextId !== 'string' ||
    !contextId.trim() ||
    !Number.isSafeInteger(n) ||
    n < 1 ||
    n > 5 ||
    !isArray(targetRows) ||
    targetRows.length !== n ||
    !Array.from(targetRows).every((x) => Number.isSafeInteger(x) && x > 0 && x < 1 << n) ||
    !isArray(allowedArcs) ||
    allowedArcs.length > n * (n - 1) ||
    !Number.isSafeInteger(maxStates) ||
    maxStates < 1 ||
    maxStates > 500_000 ||
    !Number.isSafeInteger(maxLayerApplications) ||
    maxLayerApplications < 1 ||
    maxLayerApplications > 20_000_000
  )
    throw new RangeError('Invalid bounded CNOT synthesis model');
  const tmp = [...targetRows];
  let rank = 0;
  for (let c = 0; c < n; c++) {
    const i = tmp.findIndex((v, j) => j >= rank && (v & (1 << c)) !== 0);
    if (i < 0) continue;
    [tmp[rank], tmp[i]] = [tmp[i]!, tmp[rank]!];
    for (let j = rank + 1; j < n; j++) if (tmp[j]! & (1 << c)) tmp[j]! ^= tmp[rank]!;
    rank++;
  }
  if (rank !== n) throw new RangeError('Target GF(2) map must be invertible');
  const seen = new Set<string>(),
    arcs = allowedArcs
      .map((e) => {
        if (
          !Number.isSafeInteger(e.control) ||
          !Number.isSafeInteger(e.target) ||
          e.control < 0 ||
          e.target < 0 ||
          e.control >= n ||
          e.target >= n ||
          e.control === e.target
        )
          throw new RangeError('Invalid directed CNOT arc');
        const id = e.control + ':' + e.target;
        if (seen.has(id)) throw new RangeError('Duplicate CNOT arc');
        seen.add(id);
        return { control: e.control, target: e.target };
      })
      .sort((a, b) => a.control - b.control || a.target - b.target);
  const identity = Array.from({ length: n }, (_, q) => 1 << q);
  const digest = createHash('sha256')
    .update(JSON.stringify([contextId, n, targetRows, arcs]))
    .digest('hex');
  const encode = (rows: readonly number[]) => rows.reduce((s, v, q) => s | (v << (q * n)), 0);
  const decode = (key: number) =>
    Array.from({ length: n }, (_, q) => (key >> (q * n)) & ((1 << n) - 1));
  return { n, arcs, seen, identity, digest, encode, decode };
}
function replay(n: number, arcs: Set<string>, layers: readonly Layer[]) {
  const rows = Array.from({ length: n }, (_, q) => 1 << q);
  for (const layer of layers) {
    if (!isArray(layer) || layer.length < 1) throw new RangeError('Empty CNOT layer');
    const occupied = new Set<number>();
    for (const e of layer) {
      if (
        !arcs.has(e.control + ':' + e.target) ||
        occupied.has(e.control) ||
        occupied.has(e.target)
      )
        throw new RangeError('Invalid CNOT layer incidence or allowed arc');
      occupied.add(e.control);
      occupied.add(e.target);
      rows[e.target]! ^= rows[e.control]!;
    }
  }
  return rows;
}
export function verifyCnotDepthWitness(r: ExactCnotDepthRequest, layers: readonly Layer[]) {
  const { n, seen, digest } = prepare(r);
  if (!isArray(layers) || layers.length > 500_000)
    throw new RangeError('Invalid bounded CNOT witness');
  const rows = replay(n, seen, layers);
  return {
    valid: rows.every((v, i) => v === r.targetRows[i]),
    contextDigest: digest,
    rows,
    depth: layers.length,
    cnotCount: layers.reduce((s, l) => s + l.length, 0),
  };
}
export function synthesizeExactCnotDepth(r: ExactCnotDepthRequest) {
  const { n, arcs, seen, identity, digest, encode, decode } = prepare(r);
  const target = encode(r.targetRows),
    root = encode(identity);
  const result = (
    status: 'optimal' | 'unreachable' | 'budget-exceeded',
    lowerBoundDepth: number,
    layers: Layer[] | null,
    states: number,
    layerApplications: number,
    unreachableInfluence: null | { input: number; output: number } = null,
  ) => ({
    status,
    contextDigest: digest,
    lowerBoundDepth,
    depth: layers === null ? null : layers.length,
    cnotCount: layers === null ? null : layers.reduce((s, l) => s + l.length, 0),
    layers,
    states,
    layerApplications,
    unreachableInfluence,
    gateCountOptimalityClaimed: false as const,
    scope: 'exact-small-directed-cnot-layer-depth' as const,
  });
  if (target === root) return result('optimal', 0, [], 1, 0);
  // Every nonzero input/output influence requires a directed graph path.
  const reachable = Array.from({ length: n }, (_, i) => 1 << i);
  for (const a of arcs) reachable[a.control]! |= 1 << a.target;
  for (let k = 0; k < n; k++)
    for (let j = 0; j < n; j++) if (reachable[j]! & (1 << k)) reachable[j]! |= reachable[k]!;
  for (let output = 0; output < n; output++)
    for (let inp = 0; inp < n; inp++)
      if ((r.targetRows[output]! & (1 << inp)) !== 0 && (reachable[inp]! & (1 << output)) === 0)
        return result('unreachable', 0, null, 1, 0, { input: inp, output });
  const layers: Layer[] = [];
  function enumerate(start: number, occupied: number, current: CnotArc[]) {
    if (current.length) layers.push(current.slice());
    for (let i = start; i < arcs.length; i++) {
      const a = arcs[i]!,
        mask = (1 << a.control) | (1 << a.target);
      if ((mask & occupied) !== 0) continue;
      current.push(a);
      enumerate(i + 1, occupied | mask, current);
      current.pop();
    }
  }
  enumerate(0, 0, []);
  // Each CNOT can at most double the support of a row or column per layer.
  const pop = (v: number) => {
    let c = 0;
    for (let x = v; x; x &= x - 1) c++;
    return c;
  };
  const maxSupport = Math.max(
    ...r.targetRows.map(pop),
    ...Array.from({ length: n }, (_, c) => r.targetRows.filter((v) => (v & (1 << c)) !== 0).length),
  );
  const supportBound = Math.max(1, Math.ceil(Math.log2(maxSupport)));
  const parents = new Map<number, { parent: number; layer: number }>([
    [root, { parent: root, layer: -1 }],
  ]);
  let frontier = [root],
    depth = 0,
    applications = 0;
  while (frontier.length) {
    const next: number[] = [];
    for (const key of frontier) {
      const rows = decode(key);
      for (let i = 0; i < layers.length; i++) {
        if (applications === r.maxLayerApplications)
          return result(
            'budget-exceeded',
            Math.max(supportBound, depth + 1),
            null,
            parents.size,
            applications,
          );
        applications++;
        const layer = layers[i]!,
          candidate = rows.slice();
        for (const a of layer) candidate[a.target]! ^= candidate[a.control]!;
        const k = encode(candidate);
        if (parents.has(k)) continue;
        if (parents.size === r.maxStates)
          return result(
            'budget-exceeded',
            Math.max(supportBound, depth + 1),
            null,
            parents.size,
            applications,
          );
        parents.set(k, { parent: key, layer: i });
        if (k === target) {
          const witness: Layer[] = [];
          for (let w = k; w !== root;) {
            const p = parents.get(w)!;
            witness.push(layers[p.layer]!);
            w = p.parent;
          }
          witness.reverse();
          if (
            witness.length !== depth + 1 ||
            !replay(n, seen, witness).every((v, j) => v === r.targetRows[j])
          )
            throw new Error('Exact CNOT synthesis replay failed');
          return result('optimal', depth + 1, witness, parents.size, applications);
        }
        next.push(k);
      }
    }
    frontier = next;
    depth++;
  }
  return result('unreachable', Math.max(supportBound, depth), null, parents.size, applications);
}
