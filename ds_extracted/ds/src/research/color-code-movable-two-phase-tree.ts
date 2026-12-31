import { createHash } from 'node:crypto';
import {
  colorCodeEdgeCapabilities,
  type ColorCodeEdgeCapability,
} from './color-code-edge-capability.js';
export interface ColorCodeMovableTwoPhaseTreeRequest {
  readonly edges: ReadonlyArray<readonly [string, string]>;
  readonly edgeCapabilities?: readonly ColorCodeEdgeCapability[];
  readonly logicalPlacement: ReadonlyArray<{ readonly logicalId: string; readonly vertex: string }>;
  readonly gates: ReadonlyArray<{
    readonly id: string;
    readonly controlId: string;
    readonly targetId: string;
    readonly controlPath: readonly string[];
    readonly targetPath: readonly string[];
    readonly controlPhase: 0 | 1;
    readonly moveEndpoint: 'none' | 'control' | 'target';
  }>;
  readonly maxUnionEdgesPerGate: number;
}
/** Fine-grained two-phase movable routing tree. The two root-to-auxiliary
 * paths may share only a common suffix (the extension); it is occupied in
 * both phases. The moved endpoint must be the endpoint measured second,
 * and its former data patch remains unavailable throughout this layer.
 * This is a declared patch-occupancy/placement certificate, not a physical
 * channel, decoder or fault-tolerance certificate. */
export function certifyColorCodeMovableTwoPhaseTree(input: ColorCodeMovableTwoPhaseTreeRequest) {
  const r = structuredClone(input),
    scope = 'fine-grained-movable-color-code-two-phase-tree-occupancy' as const,
    id = (x: string) => typeof x === 'string' && x.length > 0 && x.length <= 128 && x.trim() === x;
  if (
    r.edges.length > 2048 ||
    r.logicalPlacement.length > 256 ||
    r.gates.length > 16 ||
    !Number.isSafeInteger(r.maxUnionEdgesPerGate) ||
    r.maxUnionEdgesPerGate < 2 ||
    r.maxUnionEdgesPerGate > 32
  )
    throw new RangeError('Invalid bounded movable color-code tree request');
  const adjacency = new Map<string, Set<string>>();
  for (const [a, b] of r.edges) {
    if (!id(a) || !id(b) || a === b || adjacency.get(a)?.has(b))
      throw new RangeError('Invalid movable color-code graph edge');
    for (const [u, v] of [
      [a, b],
      [b, a],
    ] as const) {
      const s = adjacency.get(u) ?? new Set<string>();
      s.add(v);
      adjacency.set(u, s);
    }
  }
  if (adjacency.size > 256) throw new RangeError('Movable color-code graph exceeds vertex cap');
  const capabilities = colorCodeEdgeCapabilities(r.edges, r.edgeCapabilities);
  const placement = new Map<string, string>(),
    reserved = new Set<string>();
  for (const x of r.logicalPlacement) {
    if (
      !id(x.logicalId) ||
      !id(x.vertex) ||
      placement.has(x.logicalId) ||
      reserved.has(x.vertex) ||
      !adjacency.has(x.vertex)
    )
      throw new RangeError('Invalid logical placement');
    placement.set(x.logicalId, x.vertex);
    reserved.add(x.vertex);
  }
  const next = new Map(placement),
    gateIds = new Set<string>(),
    usedLogical = new Set<string>(),
    occupied = [new Set<string>(), new Set<string>()],
    rows = [];
  const withheld = (reason: string) => ({
    status: 'movable-color-code-tree-withheld' as const,
    scope,
    reason,
    certificate: null,
  });
  for (const g of r.gates) {
    if (
      !id(g.id) ||
      gateIds.has(g.id) ||
      g.controlId === g.targetId ||
      usedLogical.has(g.controlId) ||
      usedLogical.has(g.targetId) ||
      !placement.has(g.controlId) ||
      !placement.has(g.targetId)
    )
      throw new RangeError('Invalid logical gate identity or shared endpoint');
    if (!Object.is(g.controlPhase, 0) && !Object.is(g.controlPhase, 1))
      throw new RangeError('Invalid control phase');
    if (!['none', 'control', 'target'].includes(g.moveEndpoint))
      throw new RangeError('Invalid movable endpoint');
    gateIds.add(g.id);
    usedLogical.add(g.controlId);
    usedLogical.add(g.targetId);
    const paths = [g.controlPath, g.targetPath],
      aux = g.controlPath.at(-1);
    if (
      g.controlPath[0] !== placement.get(g.controlId) ||
      g.targetPath[0] !== placement.get(g.targetId) ||
      !aux ||
      g.targetPath.at(-1) !== aux ||
      reserved.has(aux) ||
      paths.some((path) => path.length < 2 || new Set(path).size !== path.length)
    )
      return withheld('paths do not bind distinct data roots to free shared auxiliary');
    for (const [index, path] of paths.entries()) {
      for (let i = 1; i < path.length; i++)
        if (
          !capabilities.supports(path[i - 1]!, path[i]!, index === 0 ? 'ZZ' : 'XX') ||
          reserved.has(path[i]!)
        )
          return withheld('path transits missing edge or reserved data patch');
    }
    let suffix = 0;
    while (
      suffix < Math.min(g.controlPath.length, g.targetPath.length) &&
      g.controlPath[g.controlPath.length - 1 - suffix] ===
        g.targetPath[g.targetPath.length - 1 - suffix]
    )
      suffix++;
    const shared = g.controlPath.filter((x) => g.targetPath.includes(x));
    if (shared.length !== suffix)
      return withheld('path intersection is not a single common suffix');
    const unionEdges = g.controlPath.length + g.targetPath.length - suffix - 1;
    if (unionEdges > r.maxUnionEdgesPerGate) return withheld('tree hop cap exceeded');
    const expectedMove = g.controlPhase === 0 ? 'target' : 'control';
    if (
      (g.moveEndpoint !== 'none' && g.moveEndpoint !== expectedMove) ||
      (suffix > 1 && g.moveEndpoint === 'none')
    )
      return withheld(
        'off-path extension or teleportation direction incompatible with phase order',
      );
    for (const [i, path] of paths.entries()) {
      const phase = i === 0 ? g.controlPhase : 1 - g.controlPhase;
      for (const vertex of path) {
        if (occupied[phase]!.has(vertex)) return withheld('same-phase patch occupancy conflict');
        occupied[phase]!.add(vertex);
      }
    }
    if (g.moveEndpoint !== 'none')
      next.set(g.moveEndpoint === 'control' ? g.controlId : g.targetId, aux);
    rows.push({
      id: g.id,
      auxiliary: aux,
      branchVertex: g.controlPath[g.controlPath.length - suffix]!,
      sharedExtensionVertices: g.controlPath.slice(g.controlPath.length - suffix),
      unionEdges,
      controlPhase: g.controlPhase,
      moveEndpoint: g.moveEndpoint,
      controlPath: g.controlPath,
      targetPath: g.targetPath,
    });
  }
  if (new Set(next.values()).size !== next.size)
    throw new Error('Movable layer final placement collision invariant');
  return {
    status: 'certified-color-code-movable-two-phase-tree-layer' as const,
    scope,
    certificate: {
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, rows, [...next]]))
        .digest('hex'),
      rows,
      edgeCapabilityModel: capabilities.model,
      phaseOccupiedVertices: occupied.map((s) => [...s].sort()),
      finalPlacement: [...next].map(([logicalId, vertex]) => ({ logicalId, vertex })),
      physicalLogicalChannelEstablished: false as const,
      hardwareExecuted: false as const,
    },
  };
}
