import { createHash } from 'node:crypto';
import type {
  NeutralAtomWorldlineRequest,
  evaluateNeutralAtomWorldline,
} from './neutral-atom-worldline-ledger.js';
type Evidence = ReturnType<typeof evaluateNeutralAtomWorldline>;
type Point = readonly [number, number];
export interface NeutralAtomWorldlineReplayReport {
  readonly valid: boolean;
  readonly error: string | null;
}
const hash = (x: unknown) => createHash('sha256').update(JSON.stringify(x)).digest('hex');
const nonneg = (x: number) => Number.isSafeInteger(x) && x >= 0;
const positive = (x: number) => nonneg(x) && x > 0;
const identity = (x: string) => typeof x === 'string' && x.trim().length > 0;
const same = (a: Point, b: Point) => a[0] === b[0] && a[1] === b[1];
const point = (p: Point) =>
  Array.isArray(p) && Object.is(p.length, 2) && p.every(Number.isSafeInteger);
const delta = (a: Point, b: Point) =>
  [BigInt(a[0]) - BigInt(b[0]), BigInt(a[1]) - BigInt(b[1])] as const;
const dot = (a: readonly [bigint, bigint], b: readonly [bigint, bigint]) =>
  a[0] * b[0] + a[1] * b[1];
const norm = (a: readonly [bigint, bigint]) => dot(a, a);
/** Independent serial replay. Continuous separation uses the exact
 * minimum of each relative-position quadratic, not the stroke verifier. */
export function verifyNeutralAtomWorldlineLedger(
  input: NeutralAtomWorldlineRequest,
  e: Evidence,
): NeutralAtomWorldlineReplayReport {
  try {
    const r = structuredClone(input),
      n = r.initial.length;
    if (
      ![r.contextId, r.programId, r.modelId, r.coordinateUnit, r.tickUnit].every(identity) ||
      ![
        r.minimumSeparation,
        r.maximumSpeedUnitsPerTick,
        r.interactionRadius,
        r.czPulseTicks,
        r.cczPulseTicks,
        r.costScale,
        r.maxWork,
      ].every(positive) ||
      (r.requirePickupIntersectionClosure !== undefined &&
        typeof r.requirePickupIntersectionClosure !== 'boolean') ||
      !Number.isSafeInteger(r.entanglingZoneMinimumX) ||
      r.interactionRadius < r.minimumSeparation ||
      ![
        r.transferOverheadTicksPerStroke,
        r.transferLogLossUnits,
        r.atomTickLogLossUnits,
        r.czLogLossUnits,
        r.cczLogLossUnits,
      ].every(nonneg) ||
      n < 1 ||
      n > 256 ||
      r.final.length !== n ||
      r.stages.length > 4096 ||
      r.steps.length > 20000 ||
      r.maxWork > 20000000 ||
      (r.steps.length + 2) * (n * n + n + 1) > r.maxWork
    )
      throw new Error('Invalid bounded worldline replay model');
    const ids = r.initial.map((a) => a.id),
      positions = r.initial.map((a) => a.position),
      ix = new Map(ids.map((id, i) => [id, i]));
    if (
      new Set(ids).size !== n ||
      !ids.every(identity) ||
      positions.some((p) => !point(p) || p[0] >= r.entanglingZoneMinimumX)
    )
      throw new Error('Invalid original storage identity or coordinate');
    if (
      new Set(r.final.map((a) => a.id)).size !== n ||
      r.final.some(
        (a) => !ix.has(a.id) || !point(a.position) || a.position[0] >= r.entanglingZoneMinimumX,
      )
    )
      throw new Error('Invalid final storage identity or coordinate');
    if (new Set(r.stages.map((s) => s.id)).size !== r.stages.length)
      throw new Error('Duplicate stage identity');
    for (const stage of r.stages) {
      const arity = stage.opcode === 'cz' ? 2 : Object.is(stage.opcode, 'ccz') ? 3 : 0;
      const population = stage.groups.flat();
      if (
        !identity(stage.id) ||
        arity === 0 ||
        stage.groups.length < 1 ||
        stage.groups.length > n ||
        stage.groups.some((g) => g.length !== arity) ||
        new Set(population).size !== population.length ||
        population.some((id) => !ix.has(id))
      )
        throw new Error('Invalid native frozen gate stage');
    }
    const sep2 = BigInt(r.minimumSeparation) ** 2n;
    const order = (a: number, b: number) => (a < b ? -1 : a > b ? 1 : 0);
    // Relative line segment R+tV on [0,1]. Exact minimizer is the
    // endpoint or -R·V/|V|²; all comparisons use cross products.
    const clearance = (
      from: readonly Point[],
      to: readonly Point[],
      moved: ReadonlySet<number>,
      duration: number,
    ) => {
      const speed2 = (BigInt(r.maximumSpeedUnitsPerTick) * BigInt(duration)) ** 2n;
      for (let i = 0; i < n; i++) {
        if (norm(delta(to[i]!, from[i]!)) > speed2)
          throw new Error('Worldline speed exceeds declared cap');
        for (let j = i + 1; j < n; j++) {
          const left = delta(from[i]!, from[j]!),
            right = delta(to[i]!, to[j]!),
            v = deltaBig(right, left);
          const a = norm(v),
            b = dot(left, v),
            c = norm(left);
          if (
            c < sep2 ||
            norm(right) < sep2 ||
            (a > 0n && b < 0n && -b < a && (c - sep2) * a < b * b)
          )
            throw new Error('Continuous worldline clearance violation');
          if (moved.has(i) && moved.has(j))
            for (const dim of [0, 1] as const)
              if (order(from[i]![dim], from[j]![dim]) !== order(to[i]![dim], to[j]![dim]))
                throw new Error('AOD carried line order or sharing violation');
        }
      }
    };
    const deltaBig = (a: readonly [bigint, bigint], b: readonly [bigint, bigint]) =>
      [a[0] - b[0], a[1] - b[1]] as const;
    const none = new Set<number>();
    clearance(positions, positions, none, 1);
    let ticks = 0,
      next = 0,
      transfers = 0,
      cz = 0,
      ccz = 0;
    const trace: Evidence['trace'] = [];
    const radius2 = BigInt(r.interactionRadius) ** 2n;
    for (const step of r.steps) {
      if (
        !nonneg(step.startTick) ||
        !positive(step.endTick) ||
        step.startTick !== ticks ||
        step.endTick <= ticks
      )
        throw new Error('Noncontiguous worldline time');
      const duration = step.endTick - ticks;
      if (step.kind === 'stroke') {
        const targets = [...positions],
          moved = new Set<number>();
        if (
          step.moves.length < 1 ||
          step.moves.length > n ||
          duration <= r.transferOverheadTicksPerStroke
        )
          throw new Error('Invalid stroke population or movement duration');
        for (const move of step.moves) {
          const i = ix.get(move.id);
          if (i === undefined || moved.has(i) || !point(move.to) || same(positions[i]!, move.to))
            throw new Error('Invalid stroke target identity');
          moved.add(i);
          targets[i] = move.to;
        }
        if (r.requirePickupIntersectionClosure === true) {
          for (let i = 0; i < n; i++)
            if (
              !moved.has(i) &&
              [...moved].some((j) => positions[j]![0] === positions[i]![0]) &&
              [...moved].some((j) => positions[j]![1] === positions[i]![1])
            )
              throw new Error('Occupied pickup intersection includes stationary atom');
        }
        clearance(positions, targets, moved, duration - r.transferOverheadTicksPerStroke);
        trace.push({
          kind: 'stroke',
          proofDigest: hash({
            contextId: r.contextId,
            coordinateUnit: r.coordinateUnit,
            tickUnit: r.tickUnit,
            minimumSeparation: r.minimumSeparation,
            maximumSpeedUnitsPerTick: r.maximumSpeedUnitsPerTick,
            requirePickupIntersectionClosure: r.requirePickupIntersectionClosure,
            startTick: step.startTick + r.transferOverheadTicksPerStroke,
            endTick: step.endTick,
            atoms: ids.map((id, i) => ({
              id,
              from: positions[i]!,
              to: targets[i]!,
              carriedByAod: moved.has(i),
            })),
          }),
        });
        for (let i = 0; i < n; i++) positions[i] = targets[i]!;
        transfers += 2 * moved.size;
      } else if (step.kind === 'pulse') {
        const stage = r.stages[next++];
        if (
          stage?.id !== step.stageId ||
          duration !== (stage.opcode === 'cz' ? r.czPulseTicks : r.cczPulseTicks)
        )
          throw new Error('Frozen pulse sequence or duration differs');
        const group = new Map<string, number>();
        stage.groups.forEach((g, i) => {
          g.forEach((id) => {
            group.set(id, i);
          });
        });
        for (let i = 0; i < n; i++) {
          const active = positions[i]![0] >= r.entanglingZoneMinimumX;
          if (active !== group.has(ids[i]!)) throw new Error('Pulse active zone differs');
          if (active)
            for (let j = i + 1; j < n; j++)
              if (group.has(ids[j]!)) {
                const adjacent = norm(delta(positions[i]!, positions[j]!)) <= radius2;
                if (adjacent !== (group.get(ids[i]!) === group.get(ids[j]!)))
                  throw new Error('Pulse pair geometry differs');
              }
        }
        if (stage.opcode === 'cz') cz += stage.groups.length;
        else ccz += stage.groups.length;
        trace.push({ kind: 'pulse', stageId: stage.id });
      } else if (Object.is(step.kind, 'wait')) trace.push({ kind: 'wait' });
      else throw new Error('Unknown worldline step');
      ticks = step.endTick;
    }
    if (
      next !== r.stages.length ||
      r.final.some((a) => !same(positions[ix.get(a.id)!]!, a.position))
    )
      throw new Error('Incomplete frozen program or final storage mismatch');
    clearance(positions, positions, none, 1);
    const tr = BigInt(transfers) * BigInt(r.transferLogLossUnits),
      dt = BigInt(n) * BigInt(ticks) * BigInt(r.atomTickLogLossUnits),
      gate = BigInt(cz) * BigInt(r.czLogLossUnits) + BigInt(ccz) * BigInt(r.cczLogLossUnits);
    const comparisonModelDigest = hash({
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
    });
    if (
      JSON.stringify([
        e.contextDigest,
        e.programDigest,
        e.comparisonModelDigest,
        e.trace,
        e.atoms,
        e.completedStages,
        e.transfers,
        e.cz,
        e.ccz,
        e.executionTicks,
        e.costScale,
        e.transferLogLossUnits,
        e.dephasingLogLossUnits,
        e.gateLogLossUnits,
        e.totalLogLossUnits,
        e.scope,
        e.hardwareFidelityProved,
      ]) !==
      JSON.stringify([
        hash(r),
        hash({ id: r.programId, stages: r.stages }),
        comparisonModelDigest,
        trace,
        n,
        next,
        transfers,
        cz,
        ccz,
        ticks,
        r.costScale,
        tr.toString(),
        dt.toString(),
        gate.toString(),
        (tr + dt + gate).toString(),
        'declared-complete-planar-pickup-drop-worldline-and-additive-log-loss',
        false,
      ])
    )
      throw new Error('Worldline trace, program, model, cost or scope mismatch');
    return { valid: true, error: null };
  } catch (error) {
    return { valid: false, error: error instanceof Error ? error.message : String(error) };
  }
}
