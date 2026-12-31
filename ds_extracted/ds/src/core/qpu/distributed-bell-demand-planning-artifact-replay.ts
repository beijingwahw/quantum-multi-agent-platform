import { createHash } from 'node:crypto';
import { verifyDistributedBellDemandOutcomeGate } from '../../research/distributed-bell-demand-outcome-gate-replay.js';
import type {
  DistributedBellDemandPlanningArtifactRequest,
  compileDistributedBellDemandPlanningArtifact,
} from './distributed-bell-demand-planning-artifact.js';
export type DistributedBellDemandPlanningArtifactReport = ReturnType<
  typeof compileDistributedBellDemandPlanningArtifact
>;
/** Independent cap decision and request-bound digest replay. Count
 * logical buffering memory slots directly from each declared channel. */
export function verifyDistributedBellDemandPlanningArtifact(
  input: DistributedBellDemandPlanningArtifactRequest,
  claimed: DistributedBellDemandPlanningArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed);
  if (
    [
      r.maximumCompletionTicks,
      r.maximumTotalEntanglementWaitTicks,
      r.maximumTotalCommunicationQueueWaitTicks,
      r.maximumMemoryAllocationPerNode,
    ].some((x) => !Number.isSafeInteger(x) || x < 0)
  )
    throw new RangeError('Invalid distributed Bell planning replay cap');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    v = verifyDistributedBellDemandOutcomeGate(r.model, c.outcomeProof);
  if (!v.certificate || Object.is(c.outcomeProof.certificate, null))
    return mismatch('causal outcome verification withheld');
  const t = c.outcomeProof.certificate.timingProof.certificate;
  if (Object.is(t, null)) return mismatch('causal timing proof withheld');
  let memoryAllocationPerNode = 0;
  for (const x of r.model.channelTraces) {
    const { lanes, backgroundSlots } = x.trace.replay;
    memoryAllocationPerNode += lanes + lanes * backgroundSlots;
  }
  const metrics = {
    makespanTicks: t.makespanTicks,
    totalEntanglementWaitTicks: t.totalEntanglementWaitTicks,
    totalCommunicationQueueWaitTicks: t.totalCommunicationQueueWaitTicks,
    memoryAllocationPerNode,
    allConsumedPairsMeetThreshold: v.certificate.allConsumedPairsMeetThreshold,
  };
  const rejections = [
    [metrics.makespanTicks > r.maximumCompletionTicks, 'completion-deadline'],
    [
      metrics.totalEntanglementWaitTicks > r.maximumTotalEntanglementWaitTicks,
      'entanglement-wait-cap',
    ],
    [
      metrics.totalCommunicationQueueWaitTicks > r.maximumTotalCommunicationQueueWaitTicks,
      'communication-queue-cap',
    ],
    [
      metrics.memoryAllocationPerNode > r.maximumMemoryAllocationPerNode,
      'declared-memory-allocation-cap',
    ],
    [!metrics.allConsumedPairsMeetThreshold, 'modeled-consumed-fidelity-threshold'],
  ] as const;
  const failures = rejections.filter((x) => x[0]).map((x) => x[1]),
    admitted = failures.length === 0,
    artifactDigest = createHash('sha256')
      .update(JSON.stringify([r, metrics, failures, v.certificate]))
      .digest('hex');
  if (
    !Object.is(p.status, 'compiled-verified-distributed-Bell-demand-planning-artifact') ||
    !Object.is(p.scope, 'verified-declared-distributed-Bell-demand-planning') ||
    JSON.stringify([
      c.admitted,
      c.metrics,
      c.rejections,
      c.artifactDigest,
      c.independentOutcomeReplay,
      c.physicalNetworkExecutionEstablished,
      c.hardwareExecuted,
    ]) !== JSON.stringify([admitted, metrics, failures, artifactDigest, v, false, false])
  )
    return mismatch('planning admission or evidence digest differs');
  return {
    status: 'verified-distributed-Bell-demand-planning-artifact' as const,
    certificate: {
      admitted,
      metrics,
      rejections: failures,
      artifactDigest,
      hardwareExecuted: false as const,
    },
  };
}
