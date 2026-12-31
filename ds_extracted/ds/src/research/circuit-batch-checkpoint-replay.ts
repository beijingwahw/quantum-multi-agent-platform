import { createHash } from 'node:crypto';
import {
  certifyCircuitBatchCheckpoint,
  type CircuitBatchCheckpointRequest,
  type CircuitBatchManifestEntry,
  type CircuitBatchCompletionRecord,
} from './circuit-batch-checkpoint-ledger.js';
export type CircuitBatchCheckpointReport = ReturnType<typeof certifyCircuitBatchCheckpoint>;
const hash = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex'),
  digest = (s: string) => typeof s === 'string' && /^[0-9a-f]{64}$/.test(s);
const nodes = (x: number) => Number.isSafeInteger(x) && x >= 1 && x <= 1024 && (x & (x - 1)) === 0;
/** Independent checkpoint replay from the durable prefix evidence.
 * No trusting a checkpoint index without matching every entry and digest. */
export function verifyCircuitBatchCheckpoint(
  input: CircuitBatchCheckpointRequest,
  claimed: CircuitBatchCheckpointReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    m = r.manifest;
  if (
    m.length < 1 ||
    m.length > 4096 ||
    r.completedPrefix.length > m.length ||
    !nodes(r.allocationNodes) ||
    new Set(m.map((x) => x.circuitId)).size !== m.length ||
    m.some(
      (x) => typeof x.circuitId !== 'string' || !x.circuitId.trim() || !digest(x.definitionDigest),
    )
  )
    throw new RangeError('Invalid checkpoint replay input');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate;
  for (const [i, record] of r.completedPrefix.entries()) {
    const entry = m[i]!;
    if (
      record.index !== i ||
      record.circuitId !== entry.circuitId ||
      record.definitionDigest !== entry.definitionDigest ||
      !digest(record.resultDigest) ||
      !record.outputPersisted ||
      !record.registerDestroyed
    )
      return { status: 'checkpoint-prefix-replay-mismatch' as const, certificate: null };
  }
  const manifestDigest = hash(m),
    prefixDigest = hash(r.completedPrefix),
    nextIndex = r.completedPrefix.length,
    expected = {
      checkpointDigest: hash([manifestDigest, prefixDigest, nextIndex, r.allocationNodes]),
      manifestDigest,
      prefixDigest,
      nextIndex,
      allocationNodes: r.allocationNodes,
      completedCircuitCount: nextIndex,
      batchComplete: nextIndex === m.length,
      nextCircuitId: m[nextIndex]?.circuitId ?? null,
      registerStateAbsentAtBoundary: true,
      actualStorageDurabilityIndependentlyEstablished: false,
    };
  if (JSON.stringify(c) !== JSON.stringify(expected))
    return { status: 'checkpoint-proof-mismatch' as const, certificate: null };
  return {
    status: 'verified-circuit-batch-checkpoint' as const,
    certificate: {
      checkpointDigest: expected.checkpointDigest,
      nextIndex,
      nextCircuitId: expected.nextCircuitId,
      registerStateAbsentAtBoundary: true as const,
      actualStorageDurabilityIndependentlyEstablished: false as const,
    },
  };
}
export interface CircuitBatchRecoveryRequest {
  readonly manifest: readonly CircuitBatchManifestEntry[];
  readonly checkpoint: CircuitBatchCheckpointReport;
  /** Ordered durable completion records observed on recovery. */
  readonly persistedRecords: readonly CircuitBatchCompletionRecord[];
  readonly recoveryAllocationNodes: number;
}
/** Recover from a possibly lagging durable checkpoint: compare committed
 * prefix exactly against observed records, then advance only across a
 * contiguous fully persisted and destroyed suffix. Never rerun a durable
 * completed circuit or allow a live-register resize. */
export function planCircuitBatchRecovery(input: CircuitBatchRecoveryRequest) {
  const r = structuredClone(input),
    p = r.checkpoint;
  if (!p.certificate) return { status: 'recovery-checkpoint-withheld' as const, certificate: null };
  const c = p.certificate;
  if (
    !nodes(r.recoveryAllocationNodes) ||
    !Number.isSafeInteger(c.nextIndex) ||
    c.nextIndex < 0 ||
    c.nextIndex > r.persistedRecords.length ||
    r.persistedRecords.length > r.manifest.length
  )
    return {
      status: 'recovery-invalid-checkpoint-index-or-allocation' as const,
      certificate: null,
    };
  const old = {
      manifest: r.manifest,
      completedPrefix: r.persistedRecords.slice(0, c.nextIndex),
      allocationNodes: c.allocationNodes,
    },
    verified = verifyCircuitBatchCheckpoint(old, p);
  if (!verified.certificate)
    return { status: 'recovery-committed-prefix-mismatch' as const, certificate: null };
  const next = {
      manifest: r.manifest,
      completedPrefix: r.persistedRecords,
      allocationNodes: r.recoveryAllocationNodes,
    },
    checkpoint = certifyCircuitBatchCheckpoint(next);
  if (!checkpoint.certificate)
    return { status: 'recovery-suffix-not-safe-to-advance' as const, certificate: null };
  const replay = verifyCircuitBatchCheckpoint(next, checkpoint);
  if (!replay.certificate)
    return { status: 'recovery-new-checkpoint-replay-withheld' as const, certificate: null };
  return {
    status: 'certified-circuit-batch-recovery-plan' as const,
    certificate: {
      previousCheckpointDigest: c.checkpointDigest,
      nextCheckpoint: checkpoint,
      checkpointReplay: replay,
      skipCompletedCircuits: r.persistedRecords.length,
      advancedBeyondPreviousCheckpoint: r.persistedRecords.length - c.nextIndex,
      nextCircuitId: checkpoint.certificate.nextCircuitId,
      allocationNodes: r.recoveryAllocationNodes,
      actualStorageDurabilityIndependentlyEstablished: false as const,
      simulationResumed: false as const,
    },
  };
}
