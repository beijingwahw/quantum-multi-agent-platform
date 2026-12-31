import { createHash } from 'node:crypto';
import {
  optimizeDistributedReadoutExactMultibudget,
  type DistributedReadoutExactMultibudgetRequest,
} from '../../research/distributed-readout-exact-multibudget.js';
import { verifyDistributedReadoutExactMultibudget } from '../../research/distributed-readout-exact-multibudget-replay.js';
export type DistributedReadoutDeadlinePlanningArtifactRequest =
  DistributedReadoutExactMultibudgetRequest & {
    readonly serialTiming: NonNullable<DistributedReadoutExactMultibudgetRequest['serialTiming']>;
  };
/** Materialize a complete declared serial deadline-constrained finite optimum,
 * including contiguous pair ranges and verified declared batch durations. */
export function compileDistributedReadoutDeadlinePlanningArtifact(
  input: DistributedReadoutDeadlinePlanningArtifactRequest,
) {
  const r = structuredClone(input),
    scope = 'verified-distributed-readout-complete-declared-serial-deadline-plan' as const;
  if (Object.is(r.serialTiming, undefined))
    throw new RangeError('Declared serial timing is required');
  const proof = optimizeDistributedReadoutExactMultibudget(r),
    replay = verifyDistributedReadoutExactMultibudget(r, proof);
  if (
    !proof.certificate ||
    !replay.certificate ||
    !proof.certificate.completeDeclaredTimeConstrainedFamilyOptimalityEstablished
  )
    return {
      status: 'distributed-readout-deadline-core-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const c = proof.certificate,
    rows = [];
  let cursor = 0,
    pairs = 0;
  for (const [i, b] of c.batches.entries()) {
    const start = cursor,
      first = pairs;
    cursor += b.declaredTicks;
    pairs += b.pairs;
    rows.push({
      index: i,
      pairStart: first,
      pairEndExclusive: pairs,
      startTick: start,
      endTick: cursor,
      method: b.queries === 0 ? ('one-way-direct' as const) : ('feedback-clock' as const),
      controlledCalls: b.queries,
      transmittedQubits: b.transmittedQubits,
      classicalReplyBits: b.classicalReplyBits,
    });
  }
  if (
    !Number.isSafeInteger(cursor) ||
    cursor !== replay.certificate.totalDeclaredTicks ||
    pairs !== r.pairs ||
    cursor > r.serialTiming.maximumDeadlineTicks
  )
    throw new Error('Complete deadline plan timing invariant');
  const digest = createHash('sha256')
    .update(JSON.stringify([r, replay.certificate, rows]))
    .digest('hex');
  return {
    status: 'compiled-verified-distributed-readout-deadline-plan' as const,
    scope,
    certificate: {
      artifactDigest: digest,
      optimizationProof: proof,
      independentOptimizationReplay: replay,
      rows,
      totalDeclaredTicks: cursor,
      worstCaseVarianceUpper: replay.certificate.worstCaseVarianceUpper,
      meetsDeclaredFailureTarget: c.meetsDeclaredFailureTarget,
      completeDeclaredSerialDeadlineOptimalityEstablished: true as const,
      hardwareExecuted: false as const,
    },
  };
}
