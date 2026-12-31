import { createHash } from 'node:crypto';
import {
  compileElasticStateVectorBatchPlan,
  type ElasticStateVectorBatchPlanRequest,
} from './elastic-state-vector-batch-plan.js';
import {
  verifyElasticStateVectorBatchPlan,
  type ElasticStateVectorBatchPlanReport,
} from './elastic-state-vector-batch-plan-replay.js';
import {
  planCircuitBatchRecovery,
  type CircuitBatchRecoveryRequest,
} from '../../research/circuit-batch-checkpoint-replay.js';
export interface ElasticStateVectorBatchRecoveryRequest {
  readonly original: ElasticStateVectorBatchPlanRequest;
  readonly originalPlan: ElasticStateVectorBatchPlanReport;
  readonly recovery: CircuitBatchRecoveryRequest;
  readonly elapsedTicks: number;
}
/** Bind independently verified original planning, durable checkpoint and
 * persisted result identities. Re-optimize only the uncompleted suffix
 * under the actual remaining deadline and declared allocation; do not
 * replay any completed circuit and do not perform a simulator restart. */
export function compileElasticStateVectorBatchRecovery(
  input: ElasticStateVectorBatchRecoveryRequest,
) {
  const r = structuredClone(input),
    scope = 'verified-elastic-simulation-recovery-suffix-planning-not-execution' as const;
  if (
    !Number.isSafeInteger(r.elapsedTicks) ||
    r.elapsedTicks < 0 ||
    r.elapsedTicks > r.original.deadlineTicks
  )
    throw new RangeError('Invalid elapsed batch ticks');
  if (
    r.original.circuits.length !== r.recovery.manifest.length ||
    r.original.circuits.some((c, i) => c.id !== r.recovery.manifest[i]!.circuitId)
  )
    return { status: 'elastic-recovery-manifest-plan-mismatch' as const, scope, certificate: null };
  const original = verifyElasticStateVectorBatchPlan(r.original, r.originalPlan);
  if (!original.certificate)
    return { status: 'elastic-recovery-original-plan-withheld' as const, scope, certificate: null };
  const recovery = planCircuitBatchRecovery(r.recovery);
  if (!recovery.certificate)
    return { status: 'elastic-recovery-checkpoint-withheld' as const, scope, certificate: null };
  const skip = recovery.certificate.skipCompletedCircuits,
    remaining = r.original.deadlineTicks - r.elapsedTicks;
  if (skip === r.original.circuits.length)
    return {
      status: 'certified-elastic-batch-already-complete' as const,
      scope,
      certificate: {
        artifactDigest: createHash('sha256')
          .update(
            JSON.stringify([
              original.certificate.artifactDigest,
              recovery.certificate.nextCheckpoint,
              remaining,
            ]),
          )
          .digest('hex'),
        recovery,
        remainingDeadlineTicks: remaining,
        suffixPlan: null,
        skipCompletedCircuits: skip,
        simulationResumed: false as const,
      },
    };
  if (remaining === 0)
    return { status: 'elastic-recovery-no-remaining-deadline' as const, scope, certificate: null };
  const req = {
      ...r.original,
      initialNodes: r.recovery.recoveryAllocationNodes,
      deadlineTicks: remaining,
      initialBoundary: { stateDestroyed: true, resultsPersisted: true },
      circuits: r.original.circuits.slice(skip),
    },
    suffix = compileElasticStateVectorBatchPlan(req);
  if (!suffix.certificate)
    return { status: 'elastic-recovery-suffix-plan-withheld' as const, scope, certificate: null };
  if (
    suffix.certificate.selected.steps.some((x) =>
      r.original.circuits.slice(0, skip).some((c) => c.id === x.circuitId),
    )
  )
    throw new Error('Completed circuit appears in recovery suffix');
  return {
    status: 'compiled-verified-elastic-batch-recovery-suffix' as const,
    scope,
    certificate: {
      artifactDigest: createHash('sha256')
        .update(
          JSON.stringify([
            original.certificate.artifactDigest,
            recovery.certificate.nextCheckpoint,
            remaining,
            suffix.certificate.artifactDigest,
          ]),
        )
        .digest('hex'),
      recovery,
      remainingDeadlineTicks: remaining,
      suffixPlan: suffix,
      skipCompletedCircuits: skip,
      simulationResumed: false as const,
    },
  };
}
