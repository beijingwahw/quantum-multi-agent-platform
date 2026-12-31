import { createHash } from 'node:crypto';
import {
  verifyFiniteBinaryPolicyDeadline,
  resolveVerifiedBinaryPolicyDeadlineRecord,
} from './finite-binary-policy-deadline-replay.js';
import type {
  FiniteBinaryPolicyVariableOrderMenuRequest,
  selectFiniteBinaryPolicyVariableOrderMenu,
} from './finite-binary-policy-variable-order-menu.js';
export type FiniteBinaryPolicyVariableOrderMenuReport = ReturnType<
  typeof selectFiniteBinaryPolicyVariableOrderMenu
>;
export function verifyFiniteBinaryPolicyVariableOrderMenu(
  input: FiniteBinaryPolicyVariableOrderMenuRequest,
  claimed: FiniteBinaryPolicyVariableOrderMenuReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (Object.is(c, null) || Object.is(c, undefined))
    return { status: 'producer-withheld' as const, certificate: null };
  try {
    const bits = r.original.inputBitCount,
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
      c.proofs.length !== n ||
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
      return mismatch('Original variable order menu, policy or resource cap invalid');
    type Certificate = NonNullable<FiniteBinaryPolicyVariableOrderMenuReport['certificate']>;
    const proofs: Certificate['proofs'] = [],
      rows: Certificate['rows'] = [];
    for (const [i, x] of r.candidates.entries()) {
      const q: Certificate['proofs'][number] = c.proofs[i]!,
        inverse = Array<number>(bits).fill(0);
      for (const [j, k] of x.bitOrder.entries()) inverse[k] = j;
      const actual = q.request.bytecode.policy.entries;
      if (
        actual.length !== r.original.entries.length ||
        actual.some(
          (row, j) =>
            row.action !== r.original.entries[j]!.action ||
            row.record.length !== bits ||
            inverse.map((k) => row.record[k]!).join('') !== r.original.entries[j]!.record,
        )
      )
        return mismatch('Original reordered policy is not a bijection of original bit words');
      const request = {
        bytecode: {
          policy: {
            ...r.original,
            entries: r.original.entries.map((v) => ({
              record: x.bitOrder.map((k) => v.record[k]!).join(''),
              action: v.action,
            })),
          },
          maximumEncodedBytes: r.maximumEncodedBytes,
        },
        completeRecordAvailableTick: r.completeRecordAvailableTick,
        bitTestTicks: r.bitTestTicks,
        terminalServiceTicks: r.terminalServiceTicks,
        latestLookupCompleteTick: r.latestLookupCompleteTick,
      };
      if (q.id !== x.id || JSON.stringify(request) !== JSON.stringify(q.request))
        return mismatch('Original bit order candidate request differs');
      const replay = verifyFiniteBinaryPolicyDeadline(request, q.proof);
      if (JSON.stringify(replay) !== JSON.stringify(q.replay))
        return mismatch('Original candidate bytecode/deadline proof differs');
      proofs.push({ id: x.id, request, proof: q.proof, replay });
      if (!replay.certificate) {
        rows.push({
          id: x.id,
          classification: 'policy-deadline-proof-withheld',
          encodedBytes: null,
          maximumBitTests: null,
        });
        continue;
      }
      const t = replay.certificate.timing;
      rows.push({
        id: x.id,
        classification: t.declaredDeadlineMet
          ? 'verified-declared-storage-and-deadline'
          : 'declared-deadline-missed',
        encodedBytes: t.encodedStorageBytes,
        maximumBitTests: t.worstCaseBitTests,
      });
    }
    const selectedId =
        rows
          .filter((x) => x.classification === 'verified-declared-storage-and-deadline')
          .sort(
            (x, y) => x.encodedBytes! - y.encodedBytes! || x.maximumBitTests! - y.maximumBitTests!,
          )[0]?.id ?? null,
      expected = {
        proofs,
        rows,
        selectedId,
        minimumEncodedStorageAmongVerifiedDeadlineCandidatesEstablished: selectedId !== null,
        globalVariableOrderOptimumEstablished: false as const,
        actualControllerLatencyEstablished: false as const,
        hardwareExecuted: false as const,
      },
      digest = createHash('sha256')
        .update(JSON.stringify([r, expected]))
        .digest('hex');
    if (
      !Object.is(p.status, 'verified-finite-binary-policy-variable-order-menu') ||
      !Object.is(p.scope, 'finite-original-binary-policy-variable-order-storage-deadline-menu') ||
      JSON.stringify(c) !== JSON.stringify({ ...expected, artifactDigest: digest })
    )
      return mismatch('Original finite order storage/deadline selection differs');
    return {
      status: 'independently-verified-finite-binary-policy-variable-order-menu' as const,
      certificate: {
        artifactDigest: digest,
        rows,
        selectedId,
        globalVariableOrderOptimumEstablished: false as const,
        actualControllerLatencyEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
export function resolveVerifiedFiniteBinaryPolicyVariableOrderRecord(
  input: FiniteBinaryPolicyVariableOrderMenuRequest,
  claimed: FiniteBinaryPolicyVariableOrderMenuReport,
  originalRecord: string,
) {
  if (
    typeof originalRecord !== 'string' ||
    originalRecord.length !== input.original.inputBitCount ||
    !/^[01]+$/.test(originalRecord)
  )
    throw new RangeError('Invalid original variable order policy record');
  const v = verifyFiniteBinaryPolicyVariableOrderMenu(input, claimed),
    c = claimed.certificate;
  if (!v.certificate?.selectedId || Object.is(c, null) || Object.is(c, undefined))
    return {
      status: 'variable-order-policy-selection-withheld' as const,
      action: null,
      bitTests: null,
    };
  const candidate = input.candidates.find((x) => x.id === v.certificate.selectedId)!,
    proof = c.proofs.find((x) => x.id === candidate.id)!;
  return resolveVerifiedBinaryPolicyDeadlineRecord(
    proof.request,
    proof.proof,
    candidate.bitOrder.map((i) => originalRecord[i]!).join(''),
  );
}
