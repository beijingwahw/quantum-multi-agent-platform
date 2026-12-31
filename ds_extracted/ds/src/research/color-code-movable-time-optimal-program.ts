import {
  buildColorCodeEdgeRiskLedger,
  type ColorCodeEdgeRiskBound,
} from './color-code-edge-risk-ledger.js';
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
import type { ColorCodeMovableProgramScheduleRequest } from './color-code-movable-program-schedule.js';
export interface ColorCodeMovableTimeOptimalProgramRequest {
  readonly program: ColorCodeMovableProgramScheduleRequest;
  readonly phase0Ticks: number;
  readonly phase1Ticks: number;
  readonly movementCommitTicks: number;
  readonly maxTotalTicks: number;
  readonly maxResidentAndPhasePatches?: number;
  readonly riskBudget?: {
    readonly denominator: number;
    readonly maxTotalRiskUnits: number;
    readonly edgeBounds: readonly ColorCodeEdgeRiskBound[];
  };
}
type Placement = ColorCodeMovableTwoPhaseTreeRequest['logicalPlacement'];
type Label = {
  done: number;
  placement: Placement;
  ticks: number;
  risk: number;
  layers: ColorCodeMovableTreeCandidate[][];
};
/** Dijkstra on completed operations and actual logical placement. Each
 * compatible nonempty layer costs the declared two phase durations plus
 * commit overhead if any endpoint moves. Complete bounded transition
 * generation certifies minimum total model time, not physical time. */
export function solveColorCodeMovableTimeOptimalProgram(
  input: ColorCodeMovableTimeOptimalProgramRequest,
) {
  const r = structuredClone(input),
    s = r.program,
    scope = 'bounded-movable-color-code-program-minimum-declared-time' as const,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(r.phase0Ticks, 1, 1_000_000) ||
    !safe(r.phase1Ticks, 1, 1_000_000) ||
    !safe(r.movementCommitTicks, 0, 1_000_000) ||
    !safe(r.maxTotalTicks, 1, 1_000_000_000) ||
    (r.maxResidentAndPhasePatches !== undefined && !safe(r.maxResidentAndPhasePatches, 1, 256)) ||
    !safe(s.operations.length, 1, 8) ||
    !safe(s.maxStates, 1, 1024) ||
    !safe(s.maxMenus, 1, 4096) ||
    !safe(s.maxTransitionNodes, 1, 1_000_000) ||
    typeof s.allowMovement !== 'boolean' ||
    new Set(s.operations.map((x) => x.id)).size !== s.operations.length
  )
    throw new RangeError('Invalid bounded movable time schedule');
  const riskLedger = r.riskBudget
    ? buildColorCodeEdgeRiskLedger(s.edges, r.riskBudget.edgeBounds, r.riskBudget.denominator)
    : null;
  if (r.riskBudget && !safe(r.riskBudget.maxTotalRiskUnits, 0, r.riskBudget.denominator))
    throw new RangeError('Invalid movable program risk cap');
  const layerRisk = (gates: readonly ColorCodeMovableTreeCandidate[]) =>
    riskLedger ? gates.reduce((sum, g) => sum + riskLedger.riskUnits(g).totalUpperUnits, 0) : 0;
  const caps = s.edgeCapabilities ? { edgeCapabilities: s.edgeCapabilities } : {},
    init = certifyColorCodeMovableTwoPhaseTree({
      edges: s.edges,
      ...caps,
      logicalPlacement: s.logicalPlacement,
      gates: [],
      maxUnionEdgesPerGate: s.maxUnionEdges,
    });
  if (!init.certificate) throw new RangeError('Invalid initial logical placement');
  const names = new Set(s.logicalPlacement.map((x) => x.logicalId)),
    ids = new Map(s.operations.map((x, i) => [x.id, i])),
    prev = new Map<string, number>(),
    pred: number[] = [];
  for (const [i, g] of s.operations.entries()) {
    if (!g.id || g.controlId === g.targetId || !names.has(g.controlId) || !names.has(g.targetId))
      throw new RangeError('Invalid logical operation');
    let mask = 0;
    for (const x of g.predecessors ?? []) {
      const j = ids.get(x);
      if (j === undefined || j >= i) throw new RangeError('Predecessors must be earlier');
      mask |= 1 << j;
    }
    for (const q of [g.controlId, g.targetId]) {
      const j = prev.get(q);
      if (j !== undefined) mask |= 1 << j;
      prev.set(q, i);
    }
    pred.push(mask);
  }
  const key = (done: number, placement: Placement, risk: number) =>
      JSON.stringify([done, placement, risk]),
    goal = (1 << s.operations.length) - 1,
    labels = new Map<string, Label>(),
    settled = new Set<string>(),
    cache = new Map<string, ColorCodeMovableTreeCandidate[]>(),
    progress = { menus: 0, nodes: 0 },
    withheld = (reason: string) => ({
      status: 'movable-time-program-budget-withheld' as const,
      scope,
      reason,
      certificate: null,
    });
  labels.set(key(0, s.logicalPlacement, 0), {
    done: 0,
    placement: s.logicalPlacement,
    ticks: 0,
    risk: 0,
    layers: [],
  });
  for (;;) {
    let selectedKey: string | undefined, selected: Label | undefined;
    for (const [k, x] of labels)
      if (
        !settled.has(k) &&
        (!selected || x.ticks < selected.ticks || (x.ticks === selected.ticks && k < selectedKey!))
      ) {
        selected = x;
        selectedKey = k;
      }
    if (!selected || selectedKey === undefined) break;
    const current = selected;
    settled.add(selectedKey);
    if (current.done === goal) {
      let placement = s.logicalPlacement,
        time = 0,
        risk = 0;
      const rows = [];
      for (const [i, gates] of current.layers.entries()) {
        const req = {
            edges: s.edges,
            ...caps,
            logicalPlacement: placement,
            gates,
            maxUnionEdgesPerGate: s.maxUnionEdges,
          },
          proof = certifyColorCodeMovableTwoPhaseTree(req),
          v = verifyColorCodeMovableTwoPhaseTree(req, proof);
        if (!v.certificate) throw new Error('Weighted movable layer replay invariant');
        const cost =
          r.phase0Ticks +
          r.phase1Ticks +
          (gates.some((g) => g.moveEndpoint !== 'none') ? r.movementCommitTicks : 0);
        rows.push({
          layer: i,
          gates,
          startTick: time,
          endTick: time + cost,
          riskUpperUnits: layerRisk(gates),
          proof,
          independentReplay: v,
        });
        time += cost;
        risk += layerRisk(gates);
        placement = v.certificate.finalPlacement;
      }
      if (time !== current.ticks || risk !== current.risk)
        throw new Error('Weighted program path cost invariant');
      return {
        status: 'certified-time-optimal-movable-color-code-program' as const,
        scope,
        certificate: {
          declaredTotalTicks: time,
          declaredRiskUpperUnits: riskLedger ? risk : null,
          riskDenominator: riskLedger?.riskDenominator ?? null,
          layers: rows,
          finalPlacement: placement,
          statesSettled: settled.size,
          menusEnumerated: progress.menus,
          transitionNodes: progress.nodes,
          minimumDeclaredTimeEstablished: true as const,
          minimumPhysicalTimeEstablished: false as const,
          hardwareExecuted: false as const,
        },
      };
    }
    const ready = s.operations
        .map((_, i) => i)
        .filter((i) => (current.done & (1 << i)) === 0 && (pred[i]! & current.done) === pred[i]!),
      domains: Array<{ i: number; menu: ColorCodeMovableTreeCandidate[] }> = [];
    for (const i of ready) {
      const op = s.operations[i]!,
        gate = { id: op.id, controlId: op.controlId, targetId: op.targetId },
        k = JSON.stringify([current.placement, gate.id]);
      let menu = cache.get(k);
      if (!menu) {
        if (progress.menus === s.maxMenus) return withheld('menu budget exhausted');
        progress.menus++;
        const req = {
            edges: s.edges,
            ...caps,
            logicalPlacement: current.placement,
            gate,
            maxUnionEdges: s.maxUnionEdges,
            maxPathExpansions: s.maxPathExpansions,
            maxPairTrials: s.maxPairTrials,
            maxCandidates: s.maxCandidates,
          },
          p = enumerateColorCodeMovableTreeMenu(req),
          v = verifyColorCodeMovableTreeMenu(req, p);
        if (!p.certificate || !v.certificate) return withheld('complete local menu withheld');
        menu = p.certificate.candidates.filter((g) => s.allowMovement || g.moveEndpoint === 'none');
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
      chosen: ColorCodeMovableTreeCandidate[],
    ) {
      if (progress.nodes === s.maxTransitionNodes) {
        exhausted.value = true;
        return;
      }
      progress.nodes++;
      if (i === domains.length) {
        if (!chosen.length) return;
        const resident = current.placement.map((x) => x.vertex);
        if (
          r.maxResidentAndPhasePatches !== undefined &&
          (new Set([...resident, ...phase0]).size > r.maxResidentAndPhasePatches ||
            new Set([...resident, ...phase1]).size > r.maxResidentAndPhasePatches)
        )
          return;
        const cost =
            r.phase0Ticks +
            r.phase1Ticks +
            (chosen.some((x) => x.moveEndpoint !== 'none') ? r.movementCommitTicks : 0),
          time = current.ticks + cost;
        if (time > r.maxTotalTicks) return;
        const risk = current.risk + layerRisk(chosen);
        if (r.riskBudget && risk > r.riskBudget.maxTotalRiskUnits) return;
        const moved = new Map<string, string>();
        for (const g of chosen)
          if (g.moveEndpoint !== 'none')
            moved.set(
              g.moveEndpoint === 'control' ? g.controlId : g.targetId,
              g.controlPath.at(-1)!,
            );
        const placement: Placement = current.placement.map((x) => ({
            logicalId: x.logicalId,
            vertex: moved.get(x.logicalId) ?? x.vertex,
          })),
          k = key(done, placement, risk),
          old = labels.get(k);
        if (!old || time < old.ticks) {
          if (!old && labels.size === s.maxStates) {
            exhausted.value = true;
            return;
          }
          if (settled.has(k)) throw new Error('Dijkstra decreased settled label');
          labels.set(k, {
            done,
            placement,
            ticks: time,
            risk,
            layers: [...current.layers, [...chosen]],
          });
        }
        return;
      }
      const domain = domains[i]!;
      for (const g of domain.menu) {
        const a = g.controlPhase === 0 ? g.controlPath : g.targetPath,
          b = g.controlPhase === 1 ? g.controlPath : g.targetPath;
        if (a.some((x) => phase0.has(x)) || b.some((x) => phase1.has(x))) continue;
        visit(
          i + 1,
          done | (1 << domain.i),
          new Set([...phase0, ...a]),
          new Set([...phase1, ...b]),
          [...chosen, g],
        );
        if (exhausted.value) return;
      }
      visit(i + 1, done, phase0, phase1, chosen);
    }
    visit(0, current.done, new Set(), new Set(), []);
    if (exhausted.value) return withheld('state or transition budget exhausted');
  }
  return {
    status: 'certified-movable-color-code-program-infeasible-within-declared-time-cap' as const,
    scope,
    certificate: {
      declaredTotalTicks: null,
      declaredRiskUpperUnits: null,
      riskDenominator: riskLedger?.riskDenominator ?? null,
      layers: [],
      finalPlacement: null,
      statesSettled: settled.size,
      menusEnumerated: progress.menus,
      transitionNodes: progress.nodes,
      minimumDeclaredTimeEstablished: true as const,
      minimumPhysicalTimeEstablished: false as const,
      hardwareExecuted: false as const,
    },
  };
}
