import { createHash } from 'node:crypto';
import {
  compileNeutralAtomFixedStages,
  type NeutralAtomFixedStageCompilerRequest,
} from './neutral-atom-fixed-stage-compiler.js';
type Model = NeutralAtomFixedStageCompilerRequest['model'];
type Placements = NeutralAtomFixedStageCompilerRequest['placements'];
export interface NeutralAtomPlacementBankRequest {
  readonly bankId: string;
  readonly model: Model;
  readonly maxSearchWork: number;
  readonly maxReplayBudget: number;
  readonly candidates: ReadonlyArray<{ readonly id: string; readonly placements: Placements }>;
}
/** Freeze and exhaust an explicit placement bank. Every candidate receives
 * the same complete native program and cost model. Incomplete transports
 * have no physical cost, and the minimum is only over this finite bank. */
export function optimizeNeutralAtomPlacementBank(input: NeutralAtomPlacementBankRequest) {
  const r = structuredClone(input),
    raw: unknown = r.candidates;
  if (
    typeof r.bankId !== 'string' ||
    !r.bankId.trim() ||
    !Array.isArray(raw) ||
    raw.length < 1 ||
    raw.length > 1024 ||
    !Number.isSafeInteger(r.maxSearchWork) ||
    r.maxSearchWork < 1 ||
    r.maxSearchWork > 20000000 ||
    !Number.isSafeInteger(r.maxReplayBudget) ||
    r.maxReplayBudget < 1 ||
    r.maxReplayBudget > 20000000 ||
    !Number.isSafeInteger(r.model.maxWork) ||
    r.model.maxWork < 1 ||
    BigInt(raw.length) * BigInt(r.model.maxWork) > BigInt(r.maxReplayBudget)
  )
    throw new RangeError('Invalid bounded placement bank admission');
  const ids = new Set<string>();
  for (const c of r.candidates) {
    if (typeof c.id !== 'string' || !c.id.trim() || ids.has(c.id))
      throw new RangeError('Invalid duplicate placement candidate');
    ids.add(c.id);
  }
  const candidateReports = [];
  let work = 0,
    best: ReturnType<typeof compileNeutralAtomFixedStages> | null = null,
    bestId: string | null = null,
    bestCost: bigint | null = null;
  const ties: string[] = [];
  for (const c of r.candidates) {
    if (work >= r.maxSearchWork)
      throw new RangeError('Placement bank aggregate search work exhausted');
    const result = compileNeutralAtomFixedStages({
      model: r.model,
      placements: c.placements,
      maxSearchWork: r.maxSearchWork - work,
    });
    work += result.work;
    const cost = result.proof === null ? null : BigInt(result.proof.totalLogLossUnits);
    candidateReports.push({
      id: c.id,
      status: result.status,
      work: result.work,
      costUnits: cost?.toString() ?? null,
      ticks: result.minimumTicks,
      transfers: result.proof?.transfers ?? null,
    });
    if (cost !== null) {
      if (bestCost === null || cost < bestCost) {
        best = result;
        bestId = c.id;
        bestCost = cost;
        ties.length = 0;
        ties.push(c.id);
      } else if (cost === bestCost) ties.push(c.id);
    }
  }
  return {
    contextDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
    status:
      best === null
        ? ('no-complete-bank-candidate' as const)
        : ('minimum-over-explicit-bank-proved' as const),
    evaluated: candidateReports.length,
    candidateReports,
    bestId,
    ties,
    minimumCostUnits: bestCost?.toString() ?? null,
    selectedWorldline: best?.worldline ?? null,
    selectedProof: best?.proof ?? null,
    work,
    scope: 'frozen-finite-placement-bank-with-exact-fixed-transports' as const,
    learnedPolicyOrGlobalHardwareAdvantageProved: false as const,
  };
}
