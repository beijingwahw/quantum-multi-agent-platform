import { createHash } from 'node:crypto';
import type {
  ShorDecodeFirstTerminalRecoveryRequest,
  ShorPhysicalPauli,
  certifyShorDecodeFirstTerminalRecovery,
} from './shor-decode-first-terminal-recovery.js';
export type ShorDecodeFirstTerminalRecoveryReport = ReturnType<
  typeof certifyShorDecodeFirstTerminalRecovery
>;
/** Replay inverse-encoding by explicit Boolean block equations rather than
 * gate traversal. Check all error identities and syndrome/correction rows. */
export function verifyShorDecodeFirstTerminalRecovery(
  input: ShorDecodeFirstTerminalRecoveryRequest,
  claimed: ShorDecodeFirstTerminalRecoveryReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed);
  if (
    !Number.isSafeInteger(r.maxPauliPatterns) ||
    r.maxPauliPatterns < 1 ||
    r.maxPauliPatterns > 28
  )
    throw new RangeError('Invalid Shor terminal replay cap');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    name = (x: number, z: number): ShorPhysicalPauli => (['I', 'X', 'Z', 'Y'] as const)[x + 2 * z]!;
  if (r.maxPauliPatterns !== 28 || c.rows.length !== 28)
    return mismatch('complete identity/single-Pauli population absent');
  const rows = [],
    counts = { I: 0, X: 0, Y: 0, Z: 0 },
    codes = new Map<number, ShorPhysicalPauli>();
  for (let i = 0; i < 28; i++) {
    const qubit = i === 0 ? null : Math.floor((i - 1) / 3),
      pauli = i === 0 ? 'I' : (['X', 'Y', 'Z'] as const)[(i - 1) % 3]!,
      x = Array.from({ length: 9 }, (_, q) =>
        Number(q === qubit && (pauli === 'X' || pauli === 'Y')),
      ),
      z = Array.from({ length: 9 }, (_, q) =>
        Number(q === qubit && (pauli === 'Z' || pauli === 'Y')),
      ),
      a = [0, 3, 6].map((q) => z[q]! ^ z[q + 1]! ^ z[q + 2]!),
      b = [0, 3, 6].map((q) => x[q]!);
    const X = [
        a[0]!,
        x[1]! ^ x[0]!,
        x[2]! ^ x[0]!,
        a[1]! ^ a[0]!,
        x[4]! ^ x[3]!,
        x[5]! ^ x[3]!,
        a[2]! ^ a[0]!,
        x[7]! ^ x[6]!,
        x[8]! ^ x[6]!,
      ],
      Z = [b[0]! ^ b[1]! ^ b[2]!, z[1]!, z[2]!, b[1]!, z[4]!, z[5]!, b[2]!, z[7]!, z[8]!],
      mask = (a: readonly number[]) => a.reduce((s, x, i) => s + x * 2 ** i, 0),
      syndrome = mask(X.slice(1)),
      residual = name(X[0]!, Z[0]!),
      correction = name(X[3]! * X[6]!, (X[1]! * X[2]! + X[4]! * X[5]! + X[7]! * X[8]!) % 2),
      previous = codes.get(syndrome);
    if (correction !== residual || (previous !== undefined && previous !== residual))
      return mismatch('inconsistent syndrome corrections');
    codes.set(syndrome, residual);
    if (qubit !== null) counts[residual]++;
    rows.push({
      qubit,
      pauli,
      decodedXMask: mask(X),
      decodedZMask: mask(Z),
      syndrome,
      residualLogicalPauli: residual,
      correction,
      correctedLogicalPauli: 'I',
    });
  }
  const digest = createHash('sha256')
    .update(JSON.stringify([r, rows, counts]))
    .digest('hex');
  if (
    JSON.stringify([
      c.artifactDigest,
      c.rows,
      c.pauliPatterns,
      c.distinctSyndromes,
      c.noRecoveryResidualCounts,
      c.idealLogicalIdentityOnCorrectableSpan,
      c.encodedProtectionAfterRecovery,
      c.internalFaultToleranceEstablished,
      c.hardwareExecuted,
    ]) !== JSON.stringify([digest, rows, 28, codes.size, counts, true, false, false, false])
  )
    return mismatch('independent Shor logical proof or scope differs');
  return {
    status: 'verified-Shor-decode-first-terminal-recovery' as const,
    certificate: {
      artifactDigest: digest,
      pauliPatterns: 28,
      distinctSyndromes: codes.size,
      noRecoveryResidualCounts: counts,
      idealLogicalIdentityOnCorrectableSpan: true as const,
      internalFaultToleranceEstablished: false as const,
    },
  };
}
