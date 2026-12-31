import { createHash } from 'node:crypto';
import type {
  NeutralAtomPlacementBankRequest,
  optimizeNeutralAtomPlacementBank,
} from './neutral-atom-placement-bank.js';
import { verifyNeutralAtomFixedStageCompilation } from './neutral-atom-fixed-stage-compiler-replay.js';
type Evidence = ReturnType<typeof optimizeNeutralAtomPlacementBank>;
export interface NeutralAtomPlacementBankReplayReport {
  readonly valid: boolean;
  readonly status:
    'verified' | 'proof-mismatch' | 'independent-work-exhausted' | 'producer-evidence-withheld';
  readonly error: string | null;
  readonly independentWork: number;
}
/** Verify each original finite-bank candidate's scoped fixed-stage compiler
 * evidence under separate aggregate replay budget. Reconstruct the exact
 * matched cost ranking, ties, original worldline selection and source hash. */
export function verifyNeutralAtomPlacementBank(
  r: NeutralAtomPlacementBankRequest,
  e: Evidence,
  maxIndependentWork: number,
): NeutralAtomPlacementBankReplayReport {
  let independentWork = 0;
  const exhaust = 'Independent placement bank work exhausted';
  try {
    const positive = (x: number) => Number.isSafeInteger(x) && x > 0 && x <= 20000000;
    if (
      !positive(maxIndependentWork) ||
      !positive(r.maxSearchWork) ||
      !positive(r.maxReplayBudget) ||
      !positive(r.model.maxWork) ||
      typeof r.bankId !== 'string' ||
      !r.bankId.trim() ||
      r.candidates.length < 1 ||
      r.candidates.length > 1024 ||
      BigInt(r.candidates.length) * BigInt(r.model.maxWork) > BigInt(r.maxReplayBudget)
    )
      throw new Error('Invalid finite placement bank bounds');
    if (!e.candidateEvidence || r.includeCandidateEvidence !== true)
      return {
        valid: false,
        status: 'producer-evidence-withheld',
        error: 'Opt-in raw placement candidate evidence required',
        independentWork,
      };
    if (
      e.candidateEvidence.length !== r.candidates.length ||
      new Set(r.candidates.map((c) => c.id)).size !== r.candidates.length ||
      r.candidates.some((c) => typeof c.id !== 'string' || !c.id.trim())
    )
      throw new Error('Invalid original candidate population');
    let work = 0,
      bestCost: bigint | null = null,
      bestIndex = -1;
    const rows: Evidence['candidateReports'] = [],
      ties: string[] = [];
    for (let i = 0; i < r.candidates.length; i++) {
      const candidate = r.candidates[i]!,
        actual = e.candidateEvidence[i]!;
      if (actual.id !== candidate.id || work >= r.maxSearchWork)
        throw new Error('Original candidate identity or aggregate search cap differs');
      if (independentWork >= maxIndependentWork) throw new Error(exhaust);
      const v = verifyNeutralAtomFixedStageCompilation(
        {
          model: r.model,
          placements: candidate.placements,
          maxSearchWork: r.maxSearchWork - work,
          includeSegmentEvidence: true,
        },
        actual.result,
        maxIndependentWork - independentWork,
      );
      independentWork += v.independentWork;
      if (!v.valid) {
        if (v.status === 'independent-work-exhausted') throw new Error(exhaust);
        throw new Error(v.error ?? 'Candidate fixed-stage evidence rejected');
      }
      const result = actual.result,
        cost = result.proof === null ? null : BigInt(result.proof.totalLogLossUnits);
      work += result.work;
      rows.push({
        id: candidate.id,
        status: result.status,
        work: result.work,
        costUnits: cost === null ? null : String(cost),
        ticks: result.minimumTicks,
        transfers: result.proof?.transfers ?? null,
      });
      if (cost !== null) {
        if (bestCost === null || cost < bestCost) {
          bestCost = cost;
          bestIndex = i;
          ties.length = 0;
          ties.push(candidate.id);
        } else if (cost === bestCost) ties.push(candidate.id);
      }
    }
    const best = bestIndex < 0 ? null : e.candidateEvidence[bestIndex]!;
    if (
      e.contextDigest !== createHash('sha256').update(JSON.stringify(r)).digest('hex') ||
      e.status !== (best ? 'minimum-over-explicit-bank-proved' : 'no-complete-bank-candidate') ||
      e.evaluated !== r.candidates.length ||
      e.work !== work ||
      JSON.stringify(e.candidateReports) !== JSON.stringify(rows) ||
      e.bestId !== (best?.id ?? null) ||
      JSON.stringify(e.ties) !== JSON.stringify(ties) ||
      e.minimumCostUnits !== (bestCost === null ? null : String(bestCost)) ||
      JSON.stringify(e.selectedWorldline) !== JSON.stringify(best?.result.worldline ?? null) ||
      JSON.stringify(e.selectedProof) !== JSON.stringify(best?.result.proof ?? null) ||
      !Object.is(e.scope, 'frozen-finite-placement-bank-with-exact-fixed-transports') ||
      !Object.is(e.learnedPolicyOrGlobalHardwareAdvantageProved, false)
    )
      throw new Error('Original finite placement bank ranking, cost, witness or scope differs');
    return { valid: true, status: 'verified', error: null, independentWork };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      valid: false,
      status: message === exhaust ? 'independent-work-exhausted' : 'proof-mismatch',
      error: message,
      independentWork,
    };
  }
}
