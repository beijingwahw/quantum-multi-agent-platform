import { buildColorCodeEdgeRiskLedger } from './color-code-edge-risk-ledger.js';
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
  ColorCodeMovableTimeOptimalProgramRequest,
  solveColorCodeMovableTimeOptimalProgram,
} from './color-code-movable-time-optimal-program.js';
export type ColorCodeMovableTimeOptimalProgramReport = ReturnType<
  typeof solveColorCodeMovableTimeOptimalProgram
>;
type Placement = ColorCodeMovableTwoPhaseTreeRequest['logicalPlacement'];
/** Independently verify the declared timetable, then solve a bounded
 * acyclic dynamic program by number of completed operations, retaining
 * the least-time label for each placement. Exhaust the strictly cheaper
 * time-cap for a claimed optimum, or the full cap for infeasibility. */
export function verifyColorCodeMovableTimeOptimalProgram(
  input: ColorCodeMovableTimeOptimalProgramRequest,
  claimed: ColorCodeMovableTimeOptimalProgramReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    s = r.program,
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
    throw new RangeError('Invalid weighted movable program replay');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    caps = s.edgeCapabilities ? { edgeCapabilities: s.edgeCapabilities } : {},
    init = certifyColorCodeMovableTwoPhaseTree({
      edges: s.edges,
      ...caps,
      logicalPlacement: s.logicalPlacement,
      gates: [],
      maxUnionEdgesPerGate: s.maxUnionEdges,
    });
  if (!init.certificate) throw new RangeError('Invalid initial logical placement');
  const riskBudget = r.riskBudget;
  if (riskBudget) {
    buildColorCodeEdgeRiskLedger(s.edges, riskBudget.edgeBounds, riskBudget.denominator);
    if (!safe(riskBudget.maxTotalRiskUnits, 0, riskBudget.denominator))
      throw new RangeError('Invalid movable program risk cap');
  }
  const edgeKey = (a: string, b: string) => JSON.stringify(a < b ? [a, b] : [b, a]),
    bounds = new Map(
      (riskBudget?.edgeBounds ?? []).map((row) => [edgeKey(row.edge[0], row.edge[1]), row]),
    ),
    gateRisk = (g: ColorCodeMovableTreeCandidate) => {
      if (!riskBudget) return 0;
      let total = 0;
      for (const [q, path] of [g.controlPath, g.targetPath].entries())
        for (let i = 1; i < path.length; i++) {
          const row = bounds.get(edgeKey(path[i - 1]!, path[i]!))!;
          total += q === 0 ? row.zzUpperUnits : row.xxUpperUnits;
        }
      return total;
    };
  const ids = new Map(s.operations.map((x, i) => [x.id, i])),
    names = new Set(s.logicalPlacement.map((x) => x.logicalId)),
    pred: number[] = [];
  for (const [i, g] of s.operations.entries()) {
    if (!g.id || g.controlId === g.targetId || !names.has(g.controlId) || !names.has(g.targetId))
      throw new RangeError('Invalid operation');
    let mask = 0;
    for (const x of g.predecessors ?? []) {
      const j = ids.get(x);
      if (j === undefined || j >= i) throw new RangeError('Invalid earlier predecessor');
      mask |= 1 << j;
    }
    for (let j = 0; j < i; j++) {
      const x = s.operations[j]!;
      if (
        [x.controlId, x.targetId].includes(g.controlId) ||
        [x.controlId, x.targetId].includes(g.targetId)
      )
        mask |= 1 << j;
    }
    pred.push(mask);
  }
  if (
    !safe(c.statesSettled, 0, s.maxStates) ||
    !safe(c.menusEnumerated, 0, s.maxMenus) ||
    !safe(c.transitionNodes, 0, s.maxTransitionNodes) ||
    !Object.is(c.minimumDeclaredTimeEstablished, true) ||
    !Object.is(c.minimumPhysicalTimeEstablished, false) ||
    !Object.is(c.hardwareExecuted, false) ||
    c.riskDenominator !== (riskBudget?.denominator ?? null)
  )
    return mismatch('reported bounds or scope differs');
  const goal = (1 << s.operations.length) - 1;
  if (c.declaredTotalTicks === null) {
    if (
      p.status !== 'certified-movable-color-code-program-infeasible-within-declared-time-cap' ||
      c.layers.length !== 0 ||
      !Object.is(c.finalPlacement, null) ||
      !Object.is(c.declaredRiskUpperUnits, null)
    )
      return mismatch('infeasible label differs');
  } else {
    if (
      p.status !== 'certified-time-optimal-movable-color-code-program' ||
      !safe(c.declaredTotalTicks, 1, r.maxTotalTicks) ||
      c.layers.length === 0 ||
      c.layers.length > s.operations.length
    )
      return mismatch('declared time witness invalid');
    let done = 0,
      placement = s.logicalPlacement,
      time = 0,
      risk = 0;
    for (const [i, row] of c.layers.entries()) {
      if (row.layer !== i || row.startTick !== time || row.gates.length === 0)
        return mismatch('layer timing or identity differs');
      let next = done;
      for (const g of row.gates) {
        const k = ids.get(g.id),
          op = k === undefined ? undefined : s.operations[k];
        if (
          k === undefined ||
          g.controlId !== op?.controlId ||
          g.targetId !== op.targetId ||
          (next & (1 << k)) !== 0 ||
          (pred[k]! & done) !== pred[k] ||
          (!s.allowMovement && g.moveEndpoint !== 'none')
        )
          return mismatch('layer precedence or movement differs');
        next |= 1 << k;
      }
      const layerRisk = row.gates.reduce((sum, g) => sum + gateRisk(g), 0);
      risk += layerRisk;
      if (row.riskUpperUnits !== layerRisk || (riskBudget && risk > riskBudget.maxTotalRiskUnits))
        return mismatch('declared union risk exceeds cap or differs');
      time +=
        r.phase0Ticks +
        r.phase1Ticks +
        (row.gates.some((g) => g.moveEndpoint !== 'none') ? r.movementCommitTicks : 0);
      const v = verifyColorCodeMovableTwoPhaseTree(
        {
          edges: s.edges,
          ...caps,
          logicalPlacement: placement,
          gates: row.gates,
          maxUnionEdgesPerGate: s.maxUnionEdges,
        },
        row.proof,
      );
      if (
        row.endTick !== time ||
        !v.certificate ||
        JSON.stringify(v) !== JSON.stringify(row.independentReplay)
      )
        return mismatch('route or timing replay withheld');
      const resident = placement.map((x) => x.vertex);
      if (
        r.maxResidentAndPhasePatches !== undefined &&
        [0, 1].some(
          (phase) =>
            new Set([
              ...resident,
              ...row.gates.flatMap((g) =>
                g.controlPhase === phase ? g.controlPath : g.targetPath,
              ),
            ]).size > r.maxResidentAndPhasePatches!,
        )
      )
        return mismatch('declared patch occupancy exceeds cap');
      placement = v.certificate.finalPlacement;
      done = next;
    }
    if (
      done !== goal ||
      time !== c.declaredTotalTicks ||
      c.declaredRiskUpperUnits !== (riskBudget ? risk : null) ||
      JSON.stringify(placement) !== JSON.stringify(c.finalPlacement)
    )
      return mismatch('final declared weighted program result differs');
  }
  const cap = c.declaredTotalTicks === null ? r.maxTotalTicks : c.declaredTotalTicks - 1,
    pop = (x: number) => x.toString(2).split('1').length - 1,
    key = (done: number, placement: Placement, risk: number) =>
      JSON.stringify([done, placement, risk]),
    buckets = Array.from(
      { length: s.operations.length + 1 },
      () => new Map<string, { done: number; placement: Placement; time: number; risk: number }>(),
    ),
    cache = new Map<string, ColorCodeMovableTreeCandidate[]>(),
    count = { states: 1, menus: 0, nodes: 0 };
  buckets[0]!.set(key(0, s.logicalPlacement, 0), {
    done: 0,
    placement: s.logicalPlacement,
    time: 0,
    risk: 0,
  });
  for (let card = 0; card <= s.operations.length; card++)
    for (const state of buckets[card]!.values()) {
      if (state.done === goal)
        return mismatch('independent DP found strictly cheaper or supposedly impossible route');
      const domains: Array<{ i: number; menu: ColorCodeMovableTreeCandidate[] }> = [];
      for (let i = 0; i < s.operations.length; i++)
        if ((state.done & (1 << i)) === 0 && (pred[i]! & state.done) === pred[i]!) {
          const op = s.operations[i]!,
            gate = { id: op.id, controlId: op.controlId, targetId: op.targetId },
            k = JSON.stringify([state.placement, gate.id]);
          let menu = cache.get(k);
          if (!menu) {
            if (count.menus === s.maxMenus)
              return {
                status: 'movable-time-optimum-replay-menu-budget-withheld' as const,
                certificate: null,
              };
            count.menus++;
            const req = {
                edges: s.edges,
                ...caps,
                logicalPlacement: state.placement,
                gate,
                maxUnionEdges: s.maxUnionEdges,
                maxPathExpansions: s.maxPathExpansions,
                maxPairTrials: s.maxPairTrials,
                maxCandidates: s.maxCandidates,
              },
              proof = enumerateColorCodeMovableTreeMenu(req),
              v = verifyColorCodeMovableTreeMenu(req, proof);
            if (!proof.certificate || !v.certificate)
              return {
                status: 'movable-time-optimum-replay-local-menu-withheld' as const,
                certificate: null,
              };
            menu = proof.certificate.candidates.filter(
              (x) => s.allowMovement || x.moveEndpoint === 'none',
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
        moved: boolean,
        layerRisk: number,
      ) {
        if (count.nodes === s.maxTransitionNodes) {
          exhausted.value = true;
          return;
        }
        count.nodes++;
        if (i === domains.length) {
          if (done === state.done) return;
          const resident = state.placement.map((x) => x.vertex);
          if (
            r.maxResidentAndPhasePatches !== undefined &&
            (new Set([...resident, ...phase0]).size > r.maxResidentAndPhasePatches ||
              new Set([...resident, ...phase1]).size > r.maxResidentAndPhasePatches)
          )
            return;
          const time =
            state.time + r.phase0Ticks + r.phase1Ticks + (moved ? r.movementCommitTicks : 0);
          if (time > cap) return;
          const risk = state.risk + layerRisk;
          if (riskBudget && risk > riskBudget.maxTotalRiskUnits) return;
          const k = key(done, placement, risk),
            bucket = buckets[pop(done)]!,
            old = bucket.get(k);
          if (!old || time < old.time) {
            if (!old && count.states === s.maxStates) {
              exhausted.value = true;
              return;
            }
            if (!old) count.states++;
            bucket.set(k, { done, placement, time, risk });
          }
          return;
        }
        visit(i + 1, done, phase0, phase1, placement, moved, layerRisk);
        if (Object.is(exhausted.value, true)) return;
        const domain = domains[i]!;
        for (const g of domain.menu) {
          const a = g.controlPhase === 0 ? g.controlPath : g.targetPath,
            b = g.controlPhase === 1 ? g.controlPath : g.targetPath;
          if (a.some((x) => phase0.has(x)) || b.some((x) => phase1.has(x))) continue;
          const q =
              g.moveEndpoint === 'none'
                ? null
                : g.moveEndpoint === 'control'
                  ? g.controlId
                  : g.targetId,
            after = placement.map((x) => ({
              logicalId: x.logicalId,
              vertex: x.logicalId === q ? g.controlPath.at(-1)! : x.vertex,
            }));
          visit(
            i + 1,
            done | (1 << domain.i),
            new Set([...phase0, ...a]),
            new Set([...phase1, ...b]),
            after,
            moved || q !== null,
            layerRisk + gateRisk(g),
          );
          if (Object.is(exhausted.value, true)) return;
        }
      }
      visit(0, state.done, new Set(), new Set(), state.placement, false, 0);
      if (Object.is(exhausted.value, true))
        return {
          status: 'movable-time-optimum-replay-state-budget-withheld' as const,
          certificate: null,
        };
    }
  return {
    status:
      c.declaredTotalTicks === null
        ? ('verified-movable-color-code-program-infeasible-within-declared-time-cap' as const)
        : ('verified-time-optimal-movable-color-code-program' as const),
    certificate: {
      minimumDeclaredTicks: c.declaredTotalTicks,
      statesReplayed: count.states,
      minimumDeclaredTimeEstablished: true as const,
      minimumPhysicalTimeEstablished: false as const,
    },
  };
}
