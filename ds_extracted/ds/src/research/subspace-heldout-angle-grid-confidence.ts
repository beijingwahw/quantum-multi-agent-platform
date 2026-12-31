import {
  simulateSubspaceAngleGridHeldoutShots,
  type SubspaceAngleGridHeldoutShotsRequest,
} from './subspace-angle-grid-heldout-shots.js';
import {
  certifyExactTwoSimulationRateConfidence,
  type ExactTwoSimulationRateConfidenceRequest,
} from './exact-two-simulation-rate-confidence.js';
export interface SubspaceHeldoutAngleGridConfidenceRequest extends Omit<
  ExactTwoSimulationRateConfidenceRequest,
  'baseline' | 'selected'
> {
  readonly heldout: SubspaceAngleGridHeldoutShotsRequest;
}
/** Exact family confidence uses only the complete heldout shot populations
 * drawn after freezing the matched finite numerical training choices. */
export function certifySubspaceHeldoutAngleGridConfidence(
  input: SubspaceHeldoutAngleGridConfidenceRequest,
) {
  const r = structuredClone(input),
    scope =
      'conditional-simultaneous-heldout-numerical-born-weight-rate-difference-after-frozen-training' as const;
  const heldout = simulateSubspaceAngleGridHeldoutShots(r.heldout);
  if (heldout.evidence === null)
    return { status: 'heldout-population-withheld' as const, scope, certificate: null };
  const e = certifyExactTwoSimulationRateConfidence({
    ...r,
    baseline: heldout.evidence.baseline,
    selected: heldout.evidence.selected,
  });
  if (e.certificate === null) return { status: e.status, scope, certificate: null };
  return {
    status: 'certified-conditional-heldout-confidence' as const,
    scope,
    certificate: {
      modelDigest: heldout.evidence.modelDigest,
      trainingDigest: heldout.evidence.trainingDigest,
      heldoutRecordDigest: heldout.evidence.heldoutRecordDigest,
      trainingEvaluationsPerOrder: heldout.evidence.trainingEvaluationsPerOrder,
      baselineAngleCandidate: heldout.evidence.baselineAngleCandidate,
      selectedAngleCandidate: heldout.evidence.selectedAngleCandidate,
      ...e.certificate,
    },
  };
}
