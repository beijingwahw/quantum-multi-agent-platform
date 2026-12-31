import {
  certifyColorCodeMovableTwoPhaseTree,
  type ColorCodeMovableTwoPhaseTreeRequest,
} from './color-code-movable-two-phase-tree.js';
import { verifyColorCodeMovableTwoPhaseTree } from './color-code-movable-two-phase-tree-replay.js';
import {
  enumerateColorCodeMovableTreeMenu,
  type ColorCodeMovableTreeCandidate,
} from './color-code-movable-tree-menu.js';
import { verifyColorCodeMovableTreeMenu } from './color-code-movable-tree-menu-replay.js';
import type {
  ColorCodeMovableProgramScheduleRequest,
  solveColorCodeMovableProgramSchedule,
} from './color-code-movable-program-schedule.js';
export type ColorCodeMovableProgramScheduleReport = ReturnType<
  typeof solveColorCodeMovableProgramSchedule
>;
type Placement = ColorCodeMovableTwoPhaseTreeRequest['logicalPlacement'];
/** Independently replay every declared layer with actual moved locations,
 * then exhaust all strictly shorter BFS frontiers using phase sets and
 * full candidate menus. A finite infeasibility claim requires exhausting
 * every reachable frontier. Search telemetry from the producer is bounded
 * but not treated as independent proof. */
export function verifyColorCodeMovableProgramSchedule(
  input: ColorCodeMovableProgramScheduleRequest,
  claimed: ColorCodeMovableProgramScheduleReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(r.operations.length, 1, 8) ||
    !safe(r.maxStates, 1, 1024) ||
    !safe(r.maxMenus, 1, 4096) ||
    !safe(r.maxTransitionNodes, 1, 1_000_000) ||
    typeof r.allowMovement !== 'boolean' ||
    new Set(r.operations.map((x) => x.id)).size !== r.operations.length
  )
    throw new RangeError('Invalid bounded movable program replay');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    init = certifyColorCodeMovableTwoPhaseTree({
      edges: r.edges,
      ...(r.edgeCapabilities ? { edgeCapabilities: r.edgeCapabilities } : {}),
      logicalPlacement: r.logicalPlacement,
      gates: [],
      maxUnionEdgesPerGate: r.maxUnionEdges,
    });
  if (!init.certificate) throw new RangeError('Invalid initial logical placement');
  const ids = new Map(r.operations.map((x, i) => [x.id, i])),
    names = new Set(r.logicalPlacement.map((x) => x.logicalId)),
    pred: number[] = [];
  for (const [i, g] of r.operations.entries()) {
    if (!g.id || g.controlId === g.targetId || !names.has(g.controlId) || !names.has(g.targetId))
      throw new RangeError('Invalid logical operation');
    let mask = 0;
    for (const x of g.predecessors ?? []) {
      const j = ids.get(x);
      if (j === undefined || j >= i) throw new RangeError('Invalid earlier predecessor');
      mask |= 1 << j;
    }
    for (let k = 0; k < i; k++) {
      const a = r.operations[k]!;
      if (
        [a.controlId, a.targetId].includes(g.controlId) ||
        [a.controlId, a.targetId].includes(g.targetId)
      )
        mask |= 1 << k;
    }
    pred.push(mask);
  }
  const goal = (1 << r.operations.length) - 1;
  if (
    !safe(c.statesExpanded, 0, r.maxStates) ||
    !safe(c.menusEnumerated, 0, r.maxMenus) ||
    !safe(c.transitionNodes, 0, r.maxTransitionNodes) ||
    !Object.is(c.minimumDepthEstablished, true) ||
    !Object.is(c.physicalLogicalChannelEstablished, false)
  )
    return mismatch('bounded producer telemetry or scope differs');
  if (c.depth === null) {
    if (
      p.status !== 'certified-movable-color-code-program-infeasible-within-route-cap' ||
      c.layers.length !== 0 ||
      !Object.is(c.finalPlacement, null)
    )
      return mismatch('infeasible program certificate inconsistent');
  } else {
    if (
      p.status !== 'certified-optimal-movable-color-code-program' ||
      !safe(c.depth, 1, r.operations.length) ||
      c.layers.length !== c.depth
    )
      return mismatch('declared executable layer count differs');
    let placement = r.logicalPlacement,
      done = 0;
    for (const [i, row] of c.layers.entries()) {
      if (row.layer !== i || row.gates.length === 0)
        return mismatch('empty or incorrectly indexed layer');
      let nextDone = done;
      for (const g of row.gates) {
        const k = ids.get(g.id),
          op = k === undefined ? undefined : r.operations[k];
        if (
          k === undefined ||
          g.controlId !== op?.controlId ||
          g.targetId !== op.targetId ||
          (done & (1 << k)) !== 0 ||
          (nextDone & (1 << k)) !== 0 ||
          (pred[k]! & done) !== pred[k] ||
          (!r.allowMovement && g.moveEndpoint !== 'none')
        )
          return mismatch('gate identity, precedence or movement policy differs');
        nextDone |= 1 << k;
      }
      const v = verifyColorCodeMovableTwoPhaseTree(
        {
          edges: r.edges,
          ...(r.edgeCapabilities ? { edgeCapabilities: r.edgeCapabilities } : {}),
          logicalPlacement: placement,
          gates: row.gates,
          maxUnionEdgesPerGate: r.maxUnionEdges,
        },
        row.proof,
      );
      if (!v.certificate || JSON.stringify(v) !== JSON.stringify(row.independentReplay))
        return mismatch('declared layer occupancy or movement replay withheld');
      placement = v.certificate.finalPlacement;
      done = nextDone;
    }
    if (done !== goal || JSON.stringify(placement) !== JSON.stringify(c.finalPlacement))
      return mismatch('final program placement or gate coverage differs');
  }
  type State = { done: number; placement: Placement };
  const key = (done: number, placement: Placement) => JSON.stringify([done, placement]),
    seen = new Set([key(0, r.logicalPlacement)]),
    cache = new Map<string, ColorCodeMovableTreeCandidate[]>(),
    count = { menus: 0, nodes: 0, expanded: 0 };
  let frontier: State[] = [{ done: 0, placement: r.logicalPlacement }],
    depth = 0;
  while (frontier.length) {
    if (frontier.some((x) => x.done === goal))
      return mismatch('independent frontier contains a shorter or supposedly impossible program');
    if (c.depth !== null && depth + 1 >= c.depth)
      return {
        status: 'verified-optimal-movable-color-code-program' as const,
        certificate: {
          minimumDepth: c.depth,
          finalPlacement: c.finalPlacement,
          statesExpandedIndependently: count.expanded,
          minimumDepthEstablished: true as const,
        },
      };
    const nextFrontier: State[] = [];
    for (const state of frontier) {
      count.expanded++;
      const ready = r.operations
          .map((_, i) => i)
          .filter((i) => (state.done & (1 << i)) === 0 && (pred[i]! & state.done) === pred[i]!),
        domains: Array<{ i: number; menu: ColorCodeMovableTreeCandidate[] }> = [];
      for (const i of ready) {
        const op = r.operations[i]!,
          gate = { id: op.id, controlId: op.controlId, targetId: op.targetId },
          k = JSON.stringify([state.placement, gate.id]);
        let menu = cache.get(k);
        if (!menu) {
          if (count.menus === r.maxMenus)
            return {
              status: 'movable-program-optimum-replay-menu-budget-withheld' as const,
              certificate: null,
            };
          count.menus++;
          const req = {
              edges: r.edges,
              ...(r.edgeCapabilities ? { edgeCapabilities: r.edgeCapabilities } : {}),
              logicalPlacement: state.placement,
              gate,
              maxUnionEdges: r.maxUnionEdges,
              maxPathExpansions: r.maxPathExpansions,
              maxPairTrials: r.maxPairTrials,
              maxCandidates: r.maxCandidates,
            },
            p = enumerateColorCodeMovableTreeMenu(req),
            v = verifyColorCodeMovableTreeMenu(req, p);
          if (!p.certificate || !v.certificate)
            return {
              status: 'movable-program-optimum-replay-local-menu-withheld' as const,
              certificate: null,
            };
          menu = p.certificate.candidates.filter(
            (g) => r.allowMovement || g.moveEndpoint === 'none',
          );
          cache.set(k, menu);
        }
        domains.push({ i, menu });
      }
      const exhausted = { value: false };
      function visit(
        i: number,
        done: number,
        phase0: Set<string>,
        phase1: Set<string>,
        placement: Placement,
      ) {
        if (count.nodes === r.maxTransitionNodes) {
          exhausted.value = true;
          return;
        }
        count.nodes++;
        if (i === domains.length) {
          if (done === state.done) return;
          const k = key(done, placement);
          if (!seen.has(k)) {
            if (seen.size === r.maxStates) {
              exhausted.value = true;
              return;
            }
            seen.add(k);
            nextFrontier.push({ done, placement });
          }
          return;
        }
        visit(i + 1, done, phase0, phase1, placement);
        if (Object.is(exhausted.value, true)) return;
        const domain = domains[i]!;
        for (const g of domain.menu) {
          const a = g.controlPhase === 0 ? g.controlPath : g.targetPath,
            b = g.controlPhase === 1 ? g.controlPath : g.targetPath;
          if (a.some((x) => phase0.has(x)) || b.some((x) => phase1.has(x))) continue;
          const moved =
              g.moveEndpoint === 'none'
                ? null
                : g.moveEndpoint === 'control'
                  ? g.controlId
                  : g.targetId,
            after = placement.map((x) => ({
              logicalId: x.logicalId,
              vertex: x.logicalId === moved ? g.controlPath.at(-1)! : x.vertex,
            }));
          visit(
            i + 1,
            done | (1 << domain.i),
            new Set([...phase0, ...a]),
            new Set([...phase1, ...b]),
            after,
          );
          if (Object.is(exhausted.value, true)) return;
        }
      }
      visit(0, state.done, new Set(), new Set(), state.placement);
      if (Object.is(exhausted.value, true))
        return {
          status: 'movable-program-optimum-replay-state-budget-withheld' as const,
          certificate: null,
        };
    }
    frontier = nextFrontier;
    depth++;
  }
  if (c.depth !== null)
    return mismatch('declared feasible depth not connected to independently replayed frontier');
  return {
    status: 'verified-movable-color-code-program-infeasible-within-route-cap' as const,
    certificate: {
      minimumDepth: null,
      finalPlacement: null,
      statesExpandedIndependently: count.expanded,
      minimumDepthEstablished: true as const,
    },
  };
}
