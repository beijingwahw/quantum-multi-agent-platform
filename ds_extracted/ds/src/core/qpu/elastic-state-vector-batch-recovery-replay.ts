import { createHash } from 'node:crypto';
import { verifyElasticStateVectorBatchPlan } from './elastic-state-vector-batch-plan-replay.js';
import { verifyCircuitBatchRecovery } from '../../research/circuit-batch-recovery-replay.js';
import type {
  compileElasticStateVectorBatchRecovery,
  ElasticStateVectorBatchRecoveryRequest,
} from './elastic-state-vector-batch-recovery.js';
export type ElasticStateVectorBatchRecoveryReport = ReturnType<
  typeof compileElasticStateVectorBatchRecovery
>;
/** Independent core replay of original batch plan, durable recovery prefix
 * and revised suffix allocation. Reconstruct the remaining deadline and
 * reject stale/reintroduced circuit identities or a false execution claim. */
export function verifyElasticStateVectorBatchRecovery(
  input: ElasticStateVectorBatchRecoveryRequest,
  claimed: ElasticStateVectorBatchRecoveryReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (
    !Number.isSafeInteger(r.elapsedTicks) ||
    r.elapsedTicks < 0 ||
    r.elapsedTicks > r.original.deadlineTicks
  )
    throw new RangeError('Invalid recovery elapsed ticks');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  if (
    r.original.circuits.length !== r.recovery.manifest.length ||
    r.original.circuits.some((x, i) => x.id !== r.recovery.manifest[i]!.circuitId)
  )
    return mismatch('original plan circuit manifest differs');
  const c = p.certificate,
    old = verifyElasticStateVectorBatchPlan(r.original, r.originalPlan),
    recovery = verifyCircuitBatchRecovery(r.recovery, c.recovery);
  if (!old.certificate || !recovery.certificate)
    return { status: 'original-or-checkpoint-replay-withheld' as const, certificate: null };
  const skip = recovery.certificate.skipCompletedCircuits,
    remaining = r.original.deadlineTicks - r.elapsedTicks,
    rec = c.recovery.certificate;
  if (Object.is(rec, null)) return mismatch('recovery prefix proof absent');
  if (
    c.remainingDeadlineTicks !== remaining ||
    c.skipCompletedCircuits !== skip ||
    !Object.is(c.simulationResumed, false)
  )
    return mismatch('recovery deadline/prefix/execution identity mismatch');
  if (skip === r.original.circuits.length) {
    const digest = createHash('sha256')
      .update(JSON.stringify([old.certificate.artifactDigest, rec.nextCheckpoint, remaining]))
      .digest('hex');
    if (c.suffixPlan !== null || c.artifactDigest !== digest)
      return mismatch('completed batch must have no rerun suffix');
    return {
      status: 'verified-elastic-batch-already-complete' as const,
      certificate: {
        artifactDigest: digest,
        skipCompletedCircuits: skip,
        simulationResumed: false as const,
      },
    };
  }
  if (remaining === 0 || c.suffixPlan === null)
    return mismatch('missing or expired recovery suffix');
  const req = {
      ...r.original,
      initialNodes: r.recovery.recoveryAllocationNodes,
      deadlineTicks: remaining,
      initialBoundary: { stateDestroyed: true, resultsPersisted: true },
      circuits: r.original.circuits.slice(skip),
    },
    suffix = verifyElasticStateVectorBatchPlan(req, c.suffixPlan);
  if (!suffix.certificate)
    return { status: 'recovery-suffix-replay-withheld' as const, certificate: null };
  const digest = createHash('sha256')
    .update(
      JSON.stringify([
        old.certificate.artifactDigest,
        rec.nextCheckpoint,
        remaining,
        suffix.certificate.artifactDigest,
      ]),
    )
    .digest('hex');
  if (
    c.artifactDigest !== digest ||
    suffix.certificate.selected.steps.some((x) =>
      r.original.circuits.slice(0, skip).some((y) => x.circuitId === y.id),
    )
  )
    return mismatch('recovery artifact or already-completed circuit mismatch');
  return {
    status: 'verified-elastic-batch-recovery-suffix-artifact' as const,
    certificate: {
      artifactDigest: digest,
      skipCompletedCircuits: skip,
      remainingDeadlineTicks: remaining,
      selectedSuffix: suffix.certificate.selected,
      simulationResumed: false as const,
    },
  };
}
