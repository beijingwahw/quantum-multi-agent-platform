import { createHash } from 'node:crypto';
import {
  verifyFiniteBinaryPolicyBytecode,
  resolveVerifiedBinaryPolicyBytecode,
} from './finite-binary-policy-bytecode-replay.js';
import type {
  FiniteBinaryPolicyDeadlineRequest,
  compileFiniteBinaryPolicyDeadline,
} from './finite-binary-policy-deadline.js';
export type FiniteBinaryPolicyDeadlineReport = ReturnType<typeof compileFiniteBinaryPolicyDeadline>;
export function verifyFiniteBinaryPolicyDeadline(
  input: FiniteBinaryPolicyDeadlineRequest,
  claimed: FiniteBinaryPolicyDeadlineReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (!c) return { status: 'producer-withheld' as const, certificate: null };
  try {
    const safe = (x: number, min: number) => Number.isSafeInteger(x) && x >= min;
    if (
      !safe(r.completeRecordAvailableTick, 0) ||
      !safe(r.bitTestTicks, 1) ||
      !safe(r.terminalServiceTicks, 0) ||
      !safe(r.latestLookupCompleteTick, 0)
    )
      return mismatch('Original declared binary policy lookup timing invalid');
    const replay = verifyFiniteBinaryPolicyBytecode(r.bytecode, c.bytecode);
    if (!replay.certificate || JSON.stringify(replay) !== JSON.stringify(c.bytecodeReplay))
      return mismatch('Original verified binary policy bytecode differs');
    const q = replay.certificate,
      start = BigInt(r.completeRecordAvailableTick),
      deadline = BigInt(r.latestLookupCompleteTick),
      end =
        start + BigInt(r.terminalServiceTicks) + BigInt(q.maximumBitTests) * BigInt(r.bitTestTicks),
      late = end > deadline ? end - deadline : 0n,
      timing = {
        completeRecordAvailableTick: String(start),
        worstCaseBitTests: q.maximumBitTests,
        worstCaseLookupTicks: String(end - start),
        worstCaseLookupCompleteTick: String(end),
        latestLookupCompleteTick: String(deadline),
        maximumLatenessTicks: String(late),
        declaredDeadlineMet: late === 0n,
        encodedStorageBytes: q.encodedBytes,
      },
      expected = {
        bytecode: c.bytecode,
        bytecodeReplay: replay,
        timing,
        actualControllerLatencyEstablished: false as const,
        hardwareExecuted: false as const,
      },
      digest = createHash('sha256')
        .update(JSON.stringify([r, expected]))
        .digest('hex');
    if (
      !Object.is(p.status, 'compiled-finite-binary-policy-deadline') ||
      !Object.is(p.scope, 'finite-portable-policy-bytecode-declared-worst-case-lookup-deadline') ||
      JSON.stringify(c) !== JSON.stringify({ ...expected, artifactDigest: digest })
    )
      return mismatch('Original declared bytecode deadline or scope differs');
    return {
      status: 'verified-finite-binary-policy-deadline' as const,
      certificate: {
        artifactDigest: digest,
        timing,
        actualControllerLatencyEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
export function resolveVerifiedBinaryPolicyDeadlineRecord(
  input: FiniteBinaryPolicyDeadlineRequest,
  claimed: FiniteBinaryPolicyDeadlineReport,
  record: string,
) {
  const p = verifyFiniteBinaryPolicyDeadline(input, claimed);
  if (!p.certificate || !claimed.certificate)
    return {
      status: 'unverified-finite-binary-policy-deadline' as const,
      action: null,
      bitTests: null,
    };
  if (!p.certificate.timing.declaredDeadlineMet)
    return {
      status: 'declared-worst-case-lookup-deadline-withheld' as const,
      action: null,
      bitTests: null,
    };
  return resolveVerifiedBinaryPolicyBytecode(input.bytecode, claimed.certificate.bytecode, record);
}
