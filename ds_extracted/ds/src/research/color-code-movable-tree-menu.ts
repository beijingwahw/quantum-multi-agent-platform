import { createHash } from 'node:crypto';
import {
  colorCodeEdgeCapabilities,
  type ColorCodeParityMeasurement,
} from './color-code-edge-capability.js';
import {
  certifyColorCodeMovableTwoPhaseTree,
  type ColorCodeMovableTwoPhaseTreeRequest,
} from './color-code-movable-two-phase-tree.js';
export interface ColorCodeMovableTreeMenuRequest {
  readonly edges: ColorCodeMovableTwoPhaseTreeRequest['edges'];
  readonly edgeCapabilities?: NonNullable<ColorCodeMovableTwoPhaseTreeRequest['edgeCapabilities']>;
  readonly logicalPlacement: ColorCodeMovableTwoPhaseTreeRequest['logicalPlacement'];
  readonly gate: { readonly id: string; readonly controlId: string; readonly targetId: string };
  readonly maxUnionEdges: number;
  readonly maxPathExpansions: number;
  readonly maxPairTrials: number;
  readonly maxCandidates: number;
}
export type ColorCodeMovableTreeCandidate = ColorCodeMovableTwoPhaseTreeRequest['gates'][number];
/** Enumerate every bounded simple path from both data roots to every
 * available auxiliary, match common-suffix trees, and expose both phase
 * orientations with permitted relocation. Any incomplete cap withholds
 * the entire complete-menu certificate. */
export function enumerateColorCodeMovableTreeMenu(input: ColorCodeMovableTreeMenuRequest) {
  const r = structuredClone(input),
    scope = 'complete-bounded-movable-color-code-tree-menu' as const,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h,
    id = (x: string) => typeof x === 'string' && x.length > 0 && x.length <= 128 && x.trim() === x;
  if (
    r.edges.length > 2048 ||
    r.logicalPlacement.length > 256 ||
    !safe(r.maxUnionEdges, 2, 16) ||
    !safe(r.maxPathExpansions, 1, 100000) ||
    !safe(r.maxPairTrials, 1, 100000) ||
    !safe(r.maxCandidates, 1, 100000)
  )
    throw new RangeError('Invalid bounded movable tree menu');
  const graph = new Map<string, Set<string>>();
  for (const [a, b] of r.edges) {
    if (!id(a) || !id(b) || a === b || graph.get(a)?.has(b))
      throw new RangeError('Invalid movable tree graph');
    for (const [u, v] of [
      [a, b],
      [b, a],
    ] as const) {
      const s = graph.get(u) ?? new Set<string>();
      s.add(v);
      graph.set(u, s);
    }
  }
  if (graph.size > 256) throw new RangeError('Movable tree graph vertex cap');
  const capabilities = colorCodeEdgeCapabilities(r.edges, r.edgeCapabilities);
  const place = new Map<string, string>(),
    reserved = new Set<string>();
  for (const p of r.logicalPlacement) {
    if (
      !id(p.logicalId) ||
      !id(p.vertex) ||
      !graph.has(p.vertex) ||
      place.has(p.logicalId) ||
      reserved.has(p.vertex)
    )
      throw new RangeError('Invalid movable tree placement');
    place.set(p.logicalId, p.vertex);
    reserved.add(p.vertex);
  }
  const control = place.get(r.gate.controlId),
    target = place.get(r.gate.targetId);
  if (!id(r.gate.id) || !control || !target || control === target)
    throw new RangeError('Invalid movable gate identity');
  let expansions = 0,
    pairTrials = 0;
  const candidates: ColorCodeMovableTreeCandidate[] = [],
    incomplete = { value: false };
  function paths(root: string, parity: ColorCodeParityMeasurement) {
    const result = new Map<string, string[][]>();
    function dfs(path: string[]) {
      if (expansions === r.maxPathExpansions) {
        incomplete.value = true;
        return;
      }
      expansions++;
      const u = path.at(-1)!;
      if (path.length > 1) {
        const list = result.get(u) ?? [];
        list.push(path);
        result.set(u, list);
      }
      if (path.length - 1 === r.maxUnionEdges) return;
      for (const v of [...(graph.get(u) ?? [])].sort()) {
        if (reserved.has(v) || path.includes(v) || !capabilities.supports(u, v, parity)) continue;
        dfs([...path, v]);
        if (incomplete.value) return;
      }
    }
    dfs([root]);
    return result;
  }
  const cp = paths(control, 'ZZ'),
    tp = incomplete.value ? new Map<string, string[][]>() : paths(target, 'XX');
  function withheld() {
    return {
      status: 'movable-tree-menu-budget-withheld' as const,
      scope,
      pathExpansions: expansions,
      pairTrials,
      certificate: null,
    };
  }
  if (incomplete.value) return withheld();
  for (const aux of [...cp.keys()].sort()) {
    for (const P of cp.get(aux)!)
      for (const Q of tp.get(aux) ?? []) {
        if (pairTrials === r.maxPairTrials) return withheld();
        pairTrials++;
        let suffix = 0;
        while (
          suffix < Math.min(P.length, Q.length) &&
          P[P.length - 1 - suffix] === Q[Q.length - 1 - suffix]
        )
          suffix++;
        if (
          P.filter((x) => Q.includes(x)).length !== suffix ||
          P.length + Q.length - suffix - 1 > r.maxUnionEdges
        )
          continue;
        for (const controlPhase of [0, 1] as const) {
          const move = controlPhase === 0 ? 'target' : 'control';
          for (const moveEndpoint of suffix === 1 ? (['none', move] as const) : ([move] as const)) {
            if (candidates.length === r.maxCandidates) return withheld();
            const candidate = {
              ...r.gate,
              controlPath: P,
              targetPath: Q,
              controlPhase,
              moveEndpoint,
            };
            if (
              !certifyColorCodeMovableTwoPhaseTree({
                edges: r.edges,
                ...(r.edgeCapabilities ? { edgeCapabilities: r.edgeCapabilities } : {}),
                logicalPlacement: r.logicalPlacement,
                gates: [candidate],
                maxUnionEdgesPerGate: r.maxUnionEdges,
              }).certificate
            )
              throw new Error('Enumerated valid movable tree contradicted occupancy validator');
            candidates.push(candidate);
          }
        }
      }
  }
  candidates.sort((a, b) => {
    const x = JSON.stringify(a),
      y = JSON.stringify(b);
    return x < y ? -1 : x > y ? 1 : 0;
  });
  const digest = createHash('sha256')
    .update(JSON.stringify([r, candidates]))
    .digest('hex');
  return {
    status: 'certified-complete-movable-color-code-tree-menu' as const,
    scope,
    pathExpansions: expansions,
    pairTrials,
    certificate: {
      artifactDigest: digest,
      candidates,
      candidateCount: candidates.length,
      completeWithinUnionEdgeCap: true as const,
      physicalLogicalChannelEstablished: false as const,
    },
  };
}
