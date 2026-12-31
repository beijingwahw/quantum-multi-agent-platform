import {
  enumerateColorCodeMovableTreeMenu,
  type ColorCodeMovableTreeMenuRequest,
  type ColorCodeMovableTreeCandidate,
} from './color-code-movable-tree-menu.js';
import { verifyColorCodeMovableTreeMenu } from './color-code-movable-tree-menu-replay.js';
import {
  certifyColorCodeMovableTwoPhaseTree,
  type ColorCodeMovableTwoPhaseTreeRequest,
} from './color-code-movable-two-phase-tree.js';
import { verifyColorCodeMovableTwoPhaseTree } from './color-code-movable-two-phase-tree-replay.js';
export interface ColorCodeMovableProgramScheduleRequest extends Omit<
  ColorCodeMovableTreeMenuRequest,
  'gate'
> {
  readonly operations: ReadonlyArray<
    ColorCodeMovableTreeMenuRequest['gate'] & { readonly predecessors?: readonly string[] }
  >;
  readonly allowMovement: boolean;
  readonly maxStates: number;
  readonly maxMenus: number;
  readonly maxTransitionNodes: number;
}
type Placement = ColorCodeMovableTwoPhaseTreeRequest['logicalPlacement'];
type State = { done: number; placement: Placement; layers: ColorCodeMovableTreeCandidate[][] };
/** Exact breadth-first finite movable program scheduling. Respect the
 * supplied precedence DAG and original order of operations on each logical
 * qubit. At every state enumerate complete ready-gate menus and every
 * compatible nonempty subset including movement alternatives. Minimum
 * depth is certified only with untruncated lower layers. */
export function solveColorCodeMovableProgramSchedule(
  input: ColorCodeMovableProgramScheduleRequest,
) {
  const r = structuredClone(input),
    scope = 'complete-bounded-movable-color-code-program-minimum-depth' as const,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(r.operations.length, 1, 8) ||
    !safe(r.maxStates, 1, 1024) ||
    !safe(r.maxMenus, 1, 4096) ||
    !safe(r.maxTransitionNodes, 1, 1_000_000) ||
    typeof r.allowMovement !== 'boolean' ||
    new Set(r.operations.map((x) => x.id)).size !== r.operations.length
  )
    throw new RangeError('Invalid bounded movable color-code program');
  // Reuse the layer validator to validate graph and initial placement.
  const initialCheck = certifyColorCodeMovableTwoPhaseTree({
    edges: r.edges,
    ...(r.edgeCapabilities ? { edgeCapabilities: r.edgeCapabilities } : {}),
    logicalPlacement: r.logicalPlacement,
    gates: [],
    maxUnionEdgesPerGate: r.maxUnionEdges,
  });
  if (!initialCheck.certificate) throw new RangeError('Invalid initial movable placement');
  const names = new Set(r.logicalPlacement.map((x) => x.logicalId)),
    ids = new Map(r.operations.map((x, i) => [x.id, i])),
    previous = new Map<string, number>(),
    pred: number[] = [];
  for (const [i, g] of r.operations.entries()) {
    if (!g.id || g.controlId === g.targetId || !names.has(g.controlId) || !names.has(g.targetId))
      throw new RangeError('Invalid logical operation');
    let mask = 0;
    for (const x of g.predecessors ?? []) {
      const j = ids.get(x);
      if (j === undefined || j >= i)
        throw new RangeError('Predecessors must be earlier in declared order');
      mask |= 1 << j;
    }
    for (const q of [g.controlId, g.targetId]) {
      const j = previous.get(q);
      if (j !== undefined) mask |= 1 << j;
      previous.set(q, i);
    }
    pred.push(mask);
  }
  const goal = (1 << r.operations.length) - 1,
    verts = [...new Set(r.edges.flat())].sort(),
    bits = new Map(verts.map((v, i) => [v, 1n << BigInt(i)])),
    mask = (x: readonly string[]) => x.reduce((s, q) => s | bits.get(q)!, 0n),
    states: State[] = [{ done: 0, placement: r.logicalPlacement, layers: [] }],
    seen = new Set<string>(),
    stateKey = (done: number, placement: Placement) => JSON.stringify([done, placement]),
    cache = new Map<string, ColorCodeMovableTreeCandidate[]>(),
    progress = { expanded: 0, menus: 0, transitionNodes: 0 },
    withheld = (reason: string) => ({
      status: 'movable-program-search-budget-withheld' as const,
      scope,
      reason,
      certificate: null,
    });
  seen.add(stateKey(0, r.logicalPlacement));
  for (const current of states) {
    if (current.done === goal) {
      let placement = r.logicalPlacement;
      const layers = [];
      for (const [i, gates] of current.layers.entries()) {
        const req = {
            edges: r.edges,
            ...(r.edgeCapabilities ? { edgeCapabilities: r.edgeCapabilities } : {}),
            logicalPlacement: placement,
            gates,
            maxUnionEdgesPerGate: r.maxUnionEdges,
          },
          proof = certifyColorCodeMovableTwoPhaseTree(req),
          v = verifyColorCodeMovableTwoPhaseTree(req, proof);
        if (!v.certificate)
          throw new Error('Movable program layer failed independent occupancy replay');
        placement = v.certificate.finalPlacement;
        layers.push({ layer: i, gates, proof, independentReplay: v });
      }
      return {
        status: 'certified-optimal-movable-color-code-program' as const,
        scope,
        certificate: {
          depth: layers.length,
          layers,
          finalPlacement: placement,
          statesExpanded: progress.expanded,
          menusEnumerated: progress.menus,
          transitionNodes: progress.transitionNodes,
          minimumDepthEstablished: true as const,
          physicalLogicalChannelEstablished: false as const,
        },
      };
    }
    progress.expanded++;
    const ready = r.operations
        .map((_, i) => i)
        .filter((i) => (current.done & (1 << i)) === 0 && (pred[i]! & current.done) === pred[i]!),
      domains: Array<{
        i: number;
        rows: Array<{ g: ColorCodeMovableTreeCandidate; m0: bigint; m1: bigint }>;
      }> = [];
    for (const i of ready) {
      const op = r.operations[i]!,
        gate = { id: op.id, controlId: op.controlId, targetId: op.targetId },
        key = JSON.stringify([current.placement, gate.id]);
      let menu = cache.get(key);
      if (!menu) {
        if (progress.menus === r.maxMenus) return withheld('complete menu budget exhausted');
        progress.menus++;
        const req = {
            edges: r.edges,
            ...(r.edgeCapabilities ? { edgeCapabilities: r.edgeCapabilities } : {}),
            logicalPlacement: current.placement,
            gate,
            maxUnionEdges: r.maxUnionEdges,
            maxPathExpansions: r.maxPathExpansions,
            maxPairTrials: r.maxPairTrials,
            maxCandidates: r.maxCandidates,
          },
          proof = enumerateColorCodeMovableTreeMenu(req),
          v = verifyColorCodeMovableTreeMenu(req, proof);
        if (!proof.certificate || !v.certificate) return withheld('local tree population withheld');
        menu = proof.certificate.candidates.filter(
          (x) => r.allowMovement || x.moveEndpoint === 'none',
        );
        cache.set(key, menu);
      }
      domains.push({
        i,
        rows: menu.map((g) => ({
          g,
          m0: mask(g.controlPhase === 0 ? g.controlPath : g.targetPath),
          m1: mask(g.controlPhase === 1 ? g.controlPath : g.targetPath),
        })),
      });
    }
    let exhausted = false;
    const choice: ColorCodeMovableTreeCandidate[] = [];
    function visit(k: number, m0: bigint, m1: bigint, done: number) {
      if (progress.transitionNodes === r.maxTransitionNodes) {
        exhausted = true;
        return;
      }
      progress.transitionNodes++;
      if (k === domains.length) {
        if (choice.length === 0) return;
        const updates = new Map<string, string>();
        for (const g of choice)
          if (g.moveEndpoint !== 'none')
            updates.set(
              g.moveEndpoint === 'control' ? g.controlId : g.targetId,
              g.controlPath.at(-1)!,
            );
        const placement: Placement = current.placement.map((x) => ({
            logicalId: x.logicalId,
            vertex: updates.get(x.logicalId) ?? x.vertex,
          })),
          key = stateKey(done, placement);
        if (!seen.has(key)) {
          if (states.length === r.maxStates) {
            exhausted = true;
            return;
          }
          seen.add(key);
          states.push({ done, placement, layers: [...current.layers, [...choice]] });
        }
        return;
      }
      const domain = domains[k]!;
      for (const x of domain.rows) {
        if ((m0 & x.m0) !== 0n || (m1 & x.m1) !== 0n) continue;
        choice.push(x.g);
        visit(k + 1, m0 | x.m0, m1 | x.m1, done | (1 << domain.i));
        choice.pop();
        if (Object.is(exhausted, true)) return;
      }
      visit(k + 1, m0, m1, done);
    }
    visit(0, 0n, 0n, current.done);
    if (Object.is(exhausted, true))
      return withheld('global state or transition population exhausted');
  }
  return {
    status: 'certified-movable-color-code-program-infeasible-within-route-cap' as const,
    scope,
    certificate: {
      depth: null,
      layers: [],
      finalPlacement: null,
      statesExpanded: progress.expanded,
      menusEnumerated: progress.menus,
      transitionNodes: progress.transitionNodes,
      minimumDepthEstablished: true as const,
      physicalLogicalChannelEstablished: false as const,
    },
  };
}
