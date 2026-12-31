import { verifyColorCodeMovableTreeMenu } from './color-code-movable-tree-menu-replay.js';
import type { ColorCodeMovableTreeCandidate } from './color-code-movable-tree-menu.js';
import { verifyColorCodeMovableTwoPhaseTree } from './color-code-movable-two-phase-tree-replay.js';
import type {
  ColorCodeMovableMaximalLayerRequest,
  solveColorCodeMovableMaximalLayer,
} from './color-code-movable-maximal-layer.js';
export type ColorCodeMovableMaximalLayerReport = ReturnType<
  typeof solveColorCodeMovableMaximalLayer
>;
/** Replay each complete menu, independently validate incumbent occupancy
 * and use a separate set-based exhaustive search in logical gate order.
 * No optimum claim survives incomplete producer/replay coverage. */
export function verifyColorCodeMovableMaximalLayer(
  input: ColorCodeMovableMaximalLayerRequest,
  claimed: ColorCodeMovableMaximalLayerReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(r.gates.length, 1, 12) ||
    !safe(r.maxSelectionNodes, 1, 1_000_000) ||
    !safe(r.maxReplayNodes, 1, 1_000_000) ||
    new Set(r.gates.map((x) => x.id)).size !== r.gates.length ||
    new Set(r.gates.flatMap((x) => [x.controlId, x.targetId])).size !== 2 * r.gates.length
  )
    throw new RangeError('Invalid bounded movable maximal layer replay');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    base = {
      edges: r.edges,
      ...(r.edgeCapabilities ? { edgeCapabilities: r.edgeCapabilities } : {}),
      logicalPlacement: r.logicalPlacement,
      maxUnionEdges: r.maxUnionEdges,
      maxPathExpansions: r.maxPathExpansions,
      maxPairTrials: r.maxPairTrials,
      maxCandidates: r.maxCandidates,
    };
  if (
    c.menuProofs.length !== r.gates.length ||
    !safe(c.selectionNodes, 1, r.maxSelectionNodes) ||
    c.scheduledGateCount !== c.chosen.length ||
    new Set(c.chosen.map((x) => x.id)).size !== c.chosen.length ||
    !Object.is(c.physicalLogicalChannelEstablished, false)
  )
    return mismatch('layer population or bounded telemetry differs');
  const domains: ColorCodeMovableTreeCandidate[][] = [];
  for (const [i, g] of r.gates.entries()) {
    const p = c.menuProofs[i]!,
      v = verifyColorCodeMovableTreeMenu({ ...base, gate: g }, p);
    if (!v.certificate || !p.certificate)
      return mismatch('complete candidate menu replay withheld');
    domains.push(p.certificate.candidates);
  }
  const selected = c.chosen;
  if (
    selected.some((x) => {
      const i = r.gates.findIndex((g) => g.id === x.id);
      return i < 0 || !domains[i]!.some((y) => JSON.stringify(x) === JSON.stringify(y));
    })
  )
    return mismatch('chosen tree absent from complete menu');
  const v = verifyColorCodeMovableTwoPhaseTree(
      {
        edges: r.edges,
        ...(r.edgeCapabilities ? { edgeCapabilities: r.edgeCapabilities } : {}),
        logicalPlacement: r.logicalPlacement,
        gates: selected,
        maxUnionEdgesPerGate: r.maxUnionEdges,
      },
      c.layerProof,
    ),
    cost = (x: readonly ColorCodeMovableTreeCandidate[]) =>
      x.reduce((sum, g) => sum + new Set([...g.controlPath, ...g.targetPath]).size - 1, 0);
  if (
    !v.certificate ||
    cost(selected) !== c.totalTreeEdges ||
    JSON.stringify([c.independentLayerReplay, c.finalPlacement]) !==
      JSON.stringify([v, v.certificate.finalPlacement])
  )
    return mismatch('incumbent tree occupancy or objective differs');
  if (!c.completeOptimalityEstablished) {
    if (p.status !== 'certified-movable-color-code-layer-incumbent')
      return mismatch('unearned layer optimality label');
    return {
      status: 'verified-movable-color-code-layer-incumbent' as const,
      certificate: {
        scheduledGateCount: selected.length,
        totalTreeEdges: c.totalTreeEdges,
        completeOptimalityEstablished: false as const,
      },
    };
  }
  let best: ColorCodeMovableTreeCandidate[] = [],
    bestCost = 0,
    nodes = 0,
    exhausted = false;
  function visit(
    i: number,
    choice: ColorCodeMovableTreeCandidate[],
    phase0: Set<string>,
    phase1: Set<string>,
    total: number,
  ) {
    if (nodes === r.maxReplayNodes) {
      exhausted = true;
      return;
    }
    nodes++;
    if (
      choice.length > best.length ||
      (choice.length === best.length &&
        (total < bestCost || (total === bestCost && JSON.stringify(choice) < JSON.stringify(best))))
    ) {
      best = [...choice];
      bestCost = total;
    }
    if (i === domains.length || choice.length + domains.length - i < best.length) return;
    // Opposite traversal order from the producer to independently test the tie policy.
    visit(i + 1, choice, phase0, phase1, total);
    if (Object.is(exhausted, true)) return;
    for (const x of domains[i]!) {
      const a = x.controlPhase === 0 ? x.controlPath : x.targetPath,
        b = x.controlPhase === 1 ? x.controlPath : x.targetPath;
      if (a.some((v) => phase0.has(v)) || b.some((v) => phase1.has(v))) continue;
      visit(
        i + 1,
        [...choice, x],
        new Set([...phase0, ...a]),
        new Set([...phase1, ...b]),
        total + cost([x]),
      );
      if (Object.is(exhausted, true)) return;
    }
  }
  visit(0, [], new Set(), new Set(), 0);
  if (Object.is(exhausted, true))
    return {
      status: 'movable-color-code-layer-optimum-replay-budget-withheld' as const,
      certificate: null,
    };
  if (
    p.status !== 'certified-optimal-movable-color-code-layer' ||
    JSON.stringify(best) !== JSON.stringify(selected) ||
    bestCost !== c.totalTreeEdges
  )
    return mismatch('independent maximal layer or deterministic tie differs');
  return {
    status: 'verified-optimal-movable-color-code-layer' as const,
    certificate: {
      scheduledGateCount: best.length,
      totalTreeEdges: bestCost,
      completeOptimalityEstablished: true as const,
    },
  };
}
