import { createHash } from 'node:crypto';
import { verifyNeutralAtomAodStroke } from './neutral-atom-aod-stroke.js';
type Position = readonly [number, number];
type Atom = { readonly id: string; readonly position: Position };
type Stage = {
  readonly id: string;
  readonly opcode: 'cz' | 'ccz';
  readonly groups: ReadonlyArray<readonly string[]>;
};
type Step =
  | {
      readonly kind: 'stroke';
      readonly startTick: number;
      readonly endTick: number;
      readonly moves: ReadonlyArray<{ readonly id: string; readonly to: Position }>;
    }
  | { readonly kind: 'wait'; readonly startTick: number; readonly endTick: number }
  | {
      readonly kind: 'pulse';
      readonly startTick: number;
      readonly endTick: number;
      readonly stageId: string;
    };
export interface NeutralAtomWorldlineRequest {
  readonly contextId: string;
  readonly programId: string;
  readonly modelId: string;
  readonly coordinateUnit: string;
  readonly tickUnit: string;
  readonly minimumSeparation: number;
  readonly maximumSpeedUnitsPerTick: number;
  readonly requirePickupIntersectionClosure?: boolean | undefined;
  readonly entanglingZoneMinimumX: number;
  readonly interactionRadius: number;
  readonly czPulseTicks: number;
  readonly cczPulseTicks: number;
  readonly transferOverheadTicksPerStroke: number;
  readonly initial: readonly Atom[];
  readonly final: readonly Atom[];
  readonly stages: readonly Stage[];
  readonly steps: readonly Step[];
  /** Declared integer negative-log cost units; no hardware fit is inferred. */
  readonly costScale: number;
  readonly transferLogLossUnits: number;
  readonly atomTickLogLossUnits: number;
  readonly czLogLossUnits: number;
  readonly cczLogLossUnits: number;
  readonly maxWork: number;
}
const id = (s: string) => typeof s === 'string' && s.trim().length > 0;
const nonneg = (n: number) => Number.isSafeInteger(n) && n >= 0;
const pos = (n: number) => nonneg(n) && n > 0;
const arr = (x: unknown): boolean => Array.isArray(x);
const hash = (x: unknown) => createHash('sha256').update(JSON.stringify(x)).digest('hex');
function point(p: Position): Position {
  const raw: unknown = p;
  if (!Array.isArray(raw) || raw.length !== 2 || !p.every(Number.isSafeInteger))
    throw new RangeError('Invalid worldline point');
  return [p[0], p[1]];
}
const distance = (a: Position, b: Position) =>
  (BigInt(a[0]) - BigInt(b[0])) ** 2n + (BigInt(a[1]) - BigInt(b[1])) ** 2n;
const same = (a: Position, b: Position) => a[0] === b[0] && a[1] === b[1];
/** NACA Eq.1-inspired declared complete-worldline accounting. Restricted
 * planar AOD strokes release carried atoms after every stroke; pulse geometry
 * requires all and only the specified interacting groups in the active zone.
 * No optical dynamics, hardware execution or gate-unitary equivalence inferred. */
export function evaluateNeutralAtomWorldline(input: NeutralAtomWorldlineRequest) {
  const r = structuredClone(input);
  if (
    ![r.contextId, r.programId, r.modelId, r.coordinateUnit, r.tickUnit].every(id) ||
    !pos(r.minimumSeparation) ||
    !pos(r.maximumSpeedUnitsPerTick) ||
    (r.requirePickupIntersectionClosure !== undefined &&
      typeof r.requirePickupIntersectionClosure !== 'boolean') ||
    !Number.isSafeInteger(r.entanglingZoneMinimumX) ||
    !pos(r.czPulseTicks) ||
    !pos(r.cczPulseTicks) ||
    !nonneg(r.transferOverheadTicksPerStroke) ||
    !pos(r.interactionRadius) ||
    r.interactionRadius < r.minimumSeparation ||
    !pos(r.costScale) ||
    ![r.transferLogLossUnits, r.atomTickLogLossUnits, r.czLogLossUnits, r.cczLogLossUnits].every(
      nonneg,
    ) ||
    !pos(r.maxWork) ||
    r.maxWork > 20000000 ||
    !arr(r.initial) ||
    r.initial.length < 1 ||
    r.initial.length > 256 ||
    !arr(r.final) ||
    r.final.length !== r.initial.length ||
    !arr(r.stages) ||
    r.stages.length > 4096 ||
    !arr(r.steps) ||
    r.steps.length > 20000
  )
    throw new RangeError('Invalid bounded complete atom worldline model');
  const n = r.initial.length,
    perReplay = n * n + n + 1;
  if ((r.steps.length + 2) * perReplay > r.maxWork)
    throw new RangeError('Worldline replay work exceeded');
  const current = new Map<string, Position>();
  for (const a of r.initial) {
    if (!id(a.id) || current.has(a.id)) throw new RangeError('Duplicate or invalid worldline atom');
    const p = point(a.position);
    if (p[0] >= r.entanglingZoneMinimumX) throw new RangeError('Initial atom not in storage');
    current.set(a.id, p);
  }
  const final = new Map<string, Position>();
  for (const a of r.final) {
    if (!current.has(a.id) || final.has(a.id)) throw new RangeError('Invalid final atom identity');
    const p = point(a.position);
    if (p[0] >= r.entanglingZoneMinimumX) throw new RangeError('Final atom not in storage');
    final.set(a.id, p);
  }
  const stageIds = new Set<string>();
  for (const s of r.stages) {
    const op: unknown = s.opcode,
      seen = new Set<string>(),
      arity = op === 'cz' ? 2 : op === 'ccz' ? 3 : 0;
    if (
      !id(s.id) ||
      stageIds.has(s.id) ||
      arity === 0 ||
      !arr(s.groups) ||
      s.groups.length < 1 ||
      s.groups.length > n
    )
      throw new RangeError('Invalid native worldline stage');
    stageIds.add(s.id);
    for (const g of s.groups) {
      if (!arr(g) || g.length !== arity) throw new RangeError('Invalid native gate arity');
      for (const a of g) {
        if (!current.has(a) || seen.has(a)) throw new RangeError('Conflicting native pulse atom');
        seen.add(a);
      }
    }
  }
  const common = {
    contextId: r.contextId,
    coordinateUnit: r.coordinateUnit,
    tickUnit: r.tickUnit,
    minimumSeparation: r.minimumSeparation,
    maximumSpeedUnitsPerTick: r.maximumSpeedUnitsPerTick,
    requirePickupIntersectionClosure: r.requirePickupIntersectionClosure,
  };
  function stationary() {
    const a = verifyNeutralAtomAodStroke({
      ...common,
      startTick: 0,
      endTick: 1,
      atoms: [...current].map(([id, p]) => ({ id, from: p, to: p, carriedByAod: false })),
    });
    if (!a.admitted) throw new RangeError('Invalid worldline endpoint clearance');
  }
  stationary();
  let time = 0,
    nextStage = 0,
    transfers = 0,
    cz = 0,
    ccz = 0;
  const trace = [];
  const radius = BigInt(r.interactionRadius) ** 2n;
  for (const step of r.steps) {
    if (
      !nonneg(step.startTick) ||
      !pos(step.endTick) ||
      step.startTick !== time ||
      step.endTick <= step.startTick
    )
      throw new RangeError('Worldline time must be contiguous and strictly increasing');
    const kind = step.kind;
    if (!['stroke', 'pulse', 'wait'].includes(kind))
      throw new RangeError('Unknown worldline step kind');
    if (kind === 'stroke') {
      if (!arr(step.moves) || step.moves.length < 1 || step.moves.length > n)
        throw new RangeError('Invalid worldline stroke move population');
      const targets = new Map<string, Position>();
      for (const m of step.moves) {
        const p = current.get(m.id),
          q = point(m.to);
        if (p === undefined || targets.has(m.id) || same(p, q))
          throw new RangeError('Invalid worldline stroke identity or empty move');
        targets.set(m.id, q);
      }
      if (BigInt(step.startTick) + BigInt(r.transferOverheadTicksPerStroke) >= BigInt(step.endTick))
        throw new RangeError(
          'Worldline stroke lacks a positive movement interval after transfer overhead',
        );
      const stroke = verifyNeutralAtomAodStroke({
        ...common,
        startTick: step.startTick + r.transferOverheadTicksPerStroke,
        endTick: step.endTick,
        atoms: [...current].map(([id, p]) => ({
          id,
          from: p,
          to: targets.get(id) ?? p,
          carriedByAod: targets.has(id),
        })),
      });
      if (!stroke.admitted) throw new RangeError('Inadmissible worldline stroke');
      for (const [id, p] of targets) current.set(id, p);
      transfers += 2 * targets.size;
      trace.push({ kind, proofDigest: stroke.contextDigest });
    } else if (kind === 'pulse') {
      const expected = r.stages[nextStage];
      if (expected?.id !== step.stageId || !id(step.stageId))
        throw new RangeError('Worldline pulse misses the frozen stage sequence');
      if (
        step.endTick - step.startTick !==
        (expected.opcode === 'cz' ? r.czPulseTicks : r.cczPulseTicks)
      )
        throw new RangeError('Worldline pulse duration contradicts frozen native gate model');
      const groupByAtom = new Map<string, number>();
      expected.groups.forEach((g, i) => {
        g.forEach((a) => groupByAtom.set(a, i));
      });
      const active = [...current].filter(([_id, p]) => p[0] >= r.entanglingZoneMinimumX);
      if (active.length !== groupByAtom.size || active.some(([id]) => !groupByAtom.has(id)))
        throw new RangeError('Pulse zone contains missing or extraneous atoms');
      for (let i = 0; i < active.length; i++)
        for (let j = i + 1; j < active.length; j++) {
          const a = active[i]!,
            b = active[j]!,
            interacts = distance(a[1], b[1]) <= radius;
          if (interacts !== (groupByAtom.get(a[0]) === groupByAtom.get(b[0])))
            throw new RangeError('Pulse interaction geometry contradicts intended gate groups');
        }
      if (expected.opcode === 'cz') cz += expected.groups.length;
      else ccz += expected.groups.length;
      nextStage++;
      trace.push({ kind, stageId: expected.id });
    } else trace.push({ kind });
    time = step.endTick;
  }
  if (nextStage !== r.stages.length || [...current].some(([id, p]) => !same(p, final.get(id)!)))
    throw new RangeError('Incomplete worldline or final storage cleanup');
  stationary();
  const transferLoss = BigInt(transfers) * BigInt(r.transferLogLossUnits),
    dephasingLoss = BigInt(n) * BigInt(time) * BigInt(r.atomTickLogLossUnits),
    gateLoss = BigInt(cz) * BigInt(r.czLogLossUnits) + BigInt(ccz) * BigInt(r.cczLogLossUnits);
  return {
    contextDigest: hash(r),
    programDigest: hash({ id: r.programId, stages: r.stages }),
    comparisonModelDigest: hash({
      modelId: r.modelId,
      coordinateUnit: r.coordinateUnit,
      tickUnit: r.tickUnit,
      minimumSeparation: r.minimumSeparation,
      maximumSpeedUnitsPerTick: r.maximumSpeedUnitsPerTick,
      requirePickupIntersectionClosure: r.requirePickupIntersectionClosure,
      entanglingZoneMinimumX: r.entanglingZoneMinimumX,
      interactionRadius: r.interactionRadius,
      czPulseTicks: r.czPulseTicks,
      cczPulseTicks: r.cczPulseTicks,
      transferOverheadTicksPerStroke: r.transferOverheadTicksPerStroke,
      initial: r.initial,
      final: r.final,
      costScale: r.costScale,
      transferLogLossUnits: r.transferLogLossUnits,
      atomTickLogLossUnits: r.atomTickLogLossUnits,
      czLogLossUnits: r.czLogLossUnits,
      cczLogLossUnits: r.cczLogLossUnits,
    }),
    trace,
    atoms: n,
    completedStages: nextStage,
    transfers,
    cz,
    ccz,
    executionTicks: time,
    costScale: r.costScale,
    transferLogLossUnits: transferLoss.toString(),
    dephasingLogLossUnits: dephasingLoss.toString(),
    gateLogLossUnits: gateLoss.toString(),
    totalLogLossUnits: (transferLoss + dephasingLoss + gateLoss).toString(),
    scope: 'declared-complete-planar-pickup-drop-worldline-and-additive-log-loss' as const,
    hardwareFidelityProved: false as const,
  };
}
