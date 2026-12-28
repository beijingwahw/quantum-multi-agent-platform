import { createHash } from 'node:crypto';
import { gf2Rank, oddParity, parseBinaryRow } from './binary-linear.js';
import type { SyndromeCutModel } from './syndrome-cut-cost.js';

export interface SyndromeSpacetimeCutRequest extends SyndromeCutModel {
  /** Fixed branch, including any adaptive gate choices already resolved. */
  readonly layers: ReadonlyArray<ReadonlyArray<{ readonly a: string; readonly b: string }>>;
  readonly legCuts: ReadonlyArray<{
    readonly id: string;
    readonly inputSide: readonly string[];
    readonly outputSide: readonly string[];
  }>;
  /** Residual arc visits; an incomplete flow leaves that cut unresolved. */
  readonly maxFlowWork: number;
}
const int = (v: number, l: number, h: number) => Number.isSafeInteger(v) && v >= l && v <= h;
const isArray = (v: unknown): boolean => Array.isArray(v);
const text = (v: string) => typeof v === 'string' && v.length > 0 && v.length <= 256;
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
function labels(rows: readonly string[], name: string) {
  if (
    !isArray(rows) ||
    Array.from(rows).some((v) => !text(v)) ||
    new Set(rows).size !== rows.length
  )
    throw new RangeError('Invalid duplicate ' + name);
  return new Set(rows);
}
const edgeKey = (a: string, b: string) => JSON.stringify(a < b ? [a, b] : [b, a]);
const sha = (x: unknown) => createHash('sha256').update(JSON.stringify(x)).digest('hex');
function rowBasis(input: readonly bigint[]) {
  const pivots = new Map<number, bigint>();
  for (const row of input) {
    let x = row;
    while (x !== 0n) {
      const bit = x.toString(2).length - 1,
        p = pivots.get(bit);
      if (p === undefined) {
        pivots.set(bit, x);
        break;
      }
      x ^= p;
    }
  }
  const keys = [...pivots.keys()].sort((a, b) => a - b);
  for (const i of keys)
    for (const j of keys)
      if (j > i && (pivots.get(j)! & (1n << BigInt(i))) !== 0n)
        pivots.set(j, pivots.get(j)! ^ pivots.get(i)!);
  return pivots;
}
function nullspace(rows: readonly bigint[], width: number): bigint[] {
  const pivots = rowBasis(rows),
    out: bigint[] = [];
  for (let i = 0; i < width; i++) {
    if (pivots.has(i)) continue;
    let v = 1n << BigInt(i);
    for (const [j, r] of pivots) if (oddParity(r & v)) v |= 1n << BigInt(j);
    if (rows.some((r) => oddParity(r & v)))
      throw new Error('Invalid exact binary nullspace witness');
    out.push(v);
  }
  return out;
}
/** Unsigned stabilizers of the normalized projector Choi vector. S on the
 * output and paired P^T/P for every P in the symplectic centralizer span
 * 2n independent commuting generators. Transposition/syndrome signs do
 * not change entanglement. */
function projectorChoiRows(model: SyndromeCutModel) {
  const n = model.dataSites.length,
    N = BigInt(n),
    half = (1n << N) - 1n;
  const x = model.stabilizers.map((r) => parseBinaryRow(r.x, n, 'stabilizer X'));
  const z = model.stabilizers.map((r) => parseBinaryRow(r.z, n, 'stabilizer Z'));
  const s = x.map((v, i) => v | (z[i]! << N));
  for (let i = 0; i < s.length; i++)
    for (let j = 0; j < i; j++)
      if (oddParity((x[i]! & z[j]!) ^ (z[i]! & x[j]!)))
        throw new RangeError('Noncommuting stabilizer rows');
  const basis = [...rowBasis(s).values()];
  const central = nullspace(
    basis.map((p) => (p >> N) | ((p & half) << N)),
    2 * n,
  );
  const out = basis.map((p) => ((p & half) << N) | ((p >> N) << (3n * N)));
  for (const p of central) {
    const px = p & half,
      pz = p >> N;
    out.push(px | (px << N) | ((pz | (pz << N)) << (2n * N)));
  }
  if (gf2Rank(out) !== 2 * n) throw new Error('Projector Choi stabilizer rank mismatch');
  const doubledMask = (1n << (2n * N)) - 1n;
  for (let i = 0; i < out.length; i++)
    for (let j = 0; j < i; j++)
      if (
        oddParity(
          (out[i]! & doubledMask & (out[j]! >> (2n * N))) ^
            ((out[i]! >> (2n * N)) & (out[j]! & doubledMask)),
        )
      )
        throw new Error('Nonisotropic projector Choi basis');
  return {
    rank: basis.length,
    choi: out,
    basis: [...basis].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
  };
}
type Link = { a: number; b: number; tag: string };
type Arc = { to: number; rev: number; cap: number };
class FlowWorkExceeded extends Error {}
/** Build a tensor network per fixed branch. Each wire has dimension <=2,
 * so any bipartition of its tensors cuts at most one entanglement bit per
 * wire. A min-cut gives the strongest bound of this form, not actual
 * circuit equivalence. Free single-qubit operations and local Kraus
 * choices can be absorbed into each tensor on a fixed branch. */
export function evaluateSyndromeSpacetimeCuts(r: SyndromeSpacetimeCutRequest) {
  const n = r.dataSites.length,
    physical = labels(r.physicalSites, 'physical site'),
    data = labels(r.dataSites, 'data site');
  if (
    !int(n, 1, 128) ||
    !int(physical.size, n, 128) ||
    !int(r.stabilizers.length, 0, 256) ||
    !int(r.couplers.length, 0, 8192) ||
    !int(r.layers.length, 0, 64) ||
    !int(r.legCuts.length, 1, 256) ||
    !int(r.maxFlowWork, 1, 20_000_000) ||
    [...data].some((s) => !physical.has(s))
  )
    throw new RangeError('Invalid bounded tensor-cut model');
  const sites = [...physical].sort(cmp),
    siteIndex = new Map(sites.map((s, i) => [s, i])),
    allowed = new Set<string>();
  for (const e of r.couplers) {
    if (!physical.has(e.a) || !physical.has(e.b) || e.a === e.b || allowed.has(edgeKey(e.a, e.b)))
      throw new RangeError('Invalid or duplicate tensor-cut coupler');
    allowed.add(edgeKey(e.a, e.b));
  }
  const { rank, choi, basis } = projectorChoiRows(r);
  const modelDigest = sha({
    dataSites: [...r.dataSites],
    physicalSites: sites,
    couplers: [...allowed].sort(cmp),
    unsignedRowSpace: basis.map((x) => x.toString()),
  });
  const tensorNames: string[] = [],
    links: Link[] = [];
  const addTensor = (name: string) => {
    const i = tensorNames.length;
    tensorNames.push(name);
    return i;
  };
  const maps: number[][] = [];
  // A zero-gate circuit is represented by one layer of identity tensors.
  const layers = r.layers.length === 0 ? [[]] : r.layers;
  const canonicalLayers: string[][] = [];
  for (const [i, layer] of layers.entries()) {
    const map = new Array<number>(sites.length).fill(-1),
      keys: string[] = [];
    if (!isArray(layer)) throw new RangeError('Invalid tensor-cut layer');
    for (const gate of layer) {
      const key = edgeKey(gate.a, gate.b),
        a = siteIndex.get(gate.a),
        b = siteIndex.get(gate.b);
      if (a === undefined || b === undefined || map[a] !== -1 || map[b] !== -1 || !allowed.has(key))
        throw new RangeError('Invalid layer matching or non-native gate');
      keys.push(key);
    }
    // Canonical ordering yields a stable replay witness independent of input gate order.
    keys.sort(cmp);
    for (const key of keys) {
      const [sa, sb] = JSON.parse(key) as [string, string],
        a = siteIndex.get(sa)!,
        b = siteIndex.get(sb)!;
      if (map[a] !== -1 || map[b] !== -1) throw new RangeError('Layer gates share a physical site');
      const t = addTensor(JSON.stringify([i, sa, sb]));
      map[a] = map[b] = t;
    }
    for (const [j, s] of sites.entries())
      if (map[j] === -1) map[j] = addTensor(JSON.stringify([i, s]));
    if (i > 0)
      for (const [j, s] of sites.entries())
        links.push({ a: maps[i - 1]![j]!, b: map[j]!, tag: JSON.stringify(['wire', i - 1, i, s]) });
    maps.push(map);
    canonicalLayers.push(keys);
  }
  const scheduleDigest = sha({
    modelDigest,
    layers: canonicalLayers,
    declaredLayerCount: r.layers.length,
  });
  const first = maps[0]!,
    last = maps.at(-1)!;
  const terminalLinks = r.dataSites.flatMap((s, i) => [
    { tensor: first[siteIndex.get(s)!]!, leg: 'input' as const, site: s, index: i },
    { tensor: last[siteIndex.get(s)!]!, leg: 'output' as const, site: s, index: n + i },
  ]);
  const source = tensorNames.length,
    sink = source + 1,
    vertices = sink + 1;
  let flowWork = 0;
  function charge() {
    if (flowWork >= r.maxFlowWork) throw new FlowWorkExceeded();
    flowWork++;
  }
  const seen = new Set<string>();
  const reports = r.legCuts.map((c) => {
    if (!text(c.id) || seen.has(c.id)) throw new RangeError('Invalid duplicate leg-cut ID');
    seen.add(c.id);
    const input = labels(c.inputSide, 'input leg'),
      output = labels(c.outputSide, 'output leg');
    if (
      [...input, ...output].some((s) => !data.has(s)) ||
      input.size + output.size === 0 ||
      input.size + output.size === 2 * n
    )
      throw new RangeError('Invalid leg-cut partition');
    let mask = 0n;
    // Each terminal has its own reference/output coordinate.
    for (const t of terminalLinks)
      if (t.leg === 'input' ? input.has(t.site) : output.has(t.site)) mask |= 1n << BigInt(t.index);
    const fullMask = mask | (mask << BigInt(2 * n));
    const required = input.size + output.size - 2 * n + gf2Rank(choi.map((v) => v & ~fullMask));
    if (
      required < 0 ||
      required > Math.min(input.size + output.size, 2 * n - input.size - output.size)
    )
      throw new Error('Invalid projector Schmidt rank');
    const adj: Arc[][] = Array.from({ length: vertices }, () => []);
    function connect(a: number, b: number, cap: number, reverse = 0) {
      const ra = adj[a]!.length,
        rb = adj[b]!.length;
      adj[a]!.push({ to: b, rev: rb, cap });
      adj[b]!.push({ to: a, rev: ra, cap: reverse });
    }
    for (const l of links) connect(l.a, l.b, 1, 1);
    for (const t of terminalLinks) {
      const side = t.leg === 'input' ? input.has(t.site) : output.has(t.site);
      if (side) connect(source, t.tensor, 1);
      else connect(t.tensor, sink, 1);
    }
    let flow = 0;
    const base = {
      id: c.id,
      inputSide: [...input].sort(cmp),
      outputSide: [...output].sort(cmp),
      requiredSchmidtExponent: required,
    };
    try {
      let reachable: Uint8Array;
      for (;;) {
        const parent = new Int32Array(vertices).fill(-1),
          edge = new Int32Array(vertices);
        const queue = [source];
        parent[source] = source;
        for (let k = 0; k < queue.length && parent[sink] === -1; k++) {
          const u = queue[k]!;
          for (const [i, e] of adj[u]!.entries()) {
            charge();
            if (e.cap > 0 && parent[e.to] === -1) {
              parent[e.to] = u;
              edge[e.to] = i;
              queue.push(e.to);
              if (e.to === sink) break;
            }
          }
        }
        if (parent[sink] === -1) {
          reachable = new Uint8Array(vertices);
          for (const u of queue) reachable[u] = 1;
          break;
        }
        for (let v = sink; v !== source; v = parent[v]!) {
          const u = parent[v]!,
            e = adj[u]![edge[v]!]!;
          e.cap--;
          adj[v]![e.rev]!.cap++;
        }
        flow++;
      }
      const wires = links.filter((l) => reachable[l.a] !== reachable[l.b]).map((l) => l.tag);
      for (const t of terminalLinks) {
        const side = t.leg === 'input' ? input.has(t.site) : output.has(t.site);
        if ((reachable[t.tensor] === 1) !== side) wires.push(JSON.stringify([t.leg, t.site]));
      }
      if (wires.length !== flow) throw new Error('Tensor min-cut and flow certificate mismatch');
      return {
        ...base,
        status:
          flow < required ? ('excluded-by-spacetime-cut' as const) : ('not-excluded' as const),
        minimumWireCut: flow,
        cutWireIds: wires,
        sourceSideTensors: tensorNames.filter((_, i) => reachable[i] === 1),
      };
    } catch (e) {
      if (!(e instanceof FlowWorkExceeded)) throw e;
      return {
        ...base,
        status: 'work-budget-exceeded' as const,
        minimumWireCut: null,
        cutWireIds: null,
        sourceSideTensors: null,
      };
    }
  });
  return {
    modelDigest,
    scheduleDigest,
    stabilizerRank: rank,
    choiStabilizerRank: 2 * n,
    declaredTwoQubitLayers: r.layers.length,
    tensorCount: tensorNames.length,
    flowWork,
    cuts: reports,
    scheduleExcluded: reports.some((c) => c.status === 'excluded-by-spacetime-cut'),
    scope: 'fixed-branch-product-ancilla-projector-choi-tensor-cut-necessary-only' as const,
  };
}
