import { createHash } from 'node:crypto';
import {
  compareSubspaceMatchedOrderAngleGrid,
  type SubspaceMatchedOrderAngleGridRequest,
} from './subspace-matched-order-angle-grid.js';
import { sampleExactNumericalBornProfile } from './exact-numerical-born-profile.js';
import { DecoderDrawBudget } from './frozen-categorical-draws.js';
export interface SubspaceAngleGridHeldoutShotsRequest extends SubspaceMatchedOrderAngleGridRequest {
  readonly heldoutShotsPerOrder: number;
  readonly baselineHeldoutSeed: number;
  readonly selectedHeldoutSeed: number;
  readonly maxHeldoutRandomWords: number;
}
/** Numerical training uses complete fixed menus; after choices are frozen,
 * draw a distinct fixed-count heldout population from each chosen circuit.
 * No shot is used to choose or re-tune angles. */
export function simulateSubspaceAngleGridHeldoutShots(input: SubspaceAngleGridHeldoutShotsRequest) {
  const r = structuredClone(input),
    safe = (v: number, lo: number, hi: number) => Number.isSafeInteger(v) && v >= lo && v <= hi;
  if (
    !safe(r.heldoutShotsPerOrder, 1, 2048) ||
    !safe(r.baselineHeldoutSeed, 0, 0xffffffff) ||
    !safe(r.selectedHeldoutSeed, 0, 0xffffffff) ||
    r.baselineHeldoutSeed === r.selectedHeldoutSeed ||
    !safe(r.maxHeldoutRandomWords, 1, 10000000)
  )
    throw new RangeError('Invalid bounded heldout order shot population');
  const trained = compareSubspaceMatchedOrderAngleGrid(r),
    scope =
      'matched-finite-numerical-angle-training-then-frozen-heldout-simulated-born-shots-not-hardware' as const;
  if (trained.evidence === null)
    return { status: 'training-withheld' as const, scope, evidence: null };
  const b = trained.evidence.baseline.selected,
    s = trained.evidence.selected.selected;
  if (b.simulation.probabilities.length * r.heldoutShotsPerOrder > 2000000)
    throw new RangeError('Heldout simulation population exceeds declared work bound');
  const trainingDigest = createHash('sha256')
    .update(JSON.stringify([trained.evidence.modelDigest, b.id, b.layers, s.id, s.layers]))
    .digest('hex');
  const digest = createHash('sha256').update(trainingDigest);
  try {
    const { randomWords: baseWords, ...baseline } = sampleExactNumericalBornProfile(
      b.simulation,
      'baseline-heldout',
      r.baselineHeldoutSeed,
      r.heldoutShotsPerOrder,
      r.maxHeldoutRandomWords,
      digest,
    );
    if (baseWords === r.maxHeldoutRandomWords) throw new DecoderDrawBudget();
    const { randomWords: selectedWords, ...selected } = sampleExactNumericalBornProfile(
      s.simulation,
      'selected-heldout',
      r.selectedHeldoutSeed,
      r.heldoutShotsPerOrder,
      r.maxHeldoutRandomWords - baseWords,
      digest,
    );
    return {
      status: 'complete-frozen-heldout-simulated-shots' as const,
      scope,
      evidence: {
        modelDigest: trained.evidence.modelDigest,
        trainingDigest,
        trainingEvaluationsPerOrder: trained.evidence.baseline.evaluations,
        baselineAngleCandidate: b.id,
        selectedAngleCandidate: s.id,
        baseline,
        selected,
        heldoutRecordDigest: digest.digest('hex'),
        randomWords: baseWords + selectedWords,
        quantumAdvantageClaimAllowed: false as const,
      },
    };
  } catch (e) {
    if (e instanceof DecoderDrawBudget)
      return { status: 'heldout-sampling-budget-exhausted' as const, scope, evidence: null };
    throw e;
  }
}
