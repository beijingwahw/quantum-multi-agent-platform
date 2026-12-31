import { createHash } from 'node:crypto';
import { verifyDistributedReadoutExactMultibudget } from '../../research/distributed-readout-exact-multibudget-replay.js';
import type {
  DistributedReadoutDeadlinePlanningArtifactRequest,
  compileDistributedReadoutDeadlinePlanningArtifact,
} from './distributed-readout-deadline-planning-artifact.js';
export type DistributedReadoutDeadlinePlanningArtifactReport = ReturnType<
  typeof compileDistributedReadoutDeadlinePlanningArtifact
>;
/** Independently reconstruct selected finite deadline-optimal pair ranges and
 * manually recalculate timing before verifying the artifact digest. */
export function verifyDistributedReadoutDeadlinePlanningArtifact(
  input: DistributedReadoutDeadlinePlanningArtifactRequest,
  claimed: DistributedReadoutDeadlinePlanningArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed);
  if (Object.is(r.serialTiming, undefined))
    throw new RangeError('Declared serial timing required for replay');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    v = verifyDistributedReadoutExactMultibudget(r, c.optimizationProof),
    base = c.optimizationProof.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (
    !v.certificate ||
    Object.is(base, null) ||
    !base.completeDeclaredTimeConstrainedFamilyOptimalityEstablished ||
    JSON.stringify(v) !== JSON.stringify(c.independentOptimizationReplay)
  )
    return mismatch('complete deadline-optimized finite plan differs');
  let time = 0,
    pairs = 0;
  const rows = base.batches.map((b, i) => {
    const start = time,
      first = pairs,
      ticks =
        b.queries === 0
          ? b.transmittedQubits * r.serialTiming.directQubitTicks
          : b.queries * r.serialTiming.controlledCallTicks +
            b.classicalReplyBits * r.serialTiming.classicalReplyBitTicks;
    time += ticks;
    pairs += b.pairs;
    return {
      index: i,
      pairStart: first,
      pairEndExclusive: pairs,
      startTick: start,
      endTick: time,
      method: b.queries === 0 ? ('one-way-direct' as const) : ('feedback-clock' as const),
      controlledCalls: b.queries,
      transmittedQubits: b.transmittedQubits,
      classicalReplyBits: b.classicalReplyBits,
    };
  });
  const digest = createHash('sha256')
    .update(JSON.stringify([r, v.certificate, rows]))
    .digest('hex');
  if (
    !Number.isSafeInteger(time) ||
    pairs !== r.pairs ||
    time !== v.certificate.totalDeclaredTicks ||
    time > r.serialTiming.maximumDeadlineTicks ||
    JSON.stringify([
      p.status,
      p.scope,
      c.rows,
      c.artifactDigest,
      c.totalDeclaredTicks,
      c.worstCaseVarianceUpper,
      c.meetsDeclaredFailureTarget,
      c.completeDeclaredSerialDeadlineOptimalityEstablished,
      c.hardwareExecuted,
    ]) !==
      JSON.stringify([
        'compiled-verified-distributed-readout-deadline-plan',
        'verified-distributed-readout-complete-declared-serial-deadline-plan',
        rows,
        digest,
        time,
        v.certificate.worstCaseVarianceUpper,
        base.meetsDeclaredFailureTarget,
        true,
        false,
      ])
  )
    return mismatch('complete deadline plan timing, digest or scope differs');
  return {
    status: 'verified-distributed-readout-deadline-plan' as const,
    certificate: {
      artifactDigest: digest,
      totalDeclaredTicks: time,
      worstCaseVarianceUpper: v.certificate.worstCaseVarianceUpper,
      hardwareExecuted: false as const,
    },
  };
}
