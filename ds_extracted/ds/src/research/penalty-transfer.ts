/** Diagnostics for penalty transfer: log training/deployment λ and find feasibility peaks. */
export interface PenaltyTransferObservation {
  readonly deploymentLambda: number;
  readonly trainingLambda: number;
  readonly angleNorm: number;
  readonly feasibility: number;
  readonly objectiveLoss: number;
}
export interface PenaltyTransferSummary {
  readonly peakLambda: number | null;
  readonly peakFeasibility: number;
  readonly mismatchAtPeak: number | null;
  readonly observations: readonly PenaltyTransferObservation[];
}
export function summarizePenaltyTransfer(
  observations: readonly PenaltyTransferObservation[],
): PenaltyTransferSummary {
  const valid = observations.filter(
    (o) =>
      Number.isFinite(o.deploymentLambda) &&
      o.deploymentLambda >= 0 &&
      Number.isFinite(o.trainingLambda) &&
      o.trainingLambda >= 0 &&
      Number.isFinite(o.angleNorm) &&
      o.angleNorm >= 0 &&
      Number.isFinite(o.feasibility) &&
      o.feasibility >= 0 &&
      o.feasibility <= 1 &&
      Number.isFinite(o.objectiveLoss) &&
      o.objectiveLoss >= 0,
  );
  if (!valid.length)
    return { peakLambda: null, peakFeasibility: 0, mismatchAtPeak: null, observations: [] };
  const peak = valid.reduce((a, b) => (b.feasibility > a.feasibility ? b : a));
  return {
    peakLambda: peak.deploymentLambda,
    peakFeasibility: peak.feasibility,
    mismatchAtPeak: Math.abs(peak.deploymentLambda - peak.trainingLambda),
    observations: valid,
  };
}
