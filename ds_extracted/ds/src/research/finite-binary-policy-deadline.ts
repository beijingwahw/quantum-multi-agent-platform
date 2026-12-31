import { createHash } from 'node:crypto';
import {
  compileFiniteBinaryPolicyBytecode,
  type FiniteBinaryPolicyBytecodeRequest,
} from './finite-binary-policy-bytecode.js';
import { verifyFiniteBinaryPolicyBytecode } from './finite-binary-policy-bytecode-replay.js';
export interface FiniteBinaryPolicyDeadlineRequest {
  readonly bytecode: FiniteBinaryPolicyBytecodeRequest;
  readonly completeRecordAvailableTick: number;
  readonly bitTestTicks: number;
  readonly terminalServiceTicks: number;
  readonly latestLookupCompleteTick: number;
}
/** Architecture-neutral declared lookup service model, separate from
 * quantum decoder correctness and from actual host execution time. */
export function compileFiniteBinaryPolicyDeadline(input: FiniteBinaryPolicyDeadlineRequest) {
  const r = structuredClone(input),
    scope = 'finite-portable-policy-bytecode-declared-worst-case-lookup-deadline' as const,
    safe = (x: number, min: number) => Number.isSafeInteger(x) && x >= min;
  if (
    !safe(r.completeRecordAvailableTick, 0) ||
    !safe(r.bitTestTicks, 1) ||
    !safe(r.terminalServiceTicks, 0) ||
    !safe(r.latestLookupCompleteTick, 0)
  )
    throw new RangeError('Invalid declared binary policy lookup timing');
  const bytecode = compileFiniteBinaryPolicyBytecode(r.bytecode),
    bytecodeReplay = verifyFiniteBinaryPolicyBytecode(r.bytecode, bytecode);
  if (!bytecodeReplay.certificate)
    return {
      status: 'finite-binary-policy-deadline-bytecode-withheld' as const,
      scope,
      certificate: null,
    };
  const q = bytecodeReplay.certificate,
    start = BigInt(r.completeRecordAvailableTick),
    duration = BigInt(q.maximumBitTests) * BigInt(r.bitTestTicks) + BigInt(r.terminalServiceTicks),
    end = start + duration,
    deadline = BigInt(r.latestLookupCompleteTick),
    late = end > deadline ? end - deadline : 0n;
  const timing = {
      completeRecordAvailableTick: String(start),
      worstCaseBitTests: q.maximumBitTests,
      worstCaseLookupTicks: String(duration),
      worstCaseLookupCompleteTick: String(end),
      latestLookupCompleteTick: String(deadline),
      maximumLatenessTicks: String(late),
      declaredDeadlineMet: late === 0n,
      encodedStorageBytes: q.encodedBytes,
    },
    certificate = {
      bytecode,
      bytecodeReplay,
      timing,
      actualControllerLatencyEstablished: false as const,
      hardwareExecuted: false as const,
    };
  return {
    status: 'compiled-finite-binary-policy-deadline' as const,
    scope,
    certificate: {
      ...certificate,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, certificate]))
        .digest('hex'),
    },
  };
}
