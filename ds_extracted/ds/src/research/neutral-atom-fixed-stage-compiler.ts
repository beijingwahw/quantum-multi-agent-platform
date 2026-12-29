import { optimizeNeutralAtomAodTransport } from './neutral-atom-aod-transport-dp.js';
import {
  evaluateNeutralAtomWorldline,
  type NeutralAtomWorldlineRequest,
} from './neutral-atom-worldline-ledger.js';
type Atom = NeutralAtomWorldlineRequest['initial'][number];
type Step = NeutralAtomWorldlineRequest['steps'][number];
export interface NeutralAtomFixedStageCompilerRequest {
  readonly model: Omit<NeutralAtomWorldlineRequest, 'steps'>;
  readonly placements: ReadonlyArray<{ readonly stageId: string; readonly atoms: readonly Atom[] }>;
  readonly maxSearchWork: number;
}
const safe = (x: bigint) => {
  if (x < 0n || x > BigInt(Number.MAX_SAFE_INTEGER))
    throw new RangeError('Fixed stage compiler tick interface overflow');
  return Number(x);
};
/** Exact transport time for fixed pulse placements, direct one-move-per-atom
 * transitions and pickup/drop every stroke. This is not a global jointly
 * optimized placement/routing solution. Complete pulse and cleanup replay
 * is required before reporting a log-loss cost. */
export function compileNeutralAtomFixedStages(input: NeutralAtomFixedStageCompilerRequest) {
  const r = structuredClone(input),
    m = r.model,
    raw: unknown = r.placements;
  if (
    !Array.isArray(raw) ||
    r.placements.length !== m.stages.length ||
    !Number.isSafeInteger(r.maxSearchWork) ||
    r.maxSearchWork < 1 ||
    r.maxSearchWork > 20000000
  )
    throw new RangeError('Invalid fixed-stage placement population or search budget');
  let current = m.initial,
    elapsed = 0n,
    work = 0;
  const steps: Step[] = [],
    segments = [];
  for (let i = 0; i <= m.stages.length; i++) {
    const stage = m.stages[i],
      placement = r.placements[i];
    if (i < m.stages.length && (placement?.stageId !== stage?.id || placement === undefined))
      throw new RangeError('Fixed stage identity mismatch');
    const target = i === m.stages.length ? m.final : placement!.atoms;
    if (target.length !== current.length)
      throw new RangeError('Fixed stage atom population changed');
    const byId = new Map(target.map((x) => [x.id, x.position]));
    if (byId.size !== target.length || current.some((x) => !byId.has(x.id)))
      throw new RangeError('Fixed stage atom identity changed');
    if (work >= r.maxSearchWork) throw new RangeError('Fixed stage search work exhausted');
    const segment = optimizeNeutralAtomAodTransport({
      contextId: m.contextId + ':segment:' + i,
      coordinateUnit: m.coordinateUnit,
      tickUnit: m.tickUnit,
      minimumSeparation: m.minimumSeparation,
      maximumSpeedUnitsPerTick: m.maximumSpeedUnitsPerTick,
      strokeOverheadTicks: m.transferOverheadTicksPerStroke,
      maxWork: r.maxSearchWork - work,
      atoms: current.map((a) => ({ id: a.id, from: a.position, to: byId.get(a.id)! })),
    });
    work += segment.work;
    segments.push({
      index: i,
      stageId: stage?.id ?? null,
      status: segment.status,
      minimumTicks: segment.minimumTicks,
      transferCount: segment.transferCount,
      states: segment.states,
      work: segment.work,
    });
    if (segment.minimumTicks === null)
      return {
        status: 'infeasible-fixed-stage-transport' as const,
        failedSegment: i,
        segments,
        work,
        worldline: null,
        proof: null,
        minimumTicks: null,
        scope: 'fixed-placements-direct-move-transport-family' as const,
      };
    const base = elapsed;
    let localEnd = 0;
    for (const w of segment.witness) {
      const s = w.stroke;
      steps.push({
        kind: 'stroke',
        startTick: safe(base + BigInt(localEnd)),
        endTick: safe(base + BigInt(s.endTick)),
        moves: s.atoms.filter((a) => a.carriedByAod).map((a) => ({ id: a.id, to: a.to })),
      });
      localEnd = s.endTick;
    }
    if (BigInt(localEnd) !== BigInt(segment.minimumTicks))
      throw new Error('Fixed stage segment time mismatch');
    elapsed += BigInt(segment.minimumTicks);
    current = target;
    if (stage !== undefined) {
      const pulse = BigInt(stage.opcode === 'cz' ? m.czPulseTicks : m.cczPulseTicks);
      steps.push({
        kind: 'pulse',
        startTick: safe(elapsed),
        endTick: safe(elapsed + pulse),
        stageId: stage.id,
      });
      elapsed += pulse;
    }
  }
  const worldline: NeutralAtomWorldlineRequest = { ...m, steps };
  const proof = evaluateNeutralAtomWorldline(worldline);
  if (BigInt(proof.executionTicks) !== elapsed)
    throw new Error('Fixed stage full-worldline time mismatch');
  return {
    status: 'minimum-ticks-proved-for-fixed-placements' as const,
    failedSegment: null,
    segments,
    work,
    worldline,
    proof,
    minimumTicks: elapsed.toString(),
    scope: 'fixed-placements-direct-move-transport-family' as const,
  };
}
