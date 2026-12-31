import { createHash } from 'node:crypto';
export interface CircuitBatchManifestEntry {
  readonly circuitId: string;
  readonly definitionDigest: string;
}
export interface CircuitBatchCompletionRecord {
  readonly index: number;
  readonly circuitId: string;
  readonly definitionDigest: string;
  readonly resultDigest: string;
  readonly outputPersisted: boolean;
  readonly registerDestroyed: boolean;
}
export interface CircuitBatchCheckpointRequest {
  readonly manifest: readonly CircuitBatchManifestEntry[];
  readonly completedPrefix: readonly CircuitBatchCompletionRecord[];
  readonly allocationNodes: number;
}
const hash = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex'),
  validDigest = (s: string) => typeof s === 'string' && /^[0-9a-f]{64}$/.test(s);
/** QuEST/DMR-inspired circuit boundary checkpoint: bind ordered program
 * definitions, result digests and safe boundary evidence to the next index.
 * This is a deterministic planning ledger, not persistent storage itself. */
export function certifyCircuitBatchCheckpoint(input: CircuitBatchCheckpointRequest) {
  const r = structuredClone(input),
    m = r.manifest,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(m.length, 1, 4096) ||
    !safe(r.completedPrefix.length, 0, m.length) ||
    !safe(r.allocationNodes, 1, 1024) ||
    (r.allocationNodes & (r.allocationNodes - 1)) !== 0 ||
    new Set(m.map((x) => x.circuitId)).size !== m.length ||
    m.some(
      (x) =>
        typeof x.circuitId !== 'string' || !x.circuitId.trim() || !validDigest(x.definitionDigest),
    )
  )
    throw new RangeError('Invalid circuit batch manifest or allocation');
  const manifestDigest = hash(m);
  for (const [i, x] of r.completedPrefix.entries()) {
    const entry = m[i]!;
    if (
      x.index !== i ||
      x.circuitId !== entry.circuitId ||
      x.definitionDigest !== entry.definitionDigest ||
      !validDigest(x.resultDigest) ||
      typeof x.outputPersisted !== 'boolean' ||
      typeof x.registerDestroyed !== 'boolean'
    )
      return { status: 'checkpoint-prefix-identity-mismatch' as const, certificate: null };
    if (!x.outputPersisted || !x.registerDestroyed)
      return {
        status: 'checkpoint-boundary-not-durable-or-state-live' as const,
        blockedIndex: i,
        certificate: null,
      };
  }
  const prefixDigest = hash(r.completedPrefix),
    nextIndex = r.completedPrefix.length;
  return {
    status: 'certified-circuit-batch-checkpoint' as const,
    certificate: {
      checkpointDigest: hash([manifestDigest, prefixDigest, nextIndex, r.allocationNodes]),
      manifestDigest,
      prefixDigest,
      nextIndex,
      allocationNodes: r.allocationNodes,
      completedCircuitCount: nextIndex,
      batchComplete: nextIndex === m.length,
      nextCircuitId: m[nextIndex]?.circuitId ?? null,
      registerStateAbsentAtBoundary: true as const,
      actualStorageDurabilityIndependentlyEstablished: false as const,
    },
  };
}
