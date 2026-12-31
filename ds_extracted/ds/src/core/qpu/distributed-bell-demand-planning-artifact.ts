import { createHash } from 'node:crypto';
import {
  certifyDistributedBellDemandOutcomeGate,
  type DistributedBellDemandOutcomeGateRequest,
} from '../../research/distributed-bell-demand-outcome-gate.js';
import { verifyDistributedBellDemandOutcomeGate } from '../../research/distributed-bell-demand-outcome-gate-replay.js';
export interface DistributedBellDemandPlanningArtifactRequest {
  readonly model: DistributedBellDemandOutcomeGateRequest;
  readonly maximumCompletionTicks: number;
  readonly maximumTotalEntanglementWaitTicks: number;
  readonly maximumTotalCommunicationQueueWaitTicks: number;
  readonly maximumMemoryAllocationPerNode: number;
}
/** Bind causal gate timing, exactly matched conditional Bell fidelity,
 * and declared staged buffering resource allocation to a planning-only
 * admission. No quantum hardware or real network is invoked. */
export function compileDistributedBellDemandPlanningArtifact(
  input: DistributedBellDemandPlanningArtifactRequest,
) {
  const r = structuredClone(input),
    scope = 'verified-declared-distributed-Bell-demand-planning' as const;
  if (
    [
      r.maximumCompletionTicks,
      r.maximumTotalEntanglementWaitTicks,
      r.maximumTotalCommunicationQueueWaitTicks,
      r.maximumMemoryAllocationPerNode,
    ].some((x) => !Number.isSafeInteger(x) || x < 0)
  )
    throw new RangeError('Invalid distributed Bell planning cap');
  const proof = certifyDistributedBellDemandOutcomeGate(r.model),
    replay = verifyDistributedBellDemandOutcomeGate(r.model, proof);
  if (
    !proof.certificate ||
    !replay.certificate ||
    Object.is(proof.certificate.independentTimingReplay.certificate, null)
  )
    return {
      status: 'distributed-Bell-planning-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const timing = proof.certificate.independentTimingReplay.certificate,
    memoryAllocationPerNode = r.model.channelTraces.reduce(
      (s, x) => s + x.trace.replay.lanes * (1 + x.trace.replay.backgroundSlots),
      0,
    );
  const metrics = {
      makespanTicks: timing.makespanTicks,
      totalEntanglementWaitTicks: timing.totalEntanglementWaitTicks,
      totalCommunicationQueueWaitTicks: timing.totalCommunicationQueueWaitTicks,
      memoryAllocationPerNode,
      allConsumedPairsMeetThreshold: replay.certificate.allConsumedPairsMeetThreshold,
    },
    rejections = [];
  if (metrics.makespanTicks > r.maximumCompletionTicks) rejections.push('completion-deadline');
  if (metrics.totalEntanglementWaitTicks > r.maximumTotalEntanglementWaitTicks)
    rejections.push('entanglement-wait-cap');
  if (metrics.totalCommunicationQueueWaitTicks > r.maximumTotalCommunicationQueueWaitTicks)
    rejections.push('communication-queue-cap');
  if (metrics.memoryAllocationPerNode > r.maximumMemoryAllocationPerNode)
    rejections.push('declared-memory-allocation-cap');
  if (!metrics.allConsumedPairsMeetThreshold)
    rejections.push('modeled-consumed-fidelity-threshold');
  const admitted = rejections.length === 0,
    artifactDigest = createHash('sha256')
      .update(JSON.stringify([r, metrics, rejections, replay.certificate]))
      .digest('hex');
  return {
    status: 'compiled-verified-distributed-Bell-demand-planning-artifact' as const,
    scope,
    certificate: {
      admitted,
      metrics,
      rejections,
      artifactDigest,
      outcomeProof: proof,
      independentOutcomeReplay: replay,
      physicalNetworkExecutionEstablished: false as const,
      hardwareExecuted: false as const,
    },
  };
}
