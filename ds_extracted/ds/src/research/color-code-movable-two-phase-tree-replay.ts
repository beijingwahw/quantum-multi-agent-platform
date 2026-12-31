import { createHash } from 'node:crypto';
import { colorCodeEdgeCapabilities } from './color-code-edge-capability.js';
import type {
  ColorCodeMovableTwoPhaseTreeRequest,
  certifyColorCodeMovableTwoPhaseTree,
} from './color-code-movable-two-phase-tree.js';
export type ColorCodeMovableTwoPhaseTreeReport = ReturnType<
  typeof certifyColorCodeMovableTwoPhaseTree
>;
/** Independently validate the two paths as a tree by edge/vertex cardinality
 * and branch degree, verify actual phase occupancy and movement from the
 * second-measured data endpoint, and reconstruct final logical placement. */
export function verifyColorCodeMovableTwoPhaseTree(
  input: ColorCodeMovableTwoPhaseTreeRequest,
  claimed: ColorCodeMovableTwoPhaseTreeReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    id = (x: string) => typeof x === 'string' && x.length > 0 && x.length <= 128 && x.trim() === x;
  if (
    r.edges.length > 2048 ||
    r.logicalPlacement.length > 256 ||
    r.gates.length > 16 ||
    !Number.isSafeInteger(r.maxUnionEdgesPerGate) ||
    r.maxUnionEdgesPerGate < 2 ||
    r.maxUnionEdgesPerGate > 32
  )
    throw new RangeError('Invalid bounded movable color-code replay request');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    key = (a: string, b: string) => JSON.stringify(a < b ? [a, b] : [b, a]),
    edges = new Set<string>(),
    vertices = new Set<string>();
  for (const [a, b] of r.edges) {
    if (!id(a) || !id(b) || a === b || edges.has(key(a, b)))
      throw new RangeError('Invalid movable graph');
    edges.add(key(a, b));
    vertices.add(a);
    vertices.add(b);
  }
  if (vertices.size > 256) throw new RangeError('Movable graph vertex cap exceeded');
  const capabilities = colorCodeEdgeCapabilities(r.edges, r.edgeCapabilities);
  const initial = new Map<string, string>(),
    data = new Set<string>();
  for (const x of r.logicalPlacement) {
    if (
      !id(x.logicalId) ||
      !id(x.vertex) ||
      !vertices.has(x.vertex) ||
      initial.has(x.logicalId) ||
      data.has(x.vertex)
    )
      throw new RangeError('Invalid logical placement');
    initial.set(x.logicalId, x.vertex);
    data.add(x.vertex);
  }
  const final = new Map(initial),
    gateIds = new Set<string>(),
    used = new Set<string>(),
    occ = [new Set<string>(), new Set<string>()],
    rows = [];
  for (const g of r.gates) {
    if (
      !id(g.id) ||
      gateIds.has(g.id) ||
      g.controlId === g.targetId ||
      used.has(g.controlId) ||
      used.has(g.targetId) ||
      !initial.has(g.controlId) ||
      !initial.has(g.targetId)
    )
      throw new RangeError('Invalid logical gate identity or shared endpoint');
    if (
      (!Object.is(g.controlPhase, 0) && !Object.is(g.controlPhase, 1)) ||
      !['none', 'control', 'target'].includes(g.moveEndpoint)
    )
      throw new RangeError('Invalid phase or move');
    gateIds.add(g.id);
    used.add(g.controlId);
    used.add(g.targetId);
    const P = g.controlPath,
      Q = g.targetPath,
      aux = P.at(-1);
    if (
      !aux ||
      Q.at(-1) !== aux ||
      data.has(aux) ||
      P[0] !== initial.get(g.controlId) ||
      Q[0] !== initial.get(g.targetId) ||
      P.length < 2 ||
      Q.length < 2 ||
      new Set(P).size !== P.length ||
      new Set(Q).size !== Q.length
    )
      return mismatch('invalid rooted paths');
    const union = new Set([...P, ...Q]),
      treeEdges = new Set<string>(),
      degree = new Map<string, Set<string>>();
    for (const [pathIndex, path] of [P, Q].entries())
      for (let i = 1; i < path.length; i++) {
        const a = path[i - 1]!,
          b = path[i]!;
        if (data.has(b) || !capabilities.supports(a, b, pathIndex === 0 ? 'ZZ' : 'XX'))
          return mismatch('tree crosses reserved patch or missing edge');
        treeEdges.add(key(a, b));
        for (const [u, w] of [
          [a, b],
          [b, a],
        ] as const) {
          const set = degree.get(u) ?? new Set<string>();
          set.add(w);
          degree.set(u, set);
        }
      }
    if (
      treeEdges.size !== union.size - 1 ||
      treeEdges.size > r.maxUnionEdgesPerGate ||
      [...degree.values()].some((x) => x.size > 3)
    )
      return mismatch('union is not a capped tree');
    const branches = [...degree].filter(([, x]) => x.size === 3);
    if (branches.length > 1) return mismatch('multiple branches in two-root tree');
    const branch = branches[0]?.[0] ?? aux,
      shared = P.slice(P.indexOf(branch));
    if (JSON.stringify(shared) !== JSON.stringify(Q.slice(Q.indexOf(branch))))
      return mismatch('common extension differs');
    const move = g.controlPhase === 1 ? 'control' : 'target';
    if (
      (g.moveEndpoint !== 'none' && g.moveEndpoint !== move) ||
      (shared.length > 1 && g.moveEndpoint === 'none')
    )
      return mismatch('move direction conflicts with temporal order');
    const phasePaths = g.controlPhase === 0 ? [P, Q] : [Q, P];
    for (const [i, path] of phasePaths.entries())
      for (const patch of path) {
        if (occ[i]!.has(patch)) return mismatch('same-phase collision');
        occ[i]!.add(patch);
      }
    if (g.moveEndpoint !== 'none')
      final.set(g.moveEndpoint === 'control' ? g.controlId : g.targetId, aux);
    rows.push({
      id: g.id,
      auxiliary: aux,
      branchVertex: branch,
      sharedExtensionVertices: shared,
      unionEdges: treeEdges.size,
      controlPhase: g.controlPhase,
      moveEndpoint: g.moveEndpoint,
      controlPath: P,
      targetPath: Q,
    });
  }
  if (new Set(final.values()).size !== final.size) return mismatch('result placement collision');
  const digest = createHash('sha256')
      .update(JSON.stringify([r, rows, [...final]]))
      .digest('hex'),
    placement = [...final].map(([logicalId, vertex]) => ({ logicalId, vertex }));
  if (
    JSON.stringify([
      c.artifactDigest,
      c.rows,
      c.edgeCapabilityModel,
      c.phaseOccupiedVertices,
      c.finalPlacement,
      c.physicalLogicalChannelEstablished,
      c.hardwareExecuted,
    ]) !==
    JSON.stringify([
      digest,
      rows,
      capabilities.model,
      occ.map((s) => [...s].sort()),
      placement,
      false,
      false,
    ])
  )
    return mismatch('tree occupancy or placement result differs');
  return {
    status: 'verified-color-code-movable-two-phase-tree-layer' as const,
    certificate: {
      artifactDigest: digest,
      finalPlacement: placement,
      physicalLogicalChannelEstablished: false as const,
    },
  };
}
