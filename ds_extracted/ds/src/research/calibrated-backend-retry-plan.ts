import { createHash } from 'node:crypto';
import {
  calibrationObservationsFromConsensus,
  fitBackendCalibrationPosterior,
  type BackendCalibrationPosteriorRequest,
} from './backend-calibration-posterior.js';
import { orderBackendRetryPortfolio } from './backend-retry-order.js';
import type { ConsensusResult } from '../core/qpu/cross-backend-consensus.js';
export interface CalibratedBackendRetryPlanRequest {
  readonly prior: BackendCalibrationPosteriorRequest['portfolio'];
  /** Full frozen soft/circuit objective identity, in addition to the hard target identity. */
  readonly expectedObjectiveDigest: string;
  readonly history: ReadonlyArray<{
    readonly artifactId: string;
    readonly report: ConsensusResult;
  }>;
  readonly maxPosteriorWork: number;
  readonly maxDpStates: number;
  readonly maxOrderingWork: number;
}
const isArray = (x: unknown): boolean => Array.isArray(x);
/** Pure matched consensus → finite calibration → robust/mean fixed portfolio
 * → exact early-stop order. No backend is contacted. */
export function planCalibratedBackendRetries(input: CalibratedBackendRetryPlanRequest) {
  const r = structuredClone(input);
  if (
    typeof r.expectedObjectiveDigest !== 'string' ||
    !/^[a-f0-9]{64}$/.test(r.expectedObjectiveDigest) ||
    !isArray(r.history) ||
    r.history.length < 1 ||
    r.history.length > 1000
  )
    throw new RangeError('Invalid matched retry calibration history');
  const ids = new Set<string>(),
    observations = [];
  for (const h of r.history) {
    if (
      typeof h.artifactId !== 'string' ||
      !h.artifactId.trim() ||
      ids.has(h.artifactId) ||
      h.report.objectiveDigest !== r.expectedObjectiveDigest ||
      h.report.hardQuality?.targetDigest !== r.prior.targetDigest
    )
      throw new RangeError('Mismatched or reused retry calibration artifact');
    ids.add(h.artifactId);
    observations.push(
      ...calibrationObservationsFromConsensus(h.report, {
        artifactId: h.artifactId,
        contextId: r.prior.contextId,
        evidenceOrigin: r.prior.evidenceOrigin,
      }),
    );
  }
  const posterior = fitBackendCalibrationPosterior({
    portfolio: r.prior,
    observations,
    maxPosteriorWork: r.maxPosteriorWork,
  });
  const plan = orderBackendRetryPortfolio({
    portfolio: posterior.portfolio,
    maxDpStates: r.maxDpStates,
    maxOrderingWork: r.maxOrderingWork,
  });
  return {
    contextDigest: createHash('sha256')
      .update(
        JSON.stringify({
          target: r.prior.targetDigest,
          objective: r.expectedObjectiveDigest,
          artifacts: [...ids],
          posterior: posterior.contextDigest,
          plan: plan.portfolio.contextDigest,
        }),
      )
      .digest('hex'),
    targetDigest: r.prior.targetDigest,
    objectiveDigest: r.expectedObjectiveDigest,
    sourceArtifactIds: [...ids],
    posterior,
    plan,
    scope: 'matched-declared-calibrated-retry-plan' as const,
    backendExecuted: false as const,
    hardwareAdvantageClaimAllowed: false as const,
  };
}
