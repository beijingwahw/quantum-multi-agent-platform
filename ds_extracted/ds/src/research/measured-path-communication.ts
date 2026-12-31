/** Finite exact perfect-readout parity-path compression.
 * arXiv:2612.45418v1 §IV.3: one parity bit reveals the endpoint sign of
 * a measured path; a spanning measured path can also destroy protection.
 * This is a declared graph/protocol certificate, not asymptotic percolation. */
export interface MeasuredParityEdge {
  readonly id: string;
  readonly left: string;
  readonly right: string;
  readonly parity: 0 | 1;
}
export interface MeasuredParityQuery {
  readonly id: string;
  readonly left: string;
  readonly right: string;
}
export interface MeasuredPathCommunicationRequest {
  readonly vertices: readonly string[];
  readonly measuredEdges: readonly MeasuredParityEdge[];
  readonly queries: readonly MeasuredParityQuery[];
  /** Declare two disjoint logical-X boundaries for the protected-crossing check. */
  readonly boundaries: readonly [readonly string[], readonly string[]];
  readonly readoutModel: 'perfect-measured-parity';
}
export function certifyMeasuredPathCommunication(r: MeasuredPathCommunicationRequest) {
  const model: unknown = r.readoutModel;
  if (
    model !== 'perfect-measured-parity' ||
    r.vertices.length > 2048 ||
    r.measuredEdges.length > 4096 ||
    r.queries.length > 1024
  )
    throw new RangeError('Invalid bounded measured-path communication context');
  const validate = (id: string) => {
    if (typeof id !== 'string' || !id.trim() || id.length > 256)
      throw new RangeError('Invalid measured-path ID');
  };
  const vertices = new Map<string, number>();
  r.vertices.forEach((id, i) => {
    validate(id);
    if (vertices.has(id)) throw new RangeError('Duplicate vertex');
    vertices.set(id, i);
  });
  const get = (id: string) => {
    const v = vertices.get(id);
    if (v === undefined) throw new RangeError('Unknown measured-path vertex');
    return v;
  };
  const adj = Array.from(
    { length: vertices.size },
    () => [] as Array<{ to: number; parity: number; id: string }>,
  );
  const edgeIds = new Set<string>();
  for (const e of r.measuredEdges) {
    validate(e.id);
    const parity: unknown = e.parity;
    const a = get(e.left),
      b = get(e.right);
    if (a === b || edgeIds.has(e.id) || (parity !== 0 && parity !== 1))
      throw new RangeError('Invalid measured edge');
    edgeIds.add(e.id);
    adj[a]!.push({ to: b, parity, id: e.id });
    adj[b]!.push({ to: a, parity, id: e.id });
  }
  const root = new Array<number>(vertices.size).fill(-1),
    offset = new Array<number>(vertices.size).fill(0);
  const parent = new Array<number>(vertices.size).fill(-1),
    via = new Array<string>(vertices.size).fill('');
  for (let start = 0; start < vertices.size; start++) {
    if (root[start] !== -1) continue;
    root[start] = start;
    const queue = [start];
    // eslint-disable-next-line @typescript-eslint/prefer-for-of
    for (let i = 0; i < queue.length; i++) {
      const a = queue[i]!;
      for (const edge of adj[a]!) {
        const b = edge.to,
          parity = offset[a]! ^ edge.parity;
        if (root[b] === -1) {
          root[b] = start;
          offset[b] = parity;
          parent[b] = a;
          via[b] = edge.id;
          queue.push(b);
        } else if (offset[b] !== parity)
          throw new RangeError('Inconsistent perfect-readout cycle parity');
      }
    }
  }
  const path = (a: number, b: number) => {
    if (root[a] !== root[b]) return null;
    const ancestors = new Map<number, number>();
    const left: string[] = [];
    for (let u = a; u !== -1; u = parent[u]!) {
      ancestors.set(u, left.length);
      if (parent[u] !== -1) left.push(via[u]!);
    }
    const right: string[] = [];
    let v = b;
    while (!ancestors.has(v)) {
      right.push(via[v]!);
      v = parent[v]!;
    }
    const split = ancestors.get(v);
    if (split === undefined) throw new Error('Measured component parent replay inconsistent');
    return [...left.slice(0, split), ...right.reverse()];
  };
  const boundaryCount: unknown = r.boundaries.length;
  if (boundaryCount !== 2) throw new RangeError('Expected two protected boundaries');
  const left = new Set(r.boundaries[0].map(get)),
    right = new Set(r.boundaries[1].map(get));
  if (left.size === 0 || right.size === 0 || [...left].some((v) => right.has(v)))
    throw new RangeError('Expected disjoint nonempty protected boundaries');
  let boundaryCrossing: { left: string; right: string; edgeIds: string[] } | null = null;
  const rights = new Map<number, number>();
  for (const v of right) rights.set(root[v]!, v);
  for (const a of left) {
    const b = rights.get(root[a]!);
    if (b !== undefined) {
      boundaryCrossing = { left: r.vertices[a]!, right: r.vertices[b]!, edgeIds: path(a, b)! };
      break;
    }
  }
  // Each endpoint parity query is a row of a GF(2) incidence matrix.
  // Greedy rank returns independent query bits and a replayable XOR code.
  const pivots = new Map<number, { row: bigint; combination: bigint }>();
  const basis: Array<{ id: string; parity: number; edgeIds: string[] }> = [];
  const queries: Array<{
    id: string;
    status: 'available' | 'unavailable';
    parity: number | null;
    basisIds: readonly string[];
  }> = [];
  const queryIds = new Set<string>();
  for (const q of r.queries) {
    validate(q.id);
    if (queryIds.has(q.id)) throw new RangeError('Duplicate measured query');
    queryIds.add(q.id);
    const a = get(q.left),
      b = get(q.right),
      route = path(a, b);
    if (route === null) {
      queries.push({ id: q.id, status: 'unavailable', parity: null, basisIds: [] });
      continue;
    }
    let row = (1n << BigInt(a)) ^ (1n << BigInt(b)),
      combo = 0n;
    while (row !== 0n) {
      const bit = row.toString(2).length - 1;
      const known = pivots.get(bit);
      if (!known) {
        const next = 1n << BigInt(basis.length);
        pivots.set(bit, { row, combination: combo ^ next });
        basis.push({ id: q.id, parity: offset[a]! ^ offset[b]!, edgeIds: route });
        combo = next;
        break;
      }
      row ^= known.row;
      combo ^= known.combination;
    }
    const basisIds = basis.filter((_, i) => (combo & (1n << BigInt(i))) !== 0n).map((x) => x.id);
    const parity = basis.reduce(
      (v, x, i) => v ^ ((combo & (1n << BigInt(i))) !== 0n ? x.parity : 0),
      0,
    );
    if (parity !== (offset[a]! ^ offset[b]!)) throw new Error('Measured parity XOR replay failed');
    queries.push({ id: q.id, status: 'available', parity, basisIds });
  }
  return {
    basis,
    queries,
    communicationBits: basis.length,
    boundaryCrossing,
    protectedCrossingAbsent: boundaryCrossing === null,
    scope: 'perfect-readout-declared-graph-exact-parity-queries-not-Bell-fidelity' as const,
  };
}
