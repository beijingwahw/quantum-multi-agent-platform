import {
  enumerateColorCodeMovableTreeMenu,
  type ColorCodeMovableTreeMenuRequest,
  type ColorCodeMovableTreeCandidate,
} from './color-code-movable-tree-menu.js';
import {
  verifyColorCodeMovableTreeMenu,
  type ColorCodeMovableTreeMenuReport,
} from './color-code-movable-tree-menu-replay.js';
import { certifyColorCodeMovableTwoPhaseTree } from './color-code-movable-two-phase-tree.js';
import { verifyColorCodeMovableTwoPhaseTree } from './color-code-movable-two-phase-tree-replay.js';
export interface ColorCodeMovableMaximalLayerRequest extends Omit<
  ColorCodeMovableTreeMenuRequest,
  'gate'
> {
  readonly gates: ReadonlyArray<ColorCodeMovableTreeMenuRequest['gate']>;
  readonly maxSelectionNodes: number;
  readonly maxReplayNodes: number;
}
/** Maximize admitted disjoint logical gates in one fine-grained movable
 * layer over fully enumerated candidate trees, then minimize total tree
 * edges. Complete search is needed to assert optimality; any cap returns
 * an explicitly non-optimal feasible incumbent if available. */
export function solveColorCodeMovableMaximalLayer(input: ColorCodeMovableMaximalLayerRequest) {
  const r = structuredClone(input),
    scope = 'bounded-complete-movable-color-code-maximal-layer' as const,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(r.gates.length, 1, 12) ||
    !safe(r.maxSelectionNodes, 1, 1_000_000) ||
    !safe(r.maxReplayNodes, 1, 1_000_000) ||
    new Set(r.gates.map((x) => x.id)).size !== r.gates.length ||
    new Set(r.gates.flatMap((x) => [x.controlId, x.targetId])).size !== 2 * r.gates.length
  )
    throw new RangeError('Invalid bounded movable logical layer');
  const base = {
      edges: r.edges,
      ...(r.edgeCapabilities ? { edgeCapabilities: r.edgeCapabilities } : {}),
      logicalPlacement: r.logicalPlacement,
      maxUnionEdges: r.maxUnionEdges,
      maxPathExpansions: r.maxPathExpansions,
      maxPairTrials: r.maxPairTrials,
      maxCandidates: r.maxCandidates,
    },
    menuProofs: ColorCodeMovableTreeMenuReport[] = [],
    domains: ColorCodeMovableTreeCandidate[][] = [];
  for (const gate of r.gates) {
    const req = { ...base, gate },
      p = enumerateColorCodeMovableTreeMenu(req),
      v = verifyColorCodeMovableTreeMenu(req, p);
    if (!p.certificate || !v.certificate)
      return { status: 'movable-maximal-layer-menu-withheld' as const, scope, certificate: null };
    menuProofs.push(p);
    domains.push(p.certificate.candidates);
  }
  const verts = [...new Set(r.edges.flat())].sort(),
    bit = new Map(verts.map((v, i) => [v, 1n << BigInt(i)])),
    mask = (xs: readonly string[]) => xs.reduce((m, x) => m | bit.get(x)!, 0n),
    edgeCount = (g: ColorCodeMovableTreeCandidate) =>
      new Set([...g.controlPath, ...g.targetPath]).size - 1,
    prepared = domains.map((ds) =>
      ds.map((g) => ({
        g,
        m0: mask(g.controlPhase === 0 ? g.controlPath : g.targetPath),
        m1: mask(g.controlPhase === 1 ? g.controlPath : g.targetPath),
        cost: edgeCount(g),
      })),
    ),
    order = prepared
      .map((_, i) => i)
      .sort((a, b) => prepared[a]!.length - prepared[b]!.length || a - b);
  const selected: ColorCodeMovableTreeCandidate[] = [];
  let best: ColorCodeMovableTreeCandidate[] = [],
    bestCost = 0,
    nodes = 0,
    exhausted = false;
  const index = new Map(r.gates.map((g, i) => [g.id, i])),
    canonical = (x: readonly ColorCodeMovableTreeCandidate[]) =>
      [...x].sort((a, b) => index.get(a.id)! - index.get(b.id)!),
    choose = (cost: number) => {
      const s = canonical(selected);
      if (
        s.length > best.length ||
        (s.length === best.length &&
          (cost < bestCost || (cost === bestCost && JSON.stringify(s) < JSON.stringify(best))))
      ) {
        best = s;
        bestCost = cost;
      }
    };
  function visit(k: number, m0: bigint, m1: bigint, cost: number) {
    if (nodes === r.maxSelectionNodes) {
      exhausted = true;
      return;
    }
    nodes++;
    choose(cost);
    if (k === order.length || selected.length + order.length - k < best.length) return;
    for (const x of prepared[order[k]!]!) {
      if ((m0 & x.m0) !== 0n || (m1 & x.m1) !== 0n) continue;
      selected.push(x.g);
      visit(k + 1, m0 | x.m0, m1 | x.m1, cost + x.cost);
      selected.pop();
      if (Object.is(exhausted, true)) return;
    }
    visit(k + 1, m0, m1, cost);
  }
  visit(0, 0n, 0n, 0);
  const layerRequest = {
      edges: r.edges,
      ...(r.edgeCapabilities ? { edgeCapabilities: r.edgeCapabilities } : {}),
      logicalPlacement: r.logicalPlacement,
      gates: best,
      maxUnionEdgesPerGate: r.maxUnionEdges,
    },
    proof = certifyColorCodeMovableTwoPhaseTree(layerRequest),
    v = verifyColorCodeMovableTwoPhaseTree(layerRequest, proof);
  if (!v.certificate)
    return {
      status: 'movable-maximal-layer-incumbent-withheld' as const,
      scope,
      certificate: null,
    };
  return {
    status: Object.is(exhausted, true)
      ? ('certified-movable-color-code-layer-incumbent' as const)
      : ('certified-optimal-movable-color-code-layer' as const),
    scope,
    certificate: {
      menuProofs,
      chosen: best,
      scheduledGateCount: best.length,
      totalTreeEdges: bestCost,
      selectionNodes: nodes,
      completeOptimalityEstablished: !Object.is(exhausted, true),
      layerProof: proof,
      independentLayerReplay: v,
      finalPlacement: v.certificate.finalPlacement,
      physicalLogicalChannelEstablished: false as const,
    },
  };
}
