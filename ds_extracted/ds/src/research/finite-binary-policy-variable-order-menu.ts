import { createHash } from 'node:crypto';
import {
  compileFiniteBinaryPolicyDeadline,
  type FiniteBinaryPolicyDeadlineRequest,
} from './finite-binary-policy-deadline.js';
import {
  verifyFiniteBinaryPolicyDeadline,
  type FiniteBinaryPolicyDeadlineReport,
} from './finite-binary-policy-deadline-replay.js';
import type { FiniteBinaryPolicyDagRequest } from './finite-binary-policy-dag.js';
export interface FiniteBinaryPolicyVariableOrderMenuRequest {
  readonly original: FiniteBinaryPolicyDagRequest;
  readonly maximumEncodedBytes: number;
  readonly completeRecordAvailableTick: number;
  readonly bitTestTicks: number;
  readonly terminalServiceTicks: number;
  readonly latestLookupCompleteTick: number;
  readonly candidates: ReadonlyArray<{ readonly id: string; readonly bitOrder: readonly number[] }>;
  readonly maximumAggregateDeclaredWork: number;
}
type Row = {
  id: string;
  classification:
    | 'policy-deadline-proof-withheld'
    | 'declared-deadline-missed'
    | 'verified-declared-storage-and-deadline';
  encodedBytes: number | null;
  maximumBitTests: number | null;
};
type Proof = {
  id: string;
  request: FiniteBinaryPolicyDeadlineRequest;
  proof: FiniteBinaryPolicyDeadlineReport;
  replay: ReturnType<typeof verifyFiniteBinaryPolicyDeadline>;
};
/** Finite original-bit bijection menu. Each candidate lowers exactly
 * the same original policy; trade declared encoded bytes and worst-case
 * lookup depth, no global optimal variable-order claim. */
export function selectFiniteBinaryPolicyVariableOrderMenu(
  input: FiniteBinaryPolicyVariableOrderMenuRequest,
) {
  const r = structuredClone(input),
    scope = 'finite-original-binary-policy-variable-order-storage-deadline-menu' as const,
    bits = r.original.inputBitCount,
    n = r.candidates.length,
    safe = (x: number, min: number, max = Number.MAX_SAFE_INTEGER) =>
      Number.isSafeInteger(x) && x >= min && x <= max;
  if (
    !safe(bits, 1, 1024) ||
    !safe(r.original.entries.length, 0, 100000) ||
    new Set(r.original.entries.map((x) => x.record)).size !== r.original.entries.length ||
    r.original.entries.some(
      (x) =>
        typeof x.record !== 'string' ||
        x.record.length !== bits ||
        !/^[01]+$/.test(x.record) ||
        typeof x.action !== 'string' ||
        !x.action.length ||
        x.action.length > 4096,
    ) ||
    !safe(r.original.maximumNodes, 1, 100000) ||
    !safe(n, 1, 32) ||
    new Set(r.candidates.map((x) => x.id)).size !== n ||
    r.candidates.some(
      (x) =>
        typeof x.id !== 'string' ||
        !x.id.trim() ||
        x.bitOrder.length !== bits ||
        new Set(x.bitOrder).size !== bits ||
        x.bitOrder.some((i) => !safe(i, 0, bits - 1)),
    ) ||
    !safe(r.original.maximumWork, 1, 100000000) ||
    !safe(r.maximumAggregateDeclaredWork, 1, 10000000000) ||
    n * r.original.maximumWork > r.maximumAggregateDeclaredWork ||
    !safe(r.maximumEncodedBytes, 14, 100000000) ||
    !safe(r.completeRecordAvailableTick, 0) ||
    !safe(r.bitTestTicks, 1) ||
    !safe(r.terminalServiceTicks, 0) ||
    !safe(r.latestLookupCompleteTick, 0)
  )
    throw new RangeError('Invalid original variable order menu, permutation or resource cap');
  const proofs: Proof[] = [],
    rows: Row[] = [];
  let best: Row | null = null;
  for (const candidate of r.candidates) {
    const entries = r.original.entries.map((x) => ({
        record: candidate.bitOrder.map((i) => x.record[i]!).join(''),
        action: x.action,
      })),
      request: FiniteBinaryPolicyDeadlineRequest = {
        bytecode: {
          policy: { ...r.original, entries },
          maximumEncodedBytes: r.maximumEncodedBytes,
        },
        completeRecordAvailableTick: r.completeRecordAvailableTick,
        bitTestTicks: r.bitTestTicks,
        terminalServiceTicks: r.terminalServiceTicks,
        latestLookupCompleteTick: r.latestLookupCompleteTick,
      },
      proof = compileFiniteBinaryPolicyDeadline(request),
      replay = verifyFiniteBinaryPolicyDeadline(request, proof);
    proofs.push({ id: candidate.id, request, proof, replay });
    if (!replay.certificate) {
      rows.push({
        id: candidate.id,
        classification: 'policy-deadline-proof-withheld',
        encodedBytes: null,
        maximumBitTests: null,
      });
      continue;
    }
    const timing = replay.certificate.timing,
      row: Row = {
        id: candidate.id,
        classification: timing.declaredDeadlineMet
          ? 'verified-declared-storage-and-deadline'
          : 'declared-deadline-missed',
        encodedBytes: timing.encodedStorageBytes,
        maximumBitTests: timing.worstCaseBitTests,
      };
    rows.push(row);
    if (
      timing.declaredDeadlineMet &&
      (!best ||
        row.encodedBytes! < best.encodedBytes! ||
        (row.encodedBytes === best.encodedBytes && row.maximumBitTests! < best.maximumBitTests!))
    )
      best = row;
  }
  const selectedId = best?.id ?? null,
    certificate = {
      proofs,
      rows,
      selectedId,
      minimumEncodedStorageAmongVerifiedDeadlineCandidatesEstablished: selectedId !== null,
      globalVariableOrderOptimumEstablished: false as const,
      actualControllerLatencyEstablished: false as const,
      hardwareExecuted: false as const,
    };
  return {
    status: 'verified-finite-binary-policy-variable-order-menu' as const,
    scope,
    certificate: {
      ...certificate,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, certificate]))
        .digest('hex'),
    },
  };
}
