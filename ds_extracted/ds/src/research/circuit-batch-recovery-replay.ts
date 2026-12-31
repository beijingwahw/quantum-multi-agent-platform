import {
  verifyCircuitBatchCheckpoint,
  type planCircuitBatchRecovery,
  type CircuitBatchRecoveryRequest,
} from './circuit-batch-checkpoint-replay.js';
export type CircuitBatchRecoveryReport = ReturnType<typeof planCircuitBatchRecovery>;
/** Independent recovery ledger replay checks both old and new committed
 * prefix proofs against actual supplied durable records and allocation,
 * without running the checkpoint recovery producer. */
export function verifyCircuitBatchRecovery(
  input: CircuitBatchRecoveryRequest,
  claimed: CircuitBatchRecoveryReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    original = r.checkpoint;
  if (!p.certificate || !original.certificate)
    return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    prior = original.certificate;
  if (
    !Number.isSafeInteger(prior.nextIndex) ||
    prior.nextIndex < 0 ||
    prior.nextIndex > r.persistedRecords.length ||
    r.persistedRecords.length > r.manifest.length
  )
    return { status: 'recovery-proof-mismatch' as const, certificate: null };
  const old = verifyCircuitBatchCheckpoint(
    {
      manifest: r.manifest,
      completedPrefix: r.persistedRecords.slice(0, prior.nextIndex),
      allocationNodes: prior.allocationNodes,
    },
    original,
  );
  if (!old.certificate)
    return { status: 'recovery-old-prefix-replay-withheld' as const, certificate: null };
  const next = verifyCircuitBatchCheckpoint(
    {
      manifest: r.manifest,
      completedPrefix: r.persistedRecords,
      allocationNodes: r.recoveryAllocationNodes,
    },
    c.nextCheckpoint,
  );
  if (!next.certificate)
    return { status: 'recovery-new-prefix-replay-withheld' as const, certificate: null };
  if (
    JSON.stringify([
      c.previousCheckpointDigest,
      c.checkpointReplay,
      c.skipCompletedCircuits,
      c.advancedBeyondPreviousCheckpoint,
      c.nextCircuitId,
      c.allocationNodes,
      c.actualStorageDurabilityIndependentlyEstablished,
      c.simulationResumed,
    ]) !==
    JSON.stringify([
      old.certificate.checkpointDigest,
      next,
      r.persistedRecords.length,
      r.persistedRecords.length - prior.nextIndex,
      next.certificate.nextCircuitId,
      r.recoveryAllocationNodes,
      false,
      false,
    ])
  )
    return { status: 'recovery-proof-mismatch' as const, certificate: null };
  return {
    status: 'verified-circuit-batch-recovery-plan' as const,
    certificate: {
      previousCheckpointDigest: old.certificate.checkpointDigest,
      nextCheckpointDigest: next.certificate.checkpointDigest,
      skipCompletedCircuits: r.persistedRecords.length,
      nextCircuitId: next.certificate.nextCircuitId,
      allocationNodes: r.recoveryAllocationNodes,
      actualStorageDurabilityIndependentlyEstablished: false as const,
      simulationResumed: false as const,
    },
  };
}
