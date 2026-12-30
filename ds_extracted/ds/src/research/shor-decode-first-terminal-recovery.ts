import { createHash } from 'node:crypto';
export type ShorPhysicalPauli = 'I' | 'X' | 'Y' | 'Z';
export interface ShorDecodeFirstTerminalRecoveryRequest {
  /** Complete fixed code population, not a configurable logical encoder. */
  readonly maxPauliPatterns: number;
}
const name = (x: number, z: number): ShorPhysicalPauli => (x ? (z ? 'Y' : 'X') : z ? 'Z' : 'I');
/** Reconstruct the nine-qubit Shor code inverse encoder in the binary
 * symplectic representation. Audit every identity or single-qubit Pauli
 * and the published decode-first Boolean correction. Equality up to
 * Pauli phase suffices for the logical output on each syndrome; collective
 * coherent correctable-span recovery follows by linearity. */
export function certifyShorDecodeFirstTerminalRecovery(
  input: ShorDecodeFirstTerminalRecoveryRequest,
) {
  const r = structuredClone(input),
    scope = 'fixed-Shor-9-terminal-logical-correctable-Pauli-span' as const;
  if (
    !Number.isSafeInteger(r.maxPauliPatterns) ||
    r.maxPauliPatterns < 1 ||
    r.maxPauliPatterns > 28
  )
    throw new RangeError('Invalid Shor terminal Pauli pattern cap');
  if (r.maxPauliPatterns < 28)
    return {
      status: 'shor-terminal-population-budget-withheld' as const,
      scope,
      certificate: null,
    };
  const cases: Array<{ qubit: number | null; pauli: ShorPhysicalPauli }> = [
    { qubit: null, pauli: 'I' },
  ];
  for (let q = 0; q < 9; q++)
    for (const pauli of ['X', 'Y', 'Z'] as const) cases.push({ qubit: q, pauli });
  const rows = [],
    seen = new Map<number, ShorPhysicalPauli>(),
    noRecovery = { I: 0, X: 0, Y: 0, Z: 0 };
  for (const row of cases) {
    let x = row.qubit === null || row.pauli === 'Z' ? 0 : 1 << row.qubit,
      z = row.qubit === null || row.pauli === 'X' ? 0 : 1 << row.qubit;
    function cx(control: number, target: number) {
      if ((x >> control) & 1) x ^= 1 << target;
      if ((z >> target) & 1) z ^= 1 << control;
    }
    function h(q: number) {
      if (((x >> q) & 1) !== ((z >> q) & 1)) {
        x ^= 1 << q;
        z ^= 1 << q;
      }
    }
    for (const q of [6, 3, 0]) {
      cx(q, q + 2);
      cx(q, q + 1);
    }
    for (const q of [0, 3, 6]) h(q);
    cx(0, 6);
    cx(0, 3);
    const syndrome = x >> 1,
      s = Array.from({ length: 8 }, (_, i) => (syndrome >> i) & 1),
      residual = name(x & 1, z & 1),
      correction = name(s[2]! & s[5]!, (s[0]! & s[1]!) ^ (s[3]! & s[4]!) ^ (s[6]! & s[7]!)),
      previous = seen.get(syndrome);
    if (residual !== correction || (previous !== undefined && previous !== residual))
      return {
        status: 'shor-terminal-logical-correction-withheld' as const,
        scope,
        certificate: null,
      };
    seen.set(syndrome, residual);
    if (row.qubit !== null) noRecovery[residual]++;
    rows.push({
      ...row,
      decodedXMask: x,
      decodedZMask: z,
      syndrome,
      residualLogicalPauli: residual,
      correction,
      correctedLogicalPauli: 'I' as const,
    });
  }
  return {
    status: 'certified-Shor-decode-first-terminal-recovery' as const,
    scope,
    certificate: {
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, rows, noRecovery]))
        .digest('hex'),
      rows,
      pauliPatterns: rows.length,
      distinctSyndromes: seen.size,
      noRecoveryResidualCounts: noRecovery,
      idealLogicalIdentityOnCorrectableSpan: true as const,
      encodedProtectionAfterRecovery: false as const,
      internalFaultToleranceEstablished: false as const,
      hardwareExecuted: false as const,
    },
  };
}
