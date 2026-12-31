import { createHash } from 'node:crypto';
import { planCenteredQuboWarmStart, type CenteredQuboWarmStartRequest } from './centered-qubo.js';

export interface QuboMinorEmbeddingRequest {
  readonly qubo: CenteredQuboWarmStartRequest;
  readonly topology: {
    readonly id: string;
    readonly vertices: readonly number[];
    readonly edges: ReadonlyArray<readonly [number, number]>;
  };
  readonly maxPhysicalQubitsPerBlock: number;
  readonly maxChainLength: number;
  readonly embeddings: ReadonlyArray<
    ReadonlyArray<{ readonly variable: number; readonly chain: readonly number[] }>
  >;
}
const safe = (n: number) => Number.isSafeInteger(n) && n >= 0;
const dense = (a: readonly unknown[], max: number) => {
  if (!Array.isArray(a) || a.length > max) return false;
  for (let i = 0; i < a.length; i++) if (!Object.hasOwn(a, i)) return false;
  return true;
};
const edgeKey = (a: number, b: number) => (a < b ? a + ':' + b : b + ':' + a);
/** Verify proposed minor embeddings independently before comparing the
 * Decoembedder structural objective. Hardware may be reused between
 * sequential blocks, never between two chains within a block. This is a
 * topology certificate, not a calibrated chain-strength or QPU result. */
export function certifyQuboMinorEmbedding(r: QuboMinorEmbeddingRequest) {
  const t = r.topology;
  if (
    typeof t.id !== 'string' ||
    !t.id.trim() ||
    t.id.length > 256 ||
    !dense(t.vertices, 65536) ||
    t.vertices.length === 0 ||
    !dense(t.edges, 262144) ||
    !safe(r.maxPhysicalQubitsPerBlock) ||
    r.maxPhysicalQubitsPerBlock < 1 ||
    !safe(r.maxChainLength) ||
    r.maxChainLength < 1 ||
    !dense(r.embeddings, 128) ||
    r.embeddings.length !== r.qubo.blocks.length
  )
    throw new RangeError('Invalid minor embedding context');
  const graph = new Map<number, Set<number>>();
  for (const v of t.vertices) {
    if (!safe(v) || graph.has(v)) throw new RangeError('Invalid duplicate topology vertex');
    graph.set(v, new Set());
  }
  const edgeSet = new Set<string>();
  for (const e of t.edges) {
    if (
      !dense(e, 2) ||
      Array.from(e).length !== 2 ||
      e[0] === e[1] ||
      !graph.has(e[0]) ||
      !graph.has(e[1])
    )
      throw new RangeError('Invalid topology edge');
    const key = edgeKey(...e);
    if (edgeSet.has(key)) throw new RangeError('Duplicate topology edge');
    edgeSet.add(key);
    graph.get(e[0])!.add(e[1]);
    graph.get(e[1])!.add(e[0]);
  }
  const plan = planCenteredQuboWarmStart(r.qubo);
  const reports = r.embeddings.map((chains, b) => {
    const vars = new Set(r.qubo.blocks[b]);
    if (!dense(chains, 20) || chains.length !== vars.size)
      throw new RangeError('Embedding does not exactly cover block variables');
    const physicalOwner = new Map<number, number>(),
      logical = new Map<number, readonly number[]>();
    let chainSize = 0;
    for (const c of chains) {
      if (
        !vars.has(c.variable) ||
        logical.has(c.variable) ||
        !dense(c.chain, 65536) ||
        c.chain.length < 1 ||
        c.chain.length > r.maxChainLength
      )
        throw new RangeError('Invalid logical chain identity or length');
      const C = new Set(c.chain);
      if (C.size !== c.chain.length) throw new RangeError('Repeated physical node within a chain');
      for (const v of C) {
        if (!graph.has(v) || physicalOwner.has(v))
          throw new RangeError('Unavailable or overlapping physical chain');
        physicalOwner.set(v, c.variable);
      }
      const visited = new Set<number>([c.chain[0]!]),
        queue = [c.chain[0]!];
      for (const current of queue)
        for (const v of graph.get(current)!)
          if (C.has(v) && !visited.has(v)) {
            visited.add(v);
            queue.push(v);
          }
      if (visited.size !== C.size) throw new RangeError('Disconnected minor chain');
      chainSize = Math.max(chainSize, C.size);
      logical.set(c.variable, c.chain);
    }
    if (physicalOwner.size > r.maxPhysicalQubitsPerBlock)
      throw new RangeError('Block exceeds physical qubit budget');
    // Collect witnessed logical couplers by scanning physical adjacency once.
    const witnessed = new Map<string, readonly [number, number]>();
    for (const [u, a] of physicalOwner)
      for (const v of graph.get(u)!) {
        const z = physicalOwner.get(v);
        if (z !== undefined && a < z) witnessed.set(edgeKey(a, z), [u, v]);
      }
    const required = r.qubo.quadratic
      .filter((e) => e.coefficient !== 0 && vars.has(e.left) && vars.has(e.right))
      .map((e) => {
        const witness = witnessed.get(edgeKey(e.left, e.right));
        if (!witness)
          throw new RangeError('Missing hardware coupler between interacting logical chains');
        return { left: e.left, right: e.right, physicalEdge: witness };
      });
    return {
      block: b,
      logicalVariables: vars.size,
      physicalQubits: physicalOwner.size,
      maxChainLength: chainSize,
      requiredCouplers: required,
    };
  });
  const topologyDigest = createHash('sha256')
    .update(
      JSON.stringify({
        id: t.id,
        vertices: [...t.vertices].sort((a, b) => a - b),
        edges: [...edgeSet].sort(),
      }),
    )
    .digest('hex');
  return {
    topologyDigest,
    embeddingDigest: createHash('sha256')
      .update(
        JSON.stringify({
          topologyDigest,
          modelDigest: plan.modelDigest,
          embeddings: r.embeddings,
          maxPhysicalQubitsPerBlock: r.maxPhysicalQubitsPerBlock,
          maxChainLength: r.maxChainLength,
        }),
      )
      .digest('hex'),
    plan,
    reports,
    peakPhysicalQubits: Math.max(...reports.map((b) => b.physicalQubits)),
    sumBlockPhysicalQubits: reports.reduce((a, b) => a + b.physicalQubits, 0),
    scope: 'checked-minor-topology-only-not-calibration-or-execution' as const,
  };
}
