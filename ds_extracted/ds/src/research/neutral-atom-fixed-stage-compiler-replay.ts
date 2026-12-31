import type {
  NeutralAtomFixedStageCompilerRequest,
  compileNeutralAtomFixedStages,
} from './neutral-atom-fixed-stage-compiler.js';
import type { NeutralAtomWorldlineRequest } from './neutral-atom-worldline-ledger.js';
import { verifyNeutralAtomWorldlineLedger } from './neutral-atom-worldline-ledger-replay.js';
import { verifyNeutralAtomAodTransport } from './neutral-atom-aod-transport-dp-replay.js';
const isArray = (value: unknown): boolean => Array.isArray(value);
type Evidence = ReturnType<typeof compileNeutralAtomFixedStages>;
export interface NeutralAtomFixedStageCompilationReplayReport {
  readonly valid: boolean;
  readonly status:
    'verified' | 'proof-mismatch' | 'independent-work-exhausted' | 'producer-evidence-withheld';
  readonly error: string | null;
  readonly independentWork: number;
}
/** Bind the opt-in actual per-segment proof population, independently
 * verify each scoped transport optimum, reconstruct exact pulse placement
 * and complete worldline, and apply an independent aggregate work cap. */
export function verifyNeutralAtomFixedStageCompilation(
  r: NeutralAtomFixedStageCompilerRequest,
  e: Evidence,
  maxIndependentWork: number,
): NeutralAtomFixedStageCompilationReplayReport {
  let independentWork = 0;
  const budget = 'Independent fixed-stage work exhausted';
  try {
    if (
      !Number.isSafeInteger(maxIndependentWork) ||
      maxIndependentWork < 1 ||
      maxIndependentWork > 20000000 ||
      !Number.isSafeInteger(r.maxSearchWork) ||
      r.maxSearchWork < 1 ||
      r.maxSearchWork > 20000000 ||
      r.placements.length !== r.model.stages.length
    )
      throw new Error('Invalid fixed-stage replay bounds');
    if (!e.segmentEvidence || r.includeSegmentEvidence !== true)
      return {
        valid: false,
        status: 'producer-evidence-withheld',
        error: 'Opt-in raw segment evidence required',
        independentWork,
      };
    const m = r.model,
      full = m.stages.length + 1;
    if (
      r.stageReadiness !== undefined &&
      (!isArray(r.stageReadiness) ||
        r.stageReadiness.length !== m.stages.length ||
        r.stageReadiness.some(
          (x, i) =>
            x.stageId !== m.stages[i]!.id ||
            !Number.isSafeInteger(x.transportNotBeforeTick) ||
            x.transportNotBeforeTick < 0,
        ))
    )
      throw new Error('Invalid independent complete readiness population');
    if (e.segmentEvidence.length < 1 || e.segmentEvidence.length > full)
      throw new Error('Invalid fixed-stage evidence population');
    let current = m.initial,
      elapsed = 0n,
      work = 0,
      failed: number | null = null;
    const steps: Array<NeutralAtomWorldlineRequest['steps'][number]> = [];
    const summaries: Evidence['segments'] = [];
    const safe = (x: bigint) => {
      if (x < 0n || x > BigInt(Number.MAX_SAFE_INTEGER))
        throw new Error('Independent fixed-stage tick overflow');
      return Number(x);
    };
    for (let i = 0; i < e.segmentEvidence.length; i++) {
      const stage = m.stages[i],
        placement = r.placements[i],
        p = e.segmentEvidence[i]!;
      if (i < m.stages.length && placement?.stageId !== stage?.id)
        throw new Error('Fixed stage identity mismatch');
      const release =
        stage === undefined ? 0n : BigInt(r.stageReadiness?.[i]?.transportNotBeforeTick ?? 0);
      if (elapsed < release) {
        steps.push({ kind: 'wait', startTick: safe(elapsed), endTick: safe(release) });
        elapsed = release;
      }
      const target = i === m.stages.length ? m.final : placement!.atoms;
      const byId = new Map(target.map((a) => [a.id, a.position]));
      if (
        target.length !== current.length ||
        byId.size !== target.length ||
        current.some((a) => !byId.has(a.id)) ||
        work >= r.maxSearchWork
      )
        throw new Error('Fixed stage atom population, identity or primary work mismatch');
      if (independentWork >= maxIndependentWork) throw new Error(budget);
      const v = verifyNeutralAtomAodTransport(
        {
          contextId: m.contextId + ':segment:' + i,
          coordinateUnit: m.coordinateUnit,
          tickUnit: m.tickUnit,
          minimumSeparation: m.minimumSeparation,
          maximumSpeedUnitsPerTick: m.maximumSpeedUnitsPerTick,
          requirePickupIntersectionClosure: m.requirePickupIntersectionClosure,
          strokeOverheadTicks: m.transferOverheadTicksPerStroke,
          maxWork: r.maxSearchWork - work,
          atoms: current.map((a) => ({ id: a.id, from: a.position, to: byId.get(a.id)! })),
        },
        p,
        maxIndependentWork - independentWork,
      );
      independentWork += v.independentWork;
      if (!v.valid) {
        if (v.status === 'independent-work-exhausted') throw new Error(budget);
        throw new Error(v.error ?? 'Exact segment replay failed');
      }
      work += p.work;
      summaries.push({
        index: i,
        stageId: stage?.id ?? null,
        status: p.status,
        minimumTicks: p.minimumTicks,
        transferCount: p.transferCount,
        states: p.states,
        work: p.work,
      });
      if (p.minimumTicks === null) {
        failed = i;
        break;
      }
      let last = 0;
      for (const w of p.witness) {
        steps.push({
          kind: 'stroke',
          startTick: safe(elapsed + BigInt(last)),
          endTick: safe(elapsed + BigInt(w.stroke.endTick)),
          moves: w.stroke.atoms.filter((a) => a.carriedByAod).map((a) => ({ id: a.id, to: a.to })),
        });
        last = w.stroke.endTick;
      }
      if (BigInt(last) !== BigInt(p.minimumTicks))
        throw new Error('Fixed segment witness elapsed time differs');
      elapsed += BigInt(p.minimumTicks);
      current = target;
      if (stage) {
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
    if (
      e.segmentEvidence.length !== (failed === null ? full : failed + 1) ||
      JSON.stringify(e.segments) !== JSON.stringify(summaries) ||
      e.work !== work ||
      e.failedSegment !== failed ||
      !Object.is(e.scope, 'fixed-placements-direct-move-transport-family')
    )
      throw new Error('Fixed-stage total work, segment population or scope mismatch');
    if (failed !== null) {
      if (
        e.status !== 'infeasible-fixed-stage-transport' ||
        !Object.is(e.minimumTicks, null) ||
        !Object.is(e.worldline, null) ||
        !Object.is(e.proof, null)
      )
        throw new Error('Forged complete fixed-stage claim after infeasible segment');
    } else {
      const worldline = { ...m, steps },
        n = m.initial.length,
        ledgerWork = (steps.length + 2) * (n * n + n + 1);
      if (independentWork + ledgerWork > maxIndependentWork) throw new Error(budget);
      independentWork += ledgerWork;
      if (
        e.status !== 'minimum-ticks-proved-for-fixed-placements' ||
        e.minimumTicks !== String(elapsed) ||
        Object.is(e.proof, null) ||
        Object.is(e.proof, undefined) ||
        JSON.stringify(e.worldline) !== JSON.stringify(worldline)
      )
        throw new Error('Fixed-stage complete worldline mismatch');
      const ledger = verifyNeutralAtomWorldlineLedger(worldline, e.proof);
      if (!ledger.valid) throw new Error(ledger.error ?? 'Fixed-stage worldline replay failed');
    }
    return { valid: true, status: 'verified', error: null, independentWork };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      valid: false,
      status: message === budget ? 'independent-work-exhausted' : 'proof-mismatch',
      error: message,
      independentWork,
    };
  }
}
